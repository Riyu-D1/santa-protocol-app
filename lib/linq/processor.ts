import { handleEvent as conductorHandleEvent } from "../agents/conductor";
import { createInterviewer, handleDm as interviewerHandleDm } from "../agents/interviewer";
import { onPaymentSucceeded as treasurerOnPaymentSucceeded } from "../agents/treasurer";
import { games, messages, payments, players, polls, type DatabaseClient } from "../db";
import type { Game, InternalEvent, Player } from "../types";
import { copy } from "../agents/conductor/copy";
import type { AiReplyResult, ConductorAiTelemetry } from "../agents/conductor/ai-reply";
import { send } from "./outbound";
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
  track?: (sender: string) => unknown;
  demoMode?: boolean;
  onAiTelemetry?: (telemetry: ConductorAiTelemetry) => void;
  linq?: Pick<LinqClient, "getPoll">;
  reply?: (input: {
    system: string;
    messages: Array<{ role: "user" | "assistant" | "system"; content: string }>;
    maxTokens?: number;
  }) => Promise<AiReplyResult>;
}

async function invokeConductor(event: InternalEvent, deps: ProcessWebhookDependencies): Promise<void> {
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
  code: string,
  refCode: string | undefined,
  deps: ProcessWebhookDependencies
): Promise<void> {
  const db = deps.db;
  const game = await games.getByCode(code, db);
  if (!game) return;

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
  const joinGame = join ? await games.getByCode(join.code, db) : null;
  const groupGame = event.isGroup ? await findGameByGroupChatId(event.chatId, db) : null;
  const groupPlayer = groupGame ? await findPlayerInGame(groupGame.id, event.senderHandle, db) : null;
  const existingContext = event.isGroup ? null : await findPlayerContextByChat(event.chatId, event.senderHandle, db);
  const demoMode = deps.demoMode ?? process.env.DEMO_MODE === "true";
  const trackingGame = joinGame ?? existingContext?.game ?? groupGame ?? null;
  const trackingPlayer = existingContext?.player ?? groupPlayer ?? null;

  if (!demoMode && !isSeededOrMockPlayer(trackingGame, trackingPlayer)) {
    fireAndForgetTrack(event.senderHandle, deps);
  }

  if (join) {
    await handleJoin(event, join.code, join.refCode, deps);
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

  if (!existingContext) return;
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
    exactTally = await (deps.linq ?? createLinqClient()).getPoll(event.pollMessageId);
  } catch {
    exactTally = null;
  }
  const tallyByOption = new Map((exactTally ?? []).map((option) => [option.option_id, option.votes]));
  const options = poll.options_json.map((option) => {
    const exactVotes = tallyByOption.get(option.option_id);
    if (exactVotes !== undefined) return { ...option, votes: exactVotes };
    if (exactTally) return option;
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
  return { ai };
}
