import { assignments, exclusions, games, messages as messageLog, payments, players, polls, wishes, type DatabaseClient } from "../../db";
import type { Game, GameState, InternalEvent, Player, Poll } from "../../types";
import { announceDraw } from "../matchmaker/announce";
import { draw as matchmakerDraw } from "../matchmaker";
import { recordWorkshopEvent } from "../../workshop/record";
import { createInterviewer, factsFromWish, startInterview as interviewerStartInterview } from "../interviewer";
import { isInterviewComplete } from "../interviewer/extract";
import { scoutGiver, type SuggestOptions } from "../giftscout";
import type { IdeaGenerator } from "../giftscout/types";
import { requestPot as treasurerRequestPot } from "../treasurer";
import { reveal as santaReveal } from "../santa";
import { createGameChat } from "../../linq/groups";
import { createPoll } from "../../linq/polls";
import { send } from "../../linq/outbound";
import { copy } from "./copy";
import { conductorReply, conductorReplyCacheKey, type AiReplyResult, type ConductorAiTelemetry } from "./ai-reply";
import { redactText } from "../../linq/privacy";
import { deliverIntents } from "../../linq/deliver-intents";
import { canTransitionGame, transitionGame } from "../../game/state-machine";
import { enqueueJob } from "../../jobs";
import { casUpdate } from "../../db/cas";
import { isUniqueViolation } from "../../db/errors";

export { canTransitionGame };

export interface ConductorDependencies {
  db?: DatabaseClient;
  createGameChat?: typeof createGameChat;
  createPoll?: typeof createPoll;
  outboundSend?: typeof send;
  draw?: typeof matchmakerDraw;
  startInterview?: typeof interviewerStartInterview;
  requestPot?: typeof treasurerRequestPot;
  reveal?: typeof santaReveal;
  scoutGiver?: typeof scoutGiver;
  scoutGenerateIdeas?: IdeaGenerator;
  scoutReply?: SuggestOptions["reply"];
  now?: () => Date;
  reply?: (input: {
    system: string;
    messages: Array<{ role: "user" | "assistant" | "system"; content: string }>;
    maxTokens?: number;
  }) => Promise<AiReplyResult>;
  onTelemetry?: (telemetry: ConductorAiTelemetry) => void;
}

function isNotImplemented(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && (error as { name?: unknown }).name === "NotImplemented";
}

async function activePlayers(gameId: string, db?: DatabaseClient): Promise<Player[]> {
  return (await players.listByGame(gameId, db)).filter((player) => player.state !== "LEFT");
}

async function updateGameState(game: Game, to: GameState, deps: ConductorDependencies): Promise<Game | null> {
  if (game.state === to) return game;
  const result = await transitionGame(game.id, to, { db: deps.db, agent: "conductor" });
  return result.outcome === "advanced" ? result.game : null;
}

async function sendGroupText(game: Game, text: string, purpose: string, deps: ConductorDependencies): Promise<void> {
  if (!game.group_chat_id) return;
  await (deps.outboundSend ?? send)(
    {
      gameId: game.id,
      chatId: game.group_chat_id,
      parts: [{ type: "text", value: text }],
      idempotencyKey: `game:${game.id}:conductor:${purpose}`,
      agent: "conductor"
    },
    { db: deps.db }
  );
}

