import type { LinqClient } from "../client";
import { assignments, games, guardianEvents, messages, players, type DatabaseClient } from "../../db";
import type { GuardianInput, GuardianResult } from "../../types";
import { checkOutbound, type GuardianContext } from "../../guardian";
import { getMessagingProvider, type MessagingProvider } from "../../messaging";
import { hashText, redactText } from "../privacy";
import { recordWorkshopEvent } from "../../workshop/record";

export interface CreateGameChatDependencies {
  db?: DatabaseClient;
  linq?: Pick<LinqClient, "createChat" | "updateChat">;
  messaging?: Pick<MessagingProvider, "createGroup">;
  guardian?: (input: GuardianInput, context: GuardianContext) => GuardianResult;
  fromNumber?: string;
}

function containsLink(text: string): boolean {
  return /https?:\/\//i.test(text) || /\bwww\./i.test(text);
}

async function contextFor(gameId: string, db?: DatabaseClient): Promise<GuardianContext> {
  const [game, gamePlayers, gameAssignments] = await Promise.all([
    games.getById(gameId, db),
    players.listByGame(gameId, db),
    assignments.listByGame(gameId, db)
  ]);
  return {
    names: Object.fromEntries(gamePlayers.map((player) => [player.id, player.display_name])),
    nicknames: Object.fromEntries(gamePlayers.map((player) => [player.id, player.display_name.split(/\s+/).filter(Boolean)])),
    handles: Object.fromEntries(gamePlayers.map((player) => [player.id, player.handle])),
    assignments: gameAssignments.map((assignment) => ({ giver_id: assignment.giver_id, receiver_id: assignment.receiver_id })),
    gameId,
    gameState: game?.state
  };
}

export async function createGameChat(
  gameId: string,
  playerIds: string[],
  openingText: string,
  deps: CreateGameChatDependencies = {}
): Promise<string> {
  const db = deps.db;
  const game = await games.getById(gameId, db);
  if (!game) throw new Error(`Game not found: ${gameId}`);
  if (game.group_chat_id) return game.group_chat_id;
  if (containsLink(openingText)) throw new Error("First group message must not contain links");
  if (playerIds.length === 0 || playerIds.length > 31) throw new Error("Group participant count must be between 1 and 31");

  const gamePlayers = await players.listByGame(gameId, db);
  const selected = playerIds
    .map((id) => gamePlayers.find((player) => player.id === id))
    .filter((player): player is NonNullable<typeof player> => Boolean(player));
  if (selected.length !== playerIds.length) throw new Error("Every group participant must belong to the game");
  if (selected.some((player) => !player.dm_chat_id || player.state === "LEFT")) {
    throw new Error("Every group participant must have texted the line first");
  }

  const guardian = deps.guardian ?? checkOutbound;
  let verdict: GuardianResult;
  try {
    verdict = guardian(
      {
        gameId,
        chatId: "pending-group",
        chatKind: "group",
        recipientPlayerIds: selected.map((player) => player.id),
        text: openingText,
        agent: "conductor"
      },
      await contextFor(gameId, db)
    );
  } catch {
    verdict = { verdict: "block", ruleId: "G7", reason: "Guardian unavailable; fail closed" };
  }

  await guardianEvents.create(
    {
      game_id: gameId,
      intended_chat_id: "pending-group",
      intended_text_hash: hashText(openingText),
      intended_text_redacted: redactText(openingText),
      rule_id: verdict.ruleId,
      verdict: verdict.verdict === "allow" ? "allowed" : verdict.verdict === "rewrite" ? "rewritten" : "blocked",
      reason: verdict.reason
    },
    db
  );
  if (verdict.verdict === "block") throw new Error(`Guardian blocked group opening: ${verdict.ruleId}`);

  const text = verdict.verdict === "rewrite" && verdict.safeText ? verdict.safeText : openingText;
  const messaging = deps.messaging ?? (deps.linq
    ? {
        async createGroup(input) {
          const from = deps.fromNumber ?? process.env.LINQ_FROM_NUMBER;
          if (!from) throw new Error("Missing required environment variables: LINQ_FROM_NUMBER");
          const created = await deps.linq!.createChat({
            from,
            to: input.recipients.map((recipient) => recipient.handle),
            message: {
              parts: [{ type: "text", value: input.openingText }],
              idempotency_key: input.idempotencyKey
            }
          });
          if (!created.chatId) throw new Error("Linq did not return a group chat id");
          await deps.linq!.updateChat(created.chatId, { display_name: `Santa Protocol ${input.code}` });
          return { groupId: created.chatId, messageId: created.messageId, fanout: false };
        }
      }
    : getMessagingProvider());
  const result = await messaging.createGroup({
    gameId,
    code: game.code,
    recipients: selected.map((player) => ({ handle: player.handle, displayName: player.display_name })),
    openingText: text,
    idempotencyKey: `game:${gameId}:conductor:group-open`
  });

  if (!result.groupId) throw new Error("Messaging provider did not return a group chat id");
  await games.update(gameId, { group_chat_id: result.groupId }, db);
  await messages.create(
    {
      game_id: gameId,
      chat_id: result.groupId,
      direction: "out",
      linq_message_id: result.messageId ?? null,
      kind: "text",
      body_redacted: redactText(text),
      agent: "conductor",
      guardian_verdict: verdict.verdict === "rewrite" ? "rewritten" : "allowed"
    },
    db
  );
  await recordWorkshopEvent({ gameId, agent: "santa", kind: "group_created", client: db });
  for (let index = 0; index < selected.length; index += 1) {
    await recordWorkshopEvent({
      gameId,
      agent: "santa",
      kind: "player_added",
      count: index + 1,
      client: db
    });
  }
  return result.groupId;
}
