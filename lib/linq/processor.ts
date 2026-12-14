import { handleEvent as conductorHandleEvent } from "../agents/conductor";
import { createInterviewer, handleDm as interviewerHandleDm } from "../agents/interviewer";
import { onPaymentSucceeded as treasurerOnPaymentSucceeded } from "../agents/treasurer";
import { assignments, games, messages, payments, players, polls, type DatabaseClient } from "../db";
import type { Game, InternalEvent, Player } from "../types";
import { copy, dmStageCopy, joinClosedCopy, statusCopy } from "../agents/conductor/copy";
import { closeDuePolls } from "../agents/conductor";
import { parseCasualCommand } from "./commands";
import { applyLinqVote, applyLinqVoteForExcluded, applySmsVote, applyVoteWithdrawal, adjustRemoteVotes, linqVotersOf, parseBudgetVoteText, pollIsOpen, withExactRemoteVotes } from "./polls/sms-votes";
import type { AiReplyResult, ConductorAiTelemetry } from "../agents/conductor/ai-reply";
import { send, sendSystemText } from "./outbound";
import { createLinqClient, type LinqClient } from "./client";
import { isSeededOrMockPlayer, findGameByGroupChatId, findPlayerContextByChat, findPlayerInGame } from "./lookup";
import {
  isStopOrLeaveText,
  normaliseWebhookPayload,
  parseJoinText,
  type NormalisedMessageEvent,
  type NormalisedPollVoteEvent,
  type NormalisedPaymentEvent
} from "./normalise";
import { redactText } from "./privacy";
import { deliverIntents } from "./deliver-intents";
import { trackShipmasUser } from "./track";

export interface ProcessWebhookDependencies {
  db?: DatabaseClient;
  conductor?: typeof conductorHandleEvent;
  interviewer?: typeof interviewerHandleDm;
  treasurer?: typeof treasurerOnPaymentSucceeded;
  outboundSend?: typeof send;
  systemTextSend?: typeof sendSystemText;
  track?: (sender: string) => unknown;
  demoMode?: boolean;
  appUrl?: string | null;
  onAiTelemetry?: (telemetry: ConductorAiTelemetry) => void;
  linq?: Partial<Pick<LinqClient, "getPoll" | "sendMessage" | "addParticipant" | "removeParticipant">>;
  reply?: (input: {
    system: string;
    messages: Array<{ role: "user" | "assistant" | "system"; content: string }>;
    maxTokens?: number;
  }) => Promise<AiReplyResult>;
}

async function invokeConductor(event: InternalEvent, deps: ProcessWebhookDependencies): Promise<void> {
  try {
    if (deps.conductor) {
      await deps.conductor(event);
      return;
    }
    await conductorHandleEvent(event, {
      db: deps.db,
      onTelemetry: deps.onAiTelemetry,
      outboundSend: deps.outboundSend,
      reply: deps.reply
    });
  } catch (error) {
    console.error("[w1] conductor event processing failed", {
      gameId: event.game_id,
      eventType: event.type,
      error: error instanceof Error ? error.name : "unknown"
    });
    throw error;
  }
}

function isNotImplemented(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && (error as { name?: unknown }).name === "NotImplemented";
}

async function ignoreUnimplemented(call: () => Promise<unknown>): Promise<void> {
  try {
    await call();
  } catch (error) {
    if (!isNotImplemented(error)) throw error;
  }
}

function fireAndForgetTrack(sender: string, deps: ProcessWebhookDependencies): void {
  const track = deps.track ?? trackShipmasUser;
  try {
    void Promise.resolve(track(sender)).catch(() => {});
  } catch {
  }
}

function displayNameForHandle(handle: string): string {
  const suffix = handle.replace(/\D/g, "").slice(-4) || "0000";
  return `Elf${suffix}`;
}

async function logInbound(
  game: Game,
  player: Player | null,
  event: NormalisedMessageEvent,
  db?: DatabaseClient
): Promise<void> {
  await messages.create(
    {
      game_id: game.id,
      player_id: player?.id ?? null,
      chat_id: event.chatId,
      direction: "in",
      linq_message_id: event.messageId || null,
      kind: event.media.length > 0 ? "media" : "text",
      body_redacted: redactText(event.text || `[${event.media.length} media]`),
      agent: "system",
      guardian_verdict: "na"
    },
    db
  );
}