export async function startPollingIfReady(game: Game, deps: ConductorDependencies): Promise<void> {
  if (game.state !== "OPEN") return;
  const joined = await activePlayers(game.id, deps.db);
  if (joined.length < 3) return;

  let chatId = game.group_chat_id;
  const reuseExistingGroup = Boolean(chatId);
  if (!chatId) {
    chatId = await (deps.createGameChat ?? createGameChat)(
      game.id,
      joined.map((player) => player.id),
      copy.groupOpening,
      { db: deps.db }
    );
    await games.update(game.id, { group_chat_id: chatId }, deps.db);
  }

  const existingBudgetPoll = (await polls.listByGame(game.id, deps.db)).find((poll) => poll.purpose === "budget");
  let pollMessageId = existingBudgetPoll?.linq_message_id ?? null;
  if (!existingBudgetPoll) {
    if (reuseExistingGroup) {
      await sendGroupText({ ...game, group_chat_id: chatId }, copy.groupOpening, "group-open", deps);
    }
    const now = deps.now?.() ?? new Date();
    const budgetOptions = ["$10", "$20", "$30"];
    await (deps.outboundSend ?? send)(
      {
        gameId: game.id,
        chatId,
        parts: [{ type: "text", value: copy.pollIntro }],
        idempotencyKey: `game:${game.id}:conductor:budget-poll-question`,
        agent: "conductor"
      },
      { db: deps.db }
    );
    const poll = await (deps.createPoll ?? createPoll)(chatId, copy.pollIntro, budgetOptions, {
      skipQuestion: true,
      gameId: game.id,
      code: game.code,
      recipients: joined.map((player) => ({ handle: player.handle, displayName: player.display_name }))
    });
    pollMessageId = poll.messageId;
    const closesAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();

    let createdPoll;
    try {
      createdPoll = await polls.create(
        {
          game_id: game.id,
          purpose: "budget",
          linq_message_id: poll.messageId,
          options_json: poll.optionIds.map((optionId, index) => ({
            option_id: optionId,
            text: budgetOptions[index] ?? `Option ${index + 1}`,
            votes: 0
          })),
          closes_at: closesAt
        },
        deps.db
      );
    } catch (error) {
      // A concurrent auto-start runner won the insert race (one budget poll per
      // game is enforced in Postgres). Its poll row is the canonical one; the
      // duplicate Linq poll message is harmless because votes key off the row.
      if (!isUniqueViolation(error)) throw error;
      createdPoll = (await polls.listByGame(game.id, deps.db)).find((row) => row.purpose === "budget");
    }
    if (!createdPoll) return;
    await enqueueJob(
      "poll.close",
      { game_id: game.id, poll_id: createdPoll.id },
      { idempotencyKey: `poll:${createdPoll.id}:close`, runAt: new Date(closesAt), db: deps.db }
    );
    await messageLog.create(
      {
        game_id: game.id,
        chat_id: chatId,
        direction: "out",
        linq_message_id: poll.messageId,
        kind: "poll",
        body_redacted: redactText(copy.pollIntro),
        agent: "conductor",
        guardian_verdict: "allowed"
      },
      deps.db
    );
  }
  if (!pollMessageId) return;
  await transitionGame(game.id, "POLLING", {
    db: deps.db,
    agent: "conductor",
    reason: "budget poll sent",
    patch: { budget_poll_message_id: pollMessageId }
  });
}

export async function recoverOpenGames(deps: ConductorDependencies = {}): Promise<number> {
  let recovered = 0;
  for (const game of await games.listByState("OPEN", deps.db)) {
    try {
      await startPollingIfReady(game, deps);
      const updated = await games.getById(game.id, deps.db);
      if (updated?.state === "POLLING") recovered += 1;
    } catch (error) {
      console.error(
        `conductor.recoverOpenGames failed game=${game.id} reason=${error instanceof Error ? error.name : "unknown"}`
      );
    }
  }
  return recovered;
}

function budgetFromOption(text: string): number | null {
  const match = /(?:\$|£)?\s*(\d+(?:\.\d{2})?)/.exec(text);
  if (!match) return null;
  return Math.round(Number(match[1]) * 100);
}

export async function closePoll(game: Game, poll: Poll, deps: ConductorDependencies): Promise<void> {
  let winnerOptionId = poll.result_option_id;
  if (!winnerOptionId) {
    const winner = [...poll.options_json].sort((a, b) => b.votes - a.votes)[0];
    if (!winner) return;
    // Compare-and-set claim: exactly one concurrent closer wins; the other sees
    // zero rows updated and stops before sending duplicate messages or re-locking.
    const claimed = await casUpdate(
      "polls",
      { result_option_id: winner.option_id },
      [
        { column: "id", operator: "eq", value: poll.id },
        { column: "result_option_id", operator: "is_null", value: null }
      ],
      deps.db
    );
    if (claimed === 0) return;
    winnerOptionId = winner.option_id;
  }
  // A game already past POLLING finished closing (possibly in an earlier
  // crashed-and-retried attempt); there is nothing left to do. Re-read because
  // callers often hold a stale game row.
  const currentState = (await games.getById(game.id, deps.db))?.state;
  if (currentState !== "POLLING") return;
  // Past this point the result is durable. Everything below is idempotent
  // (CAS transitions, idempotency-keyed outbound), so a retry after a crash
  // between the claim and the lock finishes the close instead of abandoning
  // the game in POLLING.
  const winnerText = poll.options_json.find((option) => option.option_id === winnerOptionId)?.text ?? "";
  const budget = budgetFromOption(winnerText);
  await transitionGame(game.id, "LOCKED", {
    db: deps.db,
    agent: "conductor",
    reason: "budget poll closed",
    ...(budget === null ? {} : { patch: { budget_minor: budget } })
  });
  const updated = await games.getById(game.id, deps.db);
  if (updated) {
    await sendGroupText(updated, copy.pollClosed, "poll-closed", deps);
    await handleEvent({ type: "game.locked", game_id: game.id }, deps);
  }
}

