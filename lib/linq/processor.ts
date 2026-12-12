import { handleEvent as conductorHandleEvent } from "../agents/conductor";
import { createInterviewer, handleDm as interviewerHandleDm } from "../agents/interviewer";
import { onPaymentSucceeded as treasurerOnPaymentSucceeded } from "../agents/treasurer";
import { games, messages, payments, players, polls, type DatabaseClient } from "../db";
import type { Game, InternalEvent, Player } from "../types";
import { copy } from "../agents/conductor/copy";
import type { AiReplyResult, ConductorAiTelemetry } from "../agents/conductor/ai-reply";
import { send, sendSystemText } from "./outbound";
import type { LinqClient } from "./client";
import { isSeededOrMockPlayer, findGameByGroupChatId, findPlayerContextByChat, findPlayerInGame } from "./lookup";
import {
  isStopOrLeaveText,
  normaliseWebhookPayload,
  parseJoinText,
  type NormalisedMessageEvent,
  type NormalisedPollVoteEvent,
  type NormalisedPaymentEvent,
  type NormalisedWebhookEvent
} from "./normalise";
import { redactText } from "./privacy";
import { deliverIntents } from "./deliver-intents";
import { trackShipmasUser } from "./track";
import { fanoutPrefix, getMessagingProvider, type MessagingProvider } from "../messaging";
import { checkRateLimit, handleTrustKeyword, isSuppressed, moderateText, rateLimitedText } from "../trust";

export interface ProcessWebhookDependencies {
  db?: DatabaseClient;
  /**
   * True when the payload is being re-run by the sweeper after a crash rather
   * than processed live. Replays must fail safe: never restore consent and
   * never apply approximate vote deltas (either could have already happened in
   * the crashed first attempt).
   */
  isReplay?: boolean;
  conductor?: typeof conductorHandleEvent;
  interviewer?: typeof interviewerHandleDm;
  treasurer?: typeof treasurerOnPaymentSucceeded;
  outboundSend?: typeof send;
  systemTextSend?: typeof sendSystemText;
  track?: (sender: string) => unknown;
  demoMode?: boolean;
  appUrl?: string | null;
  onAiTelemetry?: (telemetry: ConductorAiTelemetry) => void;
  linq?: Partial<Pick<LinqClient, "getPoll" | "sendMessage">>;
  messagingProvider?: Pick<MessagingProvider, "capabilities"> & Partial<Pick<MessagingProvider, "getPoll">>;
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

  if (refCode && !game.referred_by_game_id) {
    const referrer = await games.getByRefCode(refCode, db);
    if (referrer && referrer.id !== game.id) await games.update(game.id, { referred_by_game_id: referrer.id }, db);
  }

  let player = await players.getByGameAndHandle(game.id, event.senderHandle, db);
  const created = !player;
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
  } else if (!player.dm_chat_id || (player.state === "LEFT" && !deps.isReplay)) {
    // On replay a LEFT player is never moved back to CONSENTED: the STOP may
    // have been processed after this JOIN was received, and opt-outs always win.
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
    await (deps.outboundSend ?? send)(
      {
        gameId: game.id,
        chatId: event.chatId,
        parts: [{ type: "text", value: copy.welcome }],
        idempotencyKey: `game:${game.id}:conductor:join:${player.id}`,
        agent: "conductor"
      },
      { db }
    );

    if (!game.organiser_player_id) await games.update(game.id, { organiser_player_id: player.id }, db);
    await invokeConductor({ type: "player.joined", game_id: game.id, player_id: player.id }, deps);
  }
}

function inboundMessageKey(event: NormalisedMessageEvent): string {
  return event.messageId || event.eventId || "missing-message-id";
}