async function handleJoin(
  event: NormalisedMessageEvent,
  game: Game,
  refCode: string | undefined,
  deps: ProcessWebhookDependencies
): Promise<void> {
  const db = deps.db;

  if (
    event.messageId &&
    (await messages.listByGame(game.id, db)).some((row) => row.direction === "in" && row.linq_message_id === event.messageId)
  ) {
    return;
  }

  if (refCode && !game.referred_by_game_id) {
    const referrer = await games.getByRefCode(refCode, db);
    if (referrer && referrer.id !== game.id) await games.update(game.id, { referred_by_game_id: referrer.id }, db);
  }

  let player = await players.getByGameAndHandle(game.id, event.senderHandle, db);
  const created = !player;
  // Joining stays open while the poll is open — but only when the player can
  // actually be added to the existing Linq group, so nobody becomes active
  // without group membership. From LOCKED onward joining is closed for good.
  const rejoining = !created && player?.state === "LEFT";
  const needsActivation = created || rejoining;
  // POLLING alone is not sufficient: the budget poll must still be logically
  // open. Once the deadline has passed the newcomer could never vote, yet
  // would raise the everyone-voted bar and deadlock the draw.
  let pollingJoinable = false;
  let pollingExpired = false;
  if (game.state === "POLLING" && game.group_chat_id) {
    const budgetPoll = (await polls.listByGame(game.id, db)).find((row) => row.purpose === "budget");
    pollingJoinable = Boolean(budgetPoll && pollIsOpen(budgetPoll, new Date()));
    pollingExpired = Boolean(budgetPoll && !pollingJoinable);
  }
  const joinOpen = game.state === "OPEN" || pollingJoinable;
  if (needsActivation && !joinOpen) {
    await logInbound(game, player ?? null, event, db);
    await sendSystemReply(event, pollingExpired ? copy.pollExpiredJoin : joinClosedCopy(game.state), "join-closed", deps);
    return;
  }
  // POLLING joins are only real once the provider accepts the participant add;
  // try before creating or reactivating anyone so a failure leaves no active
  // player who cannot participate. Already-active duplicate JOINs never re-add.
  if (needsActivation && pollingJoinable && game.group_chat_id) {
    const added = await tryAddParticipant(game.group_chat_id, event.senderHandle, deps);
    if (!added) {
      await logInbound(game, player ?? null, event, db);
      await sendSystemReply(event, copy.joinAddFailed(game.code), "join-add-failed", deps);
      return;
    }
    // The add round-trip takes time: the final vote may have closed the poll
    // and triggered the draw meanwhile, or the deadline may have expired even
    // if the close job has not run yet. Activating now would produce an active
    // player the draw omitted, making the Guardian fail closed for everyone —
    // or a voter who can never vote, deadlocking the early close. Roll the
    // participant add back so they are not left inside a group they never joined.
    const fresh = await games.getById(game.id, db);
    const freshPoll = fresh?.state === "POLLING"
      ? (await polls.listByGame(game.id, db)).find((row) => row.purpose === "budget")
      : undefined;
    const stillOpen = Boolean(fresh?.state === "POLLING" && fresh.group_chat_id && freshPoll && pollIsOpen(freshPoll, new Date()));
    if (!stillOpen) {
      const expiredDuringAdd = Boolean(fresh?.state === "POLLING" && freshPoll);
      await tryRemoveParticipant(game.group_chat_id, event.senderHandle, deps);
      await logInbound(game, player ?? null, event, db);
      await sendSystemReply(event, expiredDuringAdd ? copy.pollExpiredJoin : joinClosedCopy(fresh?.state ?? game.state), "join-closed", deps);
      return;
    }
  }
  if (!player) {
    player = await players.create(
      {
        game_id: game.id,
        handle: event.senderHandle,
        display_name: displayNameForHandle(event.senderHandle),
        dm_chat_id: event.chatId,
        state: "CONSENTED",
        consented_at: new Date().toISOString(),
        joined_via: "sms_link"
      },
      db
    );
  } else if (!player.dm_chat_id || player.state === "LEFT") {
    player = await players.update(
      player.id,
      {
        dm_chat_id: player.dm_chat_id ?? event.chatId,
        state: player.state === "LEFT" ? "CONSENTED" : player.state,
        consented_at: player.consented_at ?? new Date().toISOString()
      },
      db
    );
  }

  if (!player) throw new Error("Player join failed");
  await logInbound(game, player, event, db);

  if (created) {
    const isOrganiser = !game.organiser_player_id;
    await (deps.outboundSend ?? send)(
      {
        gameId: game.id,
        chatId: event.chatId,
        parts: [{ type: "text", value: isOrganiser ? copy.zeroSignupWelcome(game.code) : copy.welcome(game.code) }],
        idempotencyKey: `game:${game.id}:conductor:join:${player.id}`,
        agent: "conductor"
      },
      { db }
    );
    await (deps.outboundSend ?? send)(
      {
        gameId: game.id,
        chatId: event.chatId,
        parts: [
          {
            type: "text",
            value: isOrganiser ? copy.zeroSignupNextSteps : game.state === "POLLING" ? copy.lateJoinNextSteps : copy.joinNextSteps
          }
        ],
        idempotencyKey: `game:${game.id}:conductor:join-next:${player.id}`,
        agent: "conductor"
      },
      { db }
    );

    if (isOrganiser) await games.update(game.id, { organiser_player_id: player.id }, db);
    await invokeConductor({ type: "player.joined", game_id: game.id, player_id: player.id }, deps);
  } else {
    // A rejoining player needs the same guidance as any late joiner: the poll
    // is already open and they may not see it, so they can vote by text.
    const returningCopy = rejoining && game.state === "POLLING" ? copy.lateJoinNextSteps : copy.alreadyJoined(game.code);
    await (deps.outboundSend ?? send)(
      {
        gameId: game.id,
        chatId: event.chatId,
        parts: [{ type: "text", value: returningCopy }],
        idempotencyKey: `game:${game.id}:conductor:already-joined:${player.id}:${inboundMessageKey(event)}`,
        agent: "conductor"
      },
      { db }
    );
  }
}