/** True once the poll holds at least one vote per active player. Tallies come from Linq. */
export function everyoneVoted(poll: Pick<Poll, "options_json">, activePlayerCount: number): boolean {
  if (activePlayerCount <= 0) return false;
  const votes = poll.options_json.reduce((total, option) => total + option.votes, 0);
  return votes >= activePlayerCount;
}

/**
 * Closes the budget poll as soon as every active player has voted, then locks, draws and starts
 * the interview DMs in the same request. The cron's closeDuePolls stays as the backstop.
 */
async function closePollIfEveryoneVoted(gameId: string, pollId: string, deps: ConductorDependencies): Promise<void> {
  const game = await games.getById(gameId, deps.db);
  if (!game || game.state !== "POLLING") return;
  const poll = await polls.getById(pollId, deps.db);
  if (!poll || poll.game_id !== gameId || poll.purpose !== "budget" || poll.result_option_id) return;
  const joined = await activePlayers(gameId, deps.db);
  if (!everyoneVoted(poll, joined.length)) return;
  await closePoll(game, poll, deps);
}

export async function closeDuePolls(deps: ConductorDependencies = {}): Promise<number> {
  const now = deps.now?.() ?? new Date();
  let closed = 0;
  for (const game of await games.listByState("POLLING", deps.db)) {
    for (const poll of await polls.listByGame(game.id, deps.db)) {
      if (!poll.result_option_id && new Date(poll.closes_at).getTime() <= now.getTime()) {
        await closePoll(game, poll, deps);
        closed += 1;
      }
    }
  }
  return closed;
}

async function handleGameLocked(gameId: string, deps: ConductorDependencies): Promise<void> {
  const db = deps.db;
  let game = await games.getById(gameId, db);
  if (!game) return;
  if (game.state === "POLLING") {
    game = await updateGameState(game, "LOCKED", deps);
  }
  if (!game || game.state !== "LOCKED") return;
  const existingDraw = await assignments.countByGame(gameId, db);
  if (existingDraw > 0) {
    await announceDraw(gameId, existingDraw, db);
    const recovered = await updateGameState(game, "DRAWN", deps);
    if (recovered) await sendGroupText(recovered, copy.namesDrawn, "names-drawn", deps);
    await handleEvent({ type: "game.drawn", game_id: gameId }, deps);
    return;
  }

  const joined = await activePlayers(gameId, db);
  if (joined.length < 3) return;
  const draw = deps.draw ?? matchmakerDraw;
  let result;
  try {
    result = draw(
      joined.map((player) => player.id),
      (await exclusions.listByGame(gameId, db)).map((exclusion) => ({ player_a: exclusion.player_a, player_b: exclusion.player_b })),
      game.id
    );
  } catch (error) {
    if (isNotImplemented(error)) return;
    throw error;
  }

  await assignments.createMany(
    result.pairs.map((pair) => ({
      game_id: gameId,
      giver_id: pair.giver,
      receiver_id: pair.receiver,
      seed: result.seed
    })),
    db
  );
  await announceDraw(gameId, result.pairs.length, db);
  const updated = await games.update(gameId, { state: "DRAWN" }, db);
  if (updated) await sendGroupText(updated, copy.namesDrawn, "names-drawn", deps);
  await handleEvent({ type: "game.drawn", game_id: gameId }, deps);
}

async function runStartInterview(gameId: string, playerId: string, deps: ConductorDependencies): Promise<unknown> {
  if (deps.startInterview) return deps.startInterview(gameId, playerId);
  const interviewer = createInterviewer({
    client: deps.db,
    deliver: (intents) => deliverIntents(intents, { db: deps.db, outboundSend: deps.outboundSend })
  });
  return interviewer.startInterview(gameId, playerId);
}

async function handleGameDrawn(gameId: string, deps: ConductorDependencies): Promise<void> {
  const db = deps.db;
  const game = await games.getById(gameId, db);
  if (!game) return;
  if (game.state === "DRAWN") {
    const updated = await updateGameState(game, "INTERVIEWING", deps);
    if (!updated) return;
    await sendGroupText(updated, copy.interviewsStarted, "interviews-started", deps);
  }

  for (const player of await activePlayers(gameId, db)) {
    try {
      await runStartInterview(gameId, player.id, deps);
    } catch (error) {
      if (!isNotImplemented(error)) throw error;
    }
  }
}

