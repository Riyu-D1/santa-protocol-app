import { assignments, games, guardianEvents, players, wishes, type DatabaseClient } from "../db";
import { getDatabaseClient } from "../db/client";
import { checkOutbound, type GuardianContext } from "../guardian";
import { hashText, redactText } from "../security/redaction";
import type { AgentName } from "../types";
import { normaliseHandle } from "./types";

export interface MessengerGuardianInput {
  gameId?: string;
  targetType: "direct" | "group";
  destination: string;
  text: string;
  recipientHandles: string[];
  recipientPlayerIds?: string[];
  agent?: AgentName;
}

export type MessengerGuardianDecision =
  | { verdict: "allow"; text: string }
  | { verdict: "blocked"; reason: string };

export type MessengerGuardian = (input: MessengerGuardianInput) => Promise<MessengerGuardianDecision> | MessengerGuardianDecision;

async function contextFor(gameId: string, db: DatabaseClient): Promise<GuardianContext> {
  const [game, gamePlayers, gameAssignments, wishRows] = await Promise.all([
    games.getById(gameId, db),
    players.listByGame(gameId, db),
    assignments.listByGame(gameId, db),
    wishes.listByGame(gameId, db)
  ]);
  const assignmentPlayerIds = new Set(gameAssignments.flatMap((assignment) => [assignment.giver_id, assignment.receiver_id]));
  const contextPlayers = gamePlayers.filter((player) => player.state !== "LEFT" || assignmentPlayerIds.has(player.id));
  return {
    gameId,
    gameState: game?.state === "FINISHED" || game?.state === "CANCELLED" ? "CLOSED" : game?.state,
    names: Object.fromEntries(contextPlayers.map((player) => [player.id, player.display_name])),
    nicknames: Object.fromEntries(contextPlayers.map((player) => [player.id, player.display_name.split(/\s+/).filter(Boolean)])),
    handles: Object.fromEntries(contextPlayers.map((player) => [player.id, player.handle])),
    assignments: gameAssignments.map((assignment) => ({ giver_id: assignment.giver_id, receiver_id: assignment.receiver_id })),
    wishes: wishRows.map((wish) => ({
      playerId: wish.player_id,
      details: [...wish.likes, ...wish.dislikes, ...(wish.notes ? [wish.notes] : [])]
    }))
  };
}

function blocked(reason: string): MessengerGuardianDecision {
  return { verdict: "blocked", reason };
}

/**
 * Fail-closed Guardian adapter for game-scoped messenger sends. It uses the
 * existing deterministic Guardian and records every decision in
 * guardian_events; missing game/recipient context is a block, never a pass.
 */
export function createDatabaseMessengerGuardian(options: { db?: DatabaseClient; agent?: AgentName } = {}): MessengerGuardian {
  let db = options.db;
  return async (input) => {
    db ??= getDatabaseClient();
    if (!input.gameId) {
      // Compliance and no-game onboarding texts have no game context to check
      // pairs or wishlists against, but they still pass through a conservative
      // content gate: no links and no embedded phone-shaped numbers beyond the
      // recipient's own handle. This keeps carrier-required HELP/STOP/DELETE ME
      // replies deliverable without weakening game-scoped screening.
      const recipientDigits = new Set(input.recipientHandles.map((handle) => normaliseHandle(handle).replace(/\D/g, "")));
      const phoneShapes = input.text.match(/\+?\d[\d\s().-]{7,}\d/g) ?? [];
      const foreignNumber = phoneShapes.some((shape) => !recipientDigits.has(shape.replace(/\D/g, "")));
      if (/https?:\/\//i.test(input.text) || foreignNumber) return blocked("system_text_unsafe");
      return { verdict: "allow", text: input.text };
    }
    const [context, gamePlayers] = await Promise.all([
      contextFor(input.gameId, db),
      players.listByGame(input.gameId, db)
    ]);
    if (gamePlayers.length === 0) return blocked("missing_player_context");

    const active = gamePlayers.filter((player) => player.state !== "LEFT");
    const byHandle = new Map(active.map((player) => [normaliseHandle(player.handle_normalised ?? player.handle), player.id]));
    let recipientIds = input.recipientPlayerIds?.filter(Boolean) ?? [];
    if (recipientIds.length === 0) {
      recipientIds = input.targetType === "group"
        ? active.map((player) => player.id)
        : input.recipientHandles.flatMap((handle) => {
          const id = byHandle.get(normaliseHandle(handle));
          return id ? [id] : [];
        });
    }
    if (recipientIds.length === 0 || (input.targetType === "direct" && recipientIds.length !== 1)) {
      return blocked("recipient_context_incomplete");
    }

    let verdict;
    try {
      verdict = checkOutbound({
        gameId: input.gameId,
        chatId: input.destination,
        chatKind: input.targetType === "group" ? "group" : "dm",
        recipientPlayerIds: recipientIds,
        text: input.text,
        attachments: [],
        agent: input.agent ?? options.agent ?? "system"
      }, context);
    } catch {
      verdict = { verdict: "block" as const, ruleId: "G7", reason: "Guardian unavailable; fail closed" };
    }

    try {
      await guardianEvents.create({
        game_id: input.gameId,
        intended_chat_id: input.destination,
        intended_text_hash: hashText(input.text),
        intended_text_redacted: redactText(input.text),
        rule_id: verdict.ruleId,
        verdict: verdict.verdict === "allow" ? "allowed" : verdict.verdict === "rewrite" ? "rewritten" : "blocked",
        reason: verdict.reason
      }, db);
    } catch {
      return blocked("guardian_event_write_failed");
    }

    if (verdict.verdict === "block") return blocked(verdict.reason);
    return { verdict: "allow", text: verdict.verdict === "rewrite" && verdict.safeText ? verdict.safeText : input.text };
  };
}