function inboundMessageKey(event: NormalisedMessageEvent): string {
  return event.messageId || event.eventId || "missing-message-id";
}

function systemReplyIdempotencyKey(event: NormalisedMessageEvent, purpose: string): string {
  return `linq:inbound:${inboundMessageKey(event)}:system:${purpose}`;
}

async function sendSystemReply(
  event: NormalisedMessageEvent,
  text: string,
  purpose: string,
  deps: ProcessWebhookDependencies
): Promise<void> {
  const input = {
    chatId: event.chatId,
    text,
    idempotencyKey: systemReplyIdempotencyKey(event, purpose)
  };
  if (deps.systemTextSend) {
    await deps.systemTextSend(input);
    return;
  }
  const linq = deps.linq?.sendMessage ? (deps.linq as Pick<LinqClient, "sendMessage">) : undefined;
  await sendSystemText(input, { linq });
}

async function sendUnknownJoinReply(
  event: NormalisedMessageEvent,
  deps: ProcessWebhookDependencies,
  context?: { game: Game; player: Player } | null
): Promise<void> {
  if (context) {
    const db = deps.db;
    let player = context.player;
    if (!event.isGroup && player.dm_chat_id !== event.chatId) {
      player = (await players.update(player.id, { dm_chat_id: event.chatId }, db)) ?? player;
    }
    await logInbound(context.game, player, event, db);
    await (deps.outboundSend ?? send)(
      {
        gameId: context.game.id,
        chatId: event.chatId,
        parts: [{ type: "text", value: copy.joinUnknown }],
        idempotencyKey: `game:${context.game.id}:conductor:unknown-join:${player.id}:${inboundMessageKey(event)}`,
        agent: "conductor"
      },
      { db }
    );
    return;
  }

  await sendSystemReply(event, copy.joinUnknown, "unknown-join", deps);
}