function resolveScoutGiver(deps: ConductorDependencies): typeof scoutGiver {
  if (deps.scoutGiver) return deps.scoutGiver;
  if (!deps.scoutGenerateIdeas && !deps.scoutReply) return scoutGiver;
  return (gameId, giverId, options) =>
    scoutGiver(gameId, giverId, {
      ...options,
      generateIdeas: deps.scoutGenerateIdeas ?? options?.generateIdeas,
      reply: deps.scoutReply ?? options?.reply
    });
}

/**
 * Runs Gift Scout once per active giver who has an assignment and sends each of
 * them one DM with the composed ideas bubble. A giver without a DM chat or a
 * failing scout never blocks the other givers or the move into COLLECTING, and
 * nothing here logs pairings or wish text.
 */
async function runGiftScouts(gameId: string, deps: ConductorDependencies): Promise<void> {
  const db = deps.db;
  const [joined, gameAssignments] = await Promise.all([activePlayers(gameId, db), assignments.listByGame(gameId, db)]);
  const giverIds = new Set(gameAssignments.map((assignment) => assignment.giver_id));
  const scout = resolveScoutGiver(deps);
  const givers = joined.filter((player) => giverIds.has(player.id));
  // Ideas are drafted in parallel (the model call is the slow part), but the DMs
  // are sent one at a time: the outbound queue is built for a sequential caller.
  const runs = await Promise.all(
    givers.map(async (player) => {
      try {
        const run = await scout(gameId, player.id, { client: db });
        return { player, run };
      } catch (error) {
        if (!isNotImplemented(error)) {
          console.warn(`giftscout.scout failed game=${gameId} player=${player.id} reason=${error instanceof Error ? error.name : "unknown"}`);
        }
        return null;
      }
    })
  );
  for (const entry of runs) {
    if (!entry) continue;
    const { player, run } = entry;
    if (!player.dm_chat_id) {
      console.info(`giftscout.dm skipped game=${gameId} player=${player.id} reason=no_dm_chat`);
      continue;
    }
    try {
      await (deps.outboundSend ?? send)(
        {
          gameId,
          chatId: player.dm_chat_id,
          parts: [{ type: "text", value: run.message }],
          idempotencyKey: `game:${gameId}:giftscout:ideas:${player.id}`,
          agent: "giftscout"
        },
        { db }
      );
    } catch (error) {
      if (isNotImplemented(error)) continue;
      console.warn(`giftscout.dm failed game=${gameId} player=${player.id} reason=${error instanceof Error ? error.name : "unknown"}`);
    }
  }
}

async function moveToCollectingIfReady(gameId: string, deps: ConductorDependencies): Promise<void> {
  const db = deps.db;
  const game = await games.getById(gameId, db);
  if (!game || game.state !== "INTERVIEWING") return;
  const joined = await activePlayers(gameId, db);
  const wishedPlayerIds = new Set(
    (await wishes.listByGame(gameId, db))
      .filter((wish) => isInterviewComplete(factsFromWish(wish)))
      .map((wish) => wish.player_id)
  );
  if (joined.length === 0 || joined.some((player) => !wishedPlayerIds.has(player.id))) return;

  const updated = await updateGameState(game, "COLLECTING", deps);
  if (!updated) return;
  await runGiftScouts(gameId, deps);
  await sendGroupText(updated, copy.collecting, "collecting", deps);
  try {
    if (deps.requestPot) await deps.requestPot(gameId);
    else {
      await treasurerRequestPot(gameId, {
        client: deps.db,
        send: (intent) => (deps.outboundSend ?? send)(intent, { db: deps.db }),
        notifyConductor: (event) => handleEvent(event, deps)
      });
    }
  } catch (error) {
    if (!isNotImplemented(error)) throw error;
  }
}

async function handlePaymentSucceeded(
  event: Extract<InternalEvent, { type: "payment.succeeded" }>,
  deps: ConductorDependencies
): Promise<void> {
  const db = deps.db;
  const player = await players.getById(event.player_id, db);
  if (player && player.game_id === event.game_id && player.state !== "LEFT" && player.state !== "REVEALED") {
    await players.update(player.id, { state: "PAID" }, db);
  }

  const game = await games.getById(event.game_id, db);
  if (!game || game.state !== "COLLECTING") return;
  const joined = await activePlayers(event.game_id, db);
  const successfulPayers = new Set(
    (await payments.listByGame(event.game_id, db))
      .filter((payment) => payment.purpose === "pot" && payment.status === "succeeded")
      .map((payment) => payment.player_id)
  );
  if (joined.length === 0 || joined.some((player) => !successfulPayers.has(player.id))) return;
  // Demo pots are all marked paid at once, so stamp every payer PAID before the reveal.
  for (const payer of joined) {
    if (payer.state !== "PAID" && payer.state !== "REVEALED") await players.update(payer.id, { state: "PAID" }, db);
  }

  const updated = await updateGameState(game, "READY", deps);
  if (!updated) return;
  await sendGroupText(updated, copy.ready, "ready", deps);
  await handleEvent({ type: "game.ready_to_reveal", game_id: event.game_id }, deps);
}