function systemReplyIdempotencyKey(event: NormalisedMessageEvent, purpose: string): string {
  return `linq:inbound:${inboundMessageKey(event)}:system:${purpose}`;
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

  const input = {
    chatId: event.chatId,
    text: copy.joinUnknown,
    idempotencyKey: systemReplyIdempotencyKey(event, "unknown-join")
  };
  if (deps.systemTextSend) {
    await deps.systemTextSend(input);
    return;
  }
  const linq = deps.linq?.sendMessage ? (deps.linq as Pick<LinqClient, "sendMessage">) : undefined;
  await sendSystemText(input, { linq });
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

  const boardUrl = welcome?.status === "blocked" ? null : liveBoardUrl(game, deps);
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

async function processInboundMessage(event: NormalisedMessageEvent, deps: ProcessWebhookDependencies): Promise<void> {
  const db = deps.db;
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

  // Trust keywords (STOP/START/HELP/DELETE ME) run before any game logic and
  // apply globally, whether or not the sender is in a game.
  const trustSendText = async (input: { chatId: string; text: string }) => {
    const message = {
      chatId: input.chatId,
      text: input.text,
      idempotencyKey: systemReplyIdempotencyKey(event, `trust:${input.text.slice(0, 12)}`)
    };
    if (deps.systemTextSend) return deps.systemTextSend(message);
    const linq = deps.linq?.sendMessage ? (deps.linq as Pick<LinqClient, "sendMessage">) : undefined;
    return sendSystemText(message, { linq });
  };
  const trustPlayer = existingContext?.player ?? groupPlayer ?? null;
  const consumed = await handleTrustKeyword(event, {
    db,
    sendText: trustSendText,
    markLeft: trustPlayer ? async () => {
      await players.update(trustPlayer.id, { state: "LEFT" }, db);
    } : undefined
  });
  if (consumed) return;

  // Suppressed (opted-out) numbers get total silence until they text START:
  // no join processing, no reactivation, no replies of any kind.
  if (await isSuppressed(event.senderHandle, db)) return;

  const rate = await checkRateLimit(event.senderHandle, db);
  if (!rate.allowed) {
    await trustSendText({ chatId: event.chatId, text: rateLimitedText });
    return;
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
    if (isStopOrLeaveText(event.text)) {
      await handleStop(event, { game, player }, deps);
      return;
    }
    await logInbound(game, player, event, db);
    const moderation = moderateText(event.text);
    if (!moderation.ok) {
      console.warn("[trust] group message blocked by moderation", { gameId: game.id, reason: moderation.reason });
      if (player.dm_chat_id) {
        await trustSendText({
          chatId: player.dm_chat_id,
          text: "Sorry, that message can't be relayed to the group."
        });
      }
      return;
    }
    const messagingProvider = deps.messagingProvider ?? getMessagingProvider();
    if (messagingProvider.capabilities.fanoutGroups && !messagingProvider.capabilities.nativeGroups && event.text.trim()) {
      await (deps.outboundSend ?? send)(
        {
          gameId: game.id,
          chatId: event.chatId,
          parts: [{ type: "text", value: `${fanoutPrefix(game.code, player.display_name)}${event.text}` }],
          idempotencyKey: `game:${game.id}:fanout-relay:${inboundMessageKey(event)}`,
          agent: "system",
          senderPlayerId: player.id
        },
        { db }
      );
    }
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
    if (!isStopOrLeaveText(event.text)) await handleZeroSignupJoin(event, deps);
    return;
  }
  if (isStopOrLeaveText(event.text)) {
    await handleStop(event, existingContext, deps);
    return;
  }

  const { game, player } = existingContext;
  if (!player.dm_chat_id) await players.update(player.id, { dm_chat_id: event.chatId }, db);
  await logInbound(game, player, event, db);

  let wishUpdated = false;
  try {
    wishUpdated = Boolean(await runInterviewerDm(game.id, player.id, event.text, event.media, deps));
  } catch (error) {
    if (!isNotImplemented(error)) throw error;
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

  let exactTally: Array<{ option_id: string; votes: number }> | null = null;
  try {
    const messagingProvider = deps.messagingProvider ?? getMessagingProvider();
    exactTally = deps.linq?.getPoll
      ? await deps.linq.getPoll(event.pollMessageId)
      : messagingProvider.getPoll
        ? await messagingProvider.getPoll(event.pollMessageId)
        : null;
  } catch {
    exactTally = null;
  }
  const tallyByOption = new Map((exactTally ?? []).map((option) => [option.option_id, option.votes]));
  const options = poll.options_json.map((option) => {
    const exactVotes = tallyByOption.get(option.option_id);
    if (exactVotes !== undefined) return { ...option, votes: exactVotes };
    if (exactTally) return option;
    // Without Linq's exact tally the stored count is only a running delta, so
    // applying it twice corrupts it. On replay the delta is skipped: a missed
    // vote only delays the close to the deadline, while a doubled vote can
    // close the poll before everyone has voted.
    if (deps.isReplay) return option;
    if (option.option_id !== event.optionId) return option;
    const delta = event.op === "add" ? 1 : -1;
    return { ...option, votes: Math.max(0, option.votes + delta) };
  });
  await polls.update(poll.id, { options_json: options }, db);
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

export async function processNormalizedInboundEvent(
  normalised: NormalisedWebhookEvent,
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
  if (normalised.kind === "message") await processInboundMessage(normalised, childDeps);
  if (normalised.kind === "poll.vote") await processPollVote(normalised, childDeps);
  if (normalised.kind === "payment") await processPayment(normalised, childDeps);
  return { ai };
}

export async function processWebhookPayload(
  payload: unknown,
  deps: ProcessWebhookDependencies = {}
): Promise<ProcessWebhookResult> {
  return processNormalizedInboundEvent(normaliseWebhookPayload(payload), deps);
}