function invitePageUrl(game: Game, deps: ProcessWebhookDependencies): string | null {
  const base = deps.appUrl === undefined ? process.env.NEXT_PUBLIC_APP_URL : deps.appUrl;
  if (!base) return null;
  try {
    const url = new URL(`/j/${encodeURIComponent(game.code)}`, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function liveBoardUrl(game: Game, deps: ProcessWebhookDependencies): string | null {
  const base = deps.appUrl === undefined ? process.env.NEXT_PUBLIC_APP_URL : deps.appUrl;
  if (!base) return null;
  try {
    const url = new URL(`/live/${encodeURIComponent(game.code)}`, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

async function sendZeroSignupMessages(
  game: Game,
  player: Player,
  event: NormalisedMessageEvent,
  deps: ProcessWebhookDependencies
): Promise<void> {
  const outboundSend = deps.outboundSend ?? send;
  const welcome = await outboundSend(
    {
      gameId: game.id,
      chatId: event.chatId,
      parts: [{ type: "text", value: copy.zeroSignupWelcome(game.code) }],
      idempotencyKey: `game:${game.id}:conductor:zero-signup-welcome:${player.id}`,
      agent: "conductor"
    },
    { db: deps.db }
  );

  await outboundSend(
    {
      gameId: game.id,
      chatId: event.chatId,
      parts: [{ type: "text", value: copy.zeroSignupNextSteps }],
      idempotencyKey: `game:${game.id}:conductor:zero-signup-next:${player.id}`,
      agent: "conductor"
    },
    { db: deps.db }
  );

  if (welcome?.status === "blocked") return;
  // Sent after the welcome messages, never as the first text of the chat:
  // provider rules only forbid links in the very first message.
  const inviteUrl = invitePageUrl(game, deps);
  if (inviteUrl) {
    await outboundSend(
      {
        gameId: game.id,
        chatId: event.chatId,
        parts: [{ type: "text", value: copy.inviteLink(inviteUrl) }],
        idempotencyKey: `game:${game.id}:conductor:zero-signup-invite-link:${player.id}`,
        agent: "conductor"
      },
      { db: deps.db }
    );
  }
  const boardUrl = liveBoardUrl(game, deps);
  if (!boardUrl) return;
  await outboundSend(
    {
      gameId: game.id,
      chatId: event.chatId,
      parts: [{ type: "text", value: copy.liveBoard(boardUrl) }],
      idempotencyKey: `game:${game.id}:conductor:zero-signup-live-board:${player.id}`,
      agent: "conductor"
    },
    { db: deps.db }
  );
}

async function handleZeroSignupJoin(event: NormalisedMessageEvent, deps: ProcessWebhookDependencies): Promise<void> {
  const db = deps.db;
  const displayName = displayNameForHandle(event.senderHandle);
  const created = await games.createUnique(
    {
      name: `${displayName}'s Secret Santa`,
      state: "OPEN",
      is_demo: false,
      currency: "usd",
      budget_minor: 0,
      rules_json: {}
    },
    db
  );
  const player = await players.create(
    {
      game_id: created.id,
      handle: event.senderHandle,
      display_name: displayName,
      dm_chat_id: event.chatId,
      state: "CONSENTED",
      consented_at: new Date().toISOString(),
      joined_via: "sms_link"
    },
    db
  );
  const game = await games.update(created.id, { organiser_player_id: player.id }, db);
  if (!game) throw new Error("Zero-signup organiser update failed");

  await logInbound(game, player, event, db);
  await sendZeroSignupMessages(game, player, event, deps);
  await invokeConductor({ type: "player.joined", game_id: game.id, player_id: player.id }, deps);
}

async function handleBareJoinReminder(
  event: NormalisedMessageEvent,
  context: { game: Game; player: Player },
  deps: ProcessWebhookDependencies
): Promise<void> {
  const db = deps.db;
  let player = context.player;
  if (player.dm_chat_id !== event.chatId) {
    player = (await players.update(player.id, { dm_chat_id: event.chatId }, db)) ?? player;
  }
  await logInbound(context.game, player, event, db);
  await (deps.outboundSend ?? send)(
    {
      gameId: context.game.id,
      chatId: event.chatId,
      parts: [{ type: "text", value: copy.joinReminder(context.game.code) }],
      idempotencyKey: `game:${context.game.id}:conductor:join-reminder:${player.id}:${inboundMessageKey(event)}`,
      agent: "conductor"
    },
    { db }
  );
}

async function handleStop(
  event: NormalisedMessageEvent,
  context: { game: Game; player: Player },
  deps: ProcessWebhookDependencies
): Promise<void> {
  const db = deps.db;
  await logInbound(context.game, context.player, event, db);
  if (context.player.state !== "LEFT") {
    await players.update(context.player.id, { state: "LEFT" }, db);
    // A departed player's logical votes leave with them while the poll is open:
    // keeping them would let a smaller active roster close the poll on ballots
    // cast by players no longer in the game. Once the deadline has passed the
    // tally is frozen — stripping then would rewrite a decided outcome.
    const now = new Date();
    for (const poll of await polls.listByGame(context.game.id, db)) {
      if (!pollIsOpen(poll, now)) continue;
      const withdrawn = applyVoteWithdrawal(poll.options_json, context.player.id);
      if (withdrawn.some((option, index) => option.votes !== poll.options_json[index].votes)) {
        await polls.update(poll.id, { options_json: withdrawn }, db);
      }
    }
    // Group removal plus the post-draw giver notice; skipped on duplicate STOP
    // because this whole block only runs on the active-to-LEFT transition.
    await handleDepartureSideEffects(context.game, context.player, deps);
    await (deps.outboundSend ?? send)(
      {
        gameId: context.game.id,
        chatId: context.player.dm_chat_id ?? event.chatId,
        parts: [{ type: "text", value: copy.stopped }],
        idempotencyKey: `game:${context.game.id}:conductor:stop:${context.player.id}`,
        agent: "conductor"
      },
      { db }
    );
  }
}

async function runInterviewerDm(
  gameId: string,
  playerId: string,
  text: string,
  media: NormalisedMessageEvent["media"],
  deps: ProcessWebhookDependencies
): Promise<Awaited<ReturnType<typeof interviewerHandleDm>>> {
  if (deps.interviewer) return deps.interviewer(gameId, playerId, text, media);
  const interviewer = createInterviewer({
    client: deps.db,
    deliver: (intents) => deliverIntents(intents, { db: deps.db, outboundSend: deps.outboundSend })
  });
  return interviewer.handleDm(gameId, playerId, text, media);
}

async function sendCasualCommandReply(
  event: NormalisedMessageEvent,
  context: { game: Game; player: Player },
  command: "help" | "status",
  deps: ProcessWebhookDependencies
): Promise<void> {
  const db = deps.db;
  const { game, player } = context;
  if (!event.isGroup && player.dm_chat_id !== event.chatId) {
    await players.update(player.id, { dm_chat_id: event.chatId }, db);
  }
  await logInbound(game, player, event, db);
  const text = command === "help" ? copy.help : statusCopy(game.state);
  await (deps.outboundSend ?? send)(
    {
      gameId: game.id,
      chatId: event.chatId,
      parts: [{ type: "text", value: text }],
      idempotencyKey: `game:${game.id}:conductor:${command}:${player.id}:${inboundMessageKey(event)}`,
      agent: "conductor"
    },
    { db }
  );
}

/** Best-effort group participant add; returns false when the provider rejects it. */
async function tryAddParticipant(chatId: string, handle: string, deps: ProcessWebhookDependencies): Promise<boolean> {
  try {
    const linq = deps.linq?.addParticipant ? (deps.linq as Pick<LinqClient, "addParticipant">) : createLinqClient();
    await linq.addParticipant(chatId, handle);
    return true;
  } catch {
    return false;
  }
}

/** Best-effort group participant removal; never fails the leave itself. */
async function tryRemoveParticipant(chatId: string, handle: string, deps: ProcessWebhookDependencies): Promise<void> {
  try {
    const linq = deps.linq?.removeParticipant ? (deps.linq as Pick<LinqClient, "removeParticipant">) : createLinqClient();
    await linq.removeParticipant(chatId, handle);
  } catch (error) {
    // Departure must not fail on a provider error, and the log must never
    // carry phone digits even if the provider echoes the handle back.
    const message = error instanceof Error ? error.message : "unknown";
    console.warn("linq participant removal failed", message.replace(/\+?\d[\d\s()-]{6,}\d/g, "[redacted]"));
  }
}

/** Shared leaver side effects: group removal plus the post-draw giver notice. */
async function handleDepartureSideEffects(game: Game, player: Player, deps: ProcessWebhookDependencies): Promise<void> {
  if (game.group_chat_id) await tryRemoveParticipant(game.group_chat_id, player.handle, deps);
  await notifyGiverOfReceiverLeft(game, player, deps);
}

/**
 * Post-draw leaver handling: if the departing player was someone's assigned
 * receiver, the giver gets one short kind DM so they are not shopping for a
 * player who is no longer in the game. The receiver is never named (the giver
 * already knows, but there is no reason to repeat it) and nothing goes to the
 * group. Skipped silently pre-draw, when the giver also left, or without a DM.
 */
async function notifyGiverOfReceiverLeft(game: Game, leaver: Player, deps: ProcessWebhookDependencies): Promise<void> {
  const db = deps.db;
  const assignment = (await assignments.listByGame(game.id, db)).find((row) => row.receiver_id === leaver.id);
  if (!assignment) return;
  const giver = await players.getById(assignment.giver_id, db);
  if (!giver || giver.state === "LEFT" || !giver.dm_chat_id) return;
  await (deps.outboundSend ?? send)(
    {
      gameId: game.id,
      chatId: giver.dm_chat_id,
      parts: [{ type: "text", value: copy.receiverLeft }],
      idempotencyKey: `game:${game.id}:conductor:receiver-left:${giver.id}`,
      agent: "conductor"
    },
    { db }
  );
}

/**
 * SMS text voting fallback: while the budget poll is open, a group text that is
 * clearly exactly one budget choice counts as that player's vote. One vote per
 * player, changeable until close, never counted after closes_at. Ambiguous or
 * casual texts fall through to ordinary group-message handling. Returns true
 * when the text was a vote.
 */
async function handleSmsBudgetVote(
  event: NormalisedMessageEvent,
  context: { game: Game; player: Player },
  deps: ProcessWebhookDependencies
): Promise<boolean> {
  const db = deps.db;
  const { game, player } = context;
  if (player.state === "LEFT") return false;
  const poll = (await polls.listByGame(game.id, db)).find((row) => row.purpose === "budget" && !row.result_option_id);
  if (!poll) return false;
  const optionId = parseBudgetVoteText(event.text, poll.options_json);
  if (!optionId) return false;
  if (!pollIsOpen(poll, new Date())) return false;

  const updated = applySmsVote(poll.options_json, optionId, player.id);
  if (!updated) return false;
  await logInbound(game, player, event, db);
  await polls.update(poll.id, { options_json: updated }, db);

  const chosen = updated.find((option) => option.option_id === optionId);
  await (deps.outboundSend ?? send)(
    {
      gameId: game.id,
      chatId: event.chatId,
      parts: [{ type: "text", value: copy.voteAck(chosen?.text ?? "your choice") }],
      idempotencyKey: `game:${game.id}:conductor:vote-ack:${player.id}:${inboundMessageKey(event)}`,
      agent: "conductor"
    },
    { db }
  );
  // Reuse the poll.vote conductor path so the poll still closes the moment every
  // active player has voted, whatever channel they voted on.
  await invokeConductor(
    {
      type: "poll.vote",
      game_id: game.id,
      poll_id: poll.id,
      option_id: optionId,
      player_id: player.id,
      op: "add"
    },
    deps
  );
  return true;
}

async function processInboundMessage(event: NormalisedMessageEvent, deps: ProcessWebhookDependencies): Promise<void> {
  const db = deps.db;
  const casualCommand = parseCasualCommand(event.text);
  const join = parseJoinText(event.text);
  const codedJoin = join && join.code !== null ? join : null;
  const joinGame = codedJoin ? await games.getByCode(codedJoin.code, db) : null;
  const groupGame = event.isGroup ? await findGameByGroupChatId(event.chatId, db) : null;
  const groupPlayer = groupGame ? await findPlayerInGame(groupGame.id, event.senderHandle, db) : null;
  const existingContext = event.isGroup ? null : await findPlayerContextByChat(event.chatId, event.senderHandle, db);
  const demoMode = deps.demoMode ?? process.env.DEMO_MODE === "true";
  const trackingGame = joinGame ?? existingContext?.game ?? groupGame ?? null;
  const trackingPlayer = existingContext?.player ?? groupPlayer ?? null;

  if (!demoMode && !isSeededOrMockPlayer(trackingGame, trackingPlayer)) {
    fireAndForgetTrack(event.senderHandle, deps);
  }

  if (join?.bare === true && !event.isGroup) {
    if (existingContext) await handleBareJoinReminder(event, existingContext, deps);
    else await handleZeroSignupJoin(event, deps);
    return;
  }

  if (codedJoin && !event.isGroup) {
    if (!joinGame) await sendUnknownJoinReply(event, deps, existingContext);
    else await handleJoin(event, joinGame, codedJoin.refCode, deps);
    return;
  }

  if (event.isGroup) {
    const game = groupGame;
    const player = groupPlayer;
    if (!game || !player) return;
    if (casualCommand === "stop" || isStopOrLeaveText(event.text)) {
      await handleStop(event, { game, player }, deps);
      return;
    }
    if (casualCommand === "help" || casualCommand === "status") {
      await sendCasualCommandReply(event, { game, player }, casualCommand, deps);
      return;
    }
    if (game.state === "POLLING" && (await handleSmsBudgetVote(event, { game, player }, deps))) return;
    await logInbound(game, player, event, db);
    await invokeConductor(
      {
        type: "group.message",
        game_id: game.id,
        chat_id: event.chatId,
        sender_player_id: player.id,
        text: event.text
      },
      deps
    );
    return;
  }

  if (!existingContext) {
    // Zero-signup requires an explicit JOIN (handled above). A casual or unknown
    // first text must never silently create a game: it gets the friendly join
    // explainer instead. STOP from a stranger needs no answer at all.
    if (casualCommand !== "stop" && !isStopOrLeaveText(event.text)) {
      await sendSystemReply(event, copy.helpUnknown, "help-unknown", deps);
    }
    return;
  }
  if (casualCommand === "stop" || isStopOrLeaveText(event.text)) {
    await handleStop(event, existingContext, deps);
    return;
  }
  if (casualCommand === "help" || casualCommand === "status") {
    await sendCasualCommandReply(event, existingContext, casualCommand, deps);
    return;
  }

  const { game, player } = existingContext;
  if (player.dm_chat_id !== event.chatId) await players.update(player.id, { dm_chat_id: event.chatId }, db);
  await logInbound(game, player, event, db);

  let wishUpdated = false;
  const stageCopy = dmStageCopy(game.state);
  if (stageCopy) {
    await (deps.outboundSend ?? send)(
      {
        gameId: game.id,
        chatId: event.chatId,
        parts: [{ type: "text", value: stageCopy }],
        idempotencyKey: `game:${game.id}:conductor:dm-stage:${player.id}:${inboundMessageKey(event)}`,
        agent: "conductor"
      },
      { db }
    );
  } else {
    try {
      wishUpdated = Boolean(await runInterviewerDm(game.id, player.id, event.text, event.media, deps));
      // The Interviewer has its own opt-out path that bypasses handleStop;
      // the giver notice must still fire when that path marks the player LEFT.
      const after = await players.getById(player.id, db);
      if (after && after.state === "LEFT" && player.state !== "LEFT") {
        await handleDepartureSideEffects(game, after, deps);
      }
    } catch (error) {
      if (!isNotImplemented(error)) throw error;
    }
  }
  await invokeConductor(
    {
      type: "player.dm",
      game_id: game.id,
      player_id: player.id,
      chat_id: event.chatId,
      text: event.text,
      media: event.media
    },
    deps
  );
  if (wishUpdated) {
    await invokeConductor({ type: "wish.updated", game_id: game.id, player_id: player.id }, deps);
  }
}

async function processPollVote(event: NormalisedPollVoteEvent, deps: ProcessWebhookDependencies): Promise<void> {
  const db = deps.db;
  const poll = await polls.getByLinqMessageId(event.pollMessageId, db);
  if (!poll) return;
  const player = await findPlayerInGame(poll.game_id, event.senderHandle, db);
  if (!player) return;
  // A finalized poll is history: late taps must not rewrite recorded totals
  // (the locked budget can no longer change, so editing them only corrupts it).
  if (poll.result_option_id) return;

  // Voting truly closes at closes_at: a vote landing after the deadline never
  // counts. The conductor still hears about it so the overdue poll closes now.
  const pollExpired = !poll.result_option_id && new Date(poll.closes_at).getTime() <= Date.now();
  if (pollExpired) {
    await invokeConductor(
      {
        type: "poll.vote",
        game_id: poll.game_id,
        poll_id: poll.id,
        option_id: event.optionId,
        player_id: player.id,
        op: event.op
      },
      deps
    );
    return;
  }

  let exactTally: Array<{ option_id: string; votes: number }> | null = null;
  try {
    exactTally = deps.linq?.getPoll
      ? await deps.linq.getPoll(event.pollMessageId)
      : await createLinqClient().getPoll(event.pollMessageId);
  } catch {
    exactTally = null;
  }
  // Latest channel wins per player: the tap moves the player's tracked physical
  // position and consumes any earlier text vote; then the physical tally is
  // refreshed from the exact reconciliation or the delta fallback. Effective
  // votes are recounted per option inside the vote-model helpers.
  // A player who left still gets their physical position tracked — exact
  // reconciliation must subtract it from the anonymous count — but they stay
  // excluded, so the ballot has zero logical weight and cannot resurrect.
  const departed = player.state === "LEFT";
  let options = departed
    ? applyLinqVoteForExcluded(poll.options_json, event.optionId, player.id, event.op)
    : applyLinqVote(poll.options_json, event.optionId, player.id, event.op);
  if (exactTally) {
    options = withExactRemoteVotes(options, new Map(exactTally.map((option) => [option.option_id, option.votes])));
  } else {
    // Delta fallback: an add only changes the physical tally when the player
    // was not already tracked on this option (re-tapping the same option is
    // not a second ballot); exact reconciliation corrects any residual drift.
    const target = poll.options_json.find((option) => option.option_id === event.optionId);
    const alreadyTracked = target ? linqVotersOf(target).includes(player.id) : false;
    const physicalChange = event.op === "add" && alreadyTracked ? 0 : event.op === "add" ? 1 : -1;
    if (physicalChange !== 0) options = adjustRemoteVotes(options, event.optionId, physicalChange);
  }
  await polls.update(poll.id, { options_json: options }, db);
  // A departed player's tap is bookkeeping only: it must not drive closure.
  if (departed) return;
  await invokeConductor(
    {
      type: "poll.vote",
      game_id: poll.game_id,
      poll_id: poll.id,
      option_id: event.optionId,
      player_id: player.id,
      op: event.op
    },
    deps
  );
}

async function processPayment(event: NormalisedPaymentEvent, deps: ProcessWebhookDependencies): Promise<void> {
  const db = deps.db;
  const payment = await payments.getByLinqPaymentRequestId(event.paymentRequestId, db);
  if (!payment || event.eventType !== "payment.succeeded") return;

  const internal = { type: "payment.succeeded" as const, game_id: payment.game_id, player_id: payment.player_id, payment_id: payment.id };
  await ignoreUnimplemented(() =>
    (deps.treasurer ?? treasurerOnPaymentSucceeded)(internal, {
      client: deps.db,
      notifyConductor: (event) => invokeConductor(event, deps)
    })
  );
  await invokeConductor(internal, deps);
}

export interface ProcessWebhookResult {
  ai: ConductorAiTelemetry[];
}

export async function processWebhookPayload(
  payload: unknown,
  deps: ProcessWebhookDependencies = {}
): Promise<ProcessWebhookResult> {
  const ai: ConductorAiTelemetry[] = [];
  const childDeps: ProcessWebhookDependencies = {
    ...deps,
    onAiTelemetry: (telemetry) => {
      ai.push(telemetry);
      deps.onAiTelemetry?.(telemetry);
    }
  };
  const normalised = normaliseWebhookPayload(payload);
  if (normalised.kind === "message") await processInboundMessage(normalised, childDeps);
  if (normalised.kind === "poll.vote") await processPollVote(normalised, childDeps);
  if (normalised.kind === "payment") await processPayment(normalised, childDeps);
  // Any inbound activity is a chance to close an overdue poll on time instead of
  // waiting for the next cron tick; failure here must never lose the text itself.
  try {
    await closeDuePolls({ db: deps.db, outboundSend: deps.outboundSend });
  } catch (error) {
    console.error(`linq.closeDuePolls failed reason=${error instanceof Error ? error.name : "unknown"}`);
  }
  return { ai };
}