export function shouldAnswerGroupMessage(text: string): boolean {
  return /\?/.test(text) || /^\s*(when|what|how|can|do|is|are)\b/i.test(text);
}

async function answerGroupMessage(
  event: Extract<InternalEvent, { type: "group.message" }>,
  deps: ConductorDependencies
): Promise<void> {
  if (!shouldAnswerGroupMessage(event.text)) return;
  const game = await games.getById(event.game_id, deps.db);
  if (!game?.group_chat_id || game.group_chat_id !== event.chat_id) return;

  const result = await (deps.reply ?? conductorReply)({
    system:
      "You are the Santa Protocol Conductor, speaking as a warm, jolly Father Christmas and an organised host. Answer in British English, at most two short sentences, plain text, at most one approved emoji, never reveal Secret Santa pairs, and mention texting STOP only when useful. Use ho ho ho only where it fits naturally, not in every reply.",
    messages: [{ role: "user", content: event.text }],
    maxTokens: 120
  });
  deps.onTelemetry?.(result.telemetry);
  await (deps.outboundSend ?? send)(
    {
      gameId: game.id,
      chatId: event.chat_id,
      parts: [{ type: "text", value: result.text }],
      idempotencyKey: conductorReplyCacheKey(game.id, event.sender_player_id, event.text),
      agent: "conductor"
    },
    { db: deps.db }
  );
}

export async function handleEvent(event: InternalEvent, deps: ConductorDependencies = {}): Promise<void> {
  if (event.type === "player.joined") {
    const game = await games.getById(event.game_id, deps.db);
    if (game) {
      const joined = await activePlayers(game.id, deps.db);
      await recordWorkshopEvent({
        gameId: game.id,
        agent: "santa",
        kind: "join",
        count: joined.length,
        client: deps.db
      });
      // Create the group chat and send the budget poll in this request. The
      // durable game.autostart job is the retry record: if this inline attempt
      // fails (or this instance dies mid-flight), the job queue retries with
      // backoff and the cron sweep drains it, so no game ever needs a manual tick.
      // Only enqueue once the game can actually start: a job enqueued at one or
      // two players would drain as a no-op and the dedupe key would then block
      // the retry that matters.
      if (joined.length >= 3) {
        await enqueueJob(
          "game.autostart",
          { game_id: game.id },
          { idempotencyKey: `game:${game.id}:autostart`, db: deps.db }
        );
      }
      try {
        await startPollingIfReady(game, deps);
      } catch (error) {
        console.error(
          `conductor.budgetPoll failed game=${game.id} reason=${error instanceof Error ? error.name : "unknown"}`
        );
      }
    }
    return;
  }
  if (event.type === "group.message") {
    await answerGroupMessage(event, deps);
    return;
  }
  if (event.type === "poll.vote") {
    await closePollIfEveryoneVoted(event.game_id, event.poll_id, deps);
    return;
  }
  if (event.type === "game.locked") {
    await handleGameLocked(event.game_id, deps);
    return;
  }
  if (event.type === "game.drawn") {
    await handleGameDrawn(event.game_id, deps);
    return;
  }
  if (event.type === "wish.updated") {
    const complete = (await wishes.listByGame(event.game_id, deps.db)).filter((wish) =>
      isInterviewComplete(factsFromWish(wish))
    ).length;
    if (complete > 0) {
      await recordWorkshopEvent({
        gameId: event.game_id,
        agent: "interviewer",
        kind: "wishlist",
        count: complete,
        client: deps.db
      });
    }
    await moveToCollectingIfReady(event.game_id, deps);
    return;
  }
  if (event.type === "payment.succeeded") {
    await handlePaymentSucceeded(event, deps);
    return;
  }
  if (event.type === "game.ready_to_reveal") {
    let game = await games.getById(event.game_id, deps.db);
    if (game?.state === "COLLECTING") {
      const updated = await updateGameState(game, "READY", deps);
      if (updated) {
        game = updated;
        await sendGroupText(updated, copy.ready, "ready", deps);
      }
    }
    if (game?.state === "READY") await (deps.reveal ?? santaReveal)(event.game_id, { db: deps.db, send: deps.outboundSend });
  }
}

export { createConductorConversationEngine } from "./conversation";
