import { randomUUID } from "node:crypto";
import { draw as drawAssignments, NoValidDrawError } from "../agents/matchmaker";
import { randomGameCode } from "../game/codes";
import { appendWishItem, normaliseWishText } from "../agents/interviewer/wishes";
import { contactEmail as configuredContactEmail, deleteMeMustLeaveFirstText, deletedText, restartText, stoppedText } from "../trust/copy";
import { handleHash } from "../trust/handles";
import { classifyTrustKeyword } from "../trust/keywords";
import { redactText } from "../security/redaction";
import { extractGameCodes, normaliseCommandText, parseCommand } from "./commands";
import { copy, formatMoney, helpCopy } from "./copy";
import { InMemoryConversationStore } from "./memory-store";
import type {
  AiIntentPort,
  ClockPort,
  ConversationStore,
  GiftScoutPort,
  GuardianPort,
  IdPort,
  MediaUnderstandingPort,
  MessagingPort,
  SchedulerPort,
  ViewerLinkPort,
  WishlistStructuringPort,
  WorkshopEventPort
} from "./ports";
import type {
  BroadcastRequest,
  DirectMessageRequest,
  EngineAction,
  EngineAssignment,
  EngineGame,
  EngineInboundMessage,
  EnginePlayer,
  EngineResult,
  ParsedCommand,
  ScheduledTaskRequest
} from "./types";
import { formatExchangeDate, inferCurrencyFromHandle, normaliseHandle, parseExchangeDate } from "./values";

const HOST_GAME_LIMIT = 3;
const DEFAULT_PLAYER_CAP = 30;
const REMIND_INTERVAL_MS = 12 * 60 * 60 * 1000;
const HELP_WINDOW_MS = 60 * 60 * 1000;
const CANCEL_WINDOW_MS = 10 * 60 * 1000;
const AI_CLASSIFY_TIMEOUT_MS = 3_000;

export interface ConversationEngineOptions {
  store?: ConversationStore;
  messaging: MessagingPort;
  guardian?: GuardianPort;
  scheduler?: SchedulerPort;
  viewerLinks?: ViewerLinkPort;
  ai?: AiIntentPort;
  giftScout?: GiftScoutPort;
  mediaUnderstanding?: MediaUnderstandingPort;
  wishlistStructuring?: WishlistStructuringPort;
  workshopEvents?: WorkshopEventPort;
  clock?: ClockPort;
  ids?: IdPort;
  senderNumber?: string;
  contactEmail?: string;
  appUrl?: string | null;
}

class CryptoIds implements IdPort {
  id(): string {
    return randomUUID();
  }

  gameCode(): string {
    return randomGameCode();
  }
}

class SystemClock implements ClockPort {
  now(): Date {
    return new Date();
  }
}

class AllowingGuardian implements GuardianPort {
  async screenDirect(message: DirectMessageRequest) {
    return { verdict: "allow" as const, text: message.text };
  }

  async screenBroadcast(message: BroadcastRequest) {
    return { verdict: "allow" as const, text: message.text };
  }
}

function iso(date: Date): string {
  return date.toISOString();
}

function active(player: EnginePlayer): boolean {
  return player.state === "ACTIVE";
}

function pairKey(first: string, second: string): string {
  return [first, second].sort().join(":");
}

function autoFinishRunAt(game: EngineGame, drawNow: Date): string {
  const basis = game.exchangeDate ? Date.parse(game.exchangeDate) + 7 * 24 * 60 * 60 * 1000 : drawNow.getTime() + 60 * 24 * 60 * 60 * 1000;
  return iso(new Date(basis));
}

function redactUnmatched(text: string): string {
  // Unmatched input may be a wish, name or other personal free text. Store only
  // its shape/length for command-table analysis, never content fragments.
  return redactText(text).slice(0, 120);
}

function keyPart(text: string): string {
  return handleHash(text).slice(0, 24);
}

function inboundKey(input: EngineInboundMessage): string {
  // Provider message id makes redelivery/retry idempotent. The received-at
  // timestamp and text are fallbacks for providers/tests without message ids;
  // they are hashed, never logged or exposed.
  return keyPart(`${input.providerMessageId ?? "no-message-id"}:${input.receivedAt ?? "no-received-at"}:${input.text}`);
}

function shortHash(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function nameDistance(first: string, second: string): number {
  const a = first.trim().toLowerCase();
  const b = second.trim().toLowerCase();
  if (a === b) return 0;
  if (a.startsWith(b) || b.startsWith(a)) return 1;
  const rows = Array.from({ length: a.length + 1 }, (_, row) => [row, ...Array<number>(b.length).fill(0)]);
  for (let column = 0; column <= b.length; column += 1) rows[0][column] = column;
  for (let row = 1; row <= a.length; row += 1) {
    for (let column = 1; column <= b.length; column += 1) {
      rows[row][column] = Math.min(
        rows[row - 1][column] + 1,
        rows[row][column - 1] + 1,
        rows[row - 1][column - 1] + (a[row - 1] === b[column - 1] ? 0 : 1)
      );
    }
  }
  return rows[a.length][b.length];
}

function matchPlayerByName(players: readonly EnginePlayer[], name: string | undefined): EnginePlayer | null | "ambiguous" {
  if (!name) return null;
  const activePlayers = players.filter(active);
  const exact = activePlayers.filter((player) => player.name?.trim().toLowerCase() === name.trim().toLowerCase());
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return "ambiguous";
  const scored = activePlayers
    .filter((player) => player.name)
    .map((player) => ({ player, distance: nameDistance(player.name ?? "", name) }))
    .filter((entry) => entry.distance <= (name.length <= 4 ? 1 : 2))
    .sort((first, second) => first.distance - second.distance);
  if (scored.length === 0) return null;
  if (scored.length > 1 && scored[0].distance === scored[1].distance) return "ambiguous";
  return scored[0].player;
}

function isGameCommand(intent: ParsedCommand["intent"]): boolean {
  return !["stop", "start", "join", "unknown"].includes(intent);
}

export class ConversationEngine {
  private readonly store: ConversationStore;
  private readonly messaging: MessagingPort;
  private readonly guardian: GuardianPort;
  private readonly scheduler?: SchedulerPort;
  private readonly viewerLinks?: ViewerLinkPort;
  private readonly ai?: AiIntentPort;
  private readonly giftScout?: GiftScoutPort;
  private readonly mediaUnderstanding?: MediaUnderstandingPort;
  private readonly wishlistStructuring?: WishlistStructuringPort;
  private readonly workshopEvents?: WorkshopEventPort;
  private readonly clock: ClockPort;
  private readonly ids: IdPort;
  private readonly senderNumber: string;
  private readonly contactEmail: string;
  private readonly appUrl: string | null;
  private inboundQueue: Promise<void> = Promise.resolve();

  constructor(options: ConversationEngineOptions) {
    this.store = options.store ?? new InMemoryConversationStore();
    this.messaging = options.messaging;
    this.guardian = options.guardian ?? new AllowingGuardian();
    this.scheduler = options.scheduler;
    this.viewerLinks = options.viewerLinks;
    this.ai = options.ai;
    this.giftScout = options.giftScout;
    this.mediaUnderstanding = options.mediaUnderstanding;
    this.wishlistStructuring = options.wishlistStructuring;
    this.workshopEvents = options.workshopEvents;
    this.clock = options.clock ?? new SystemClock();
    this.ids = options.ids ?? new CryptoIds();
    this.senderNumber = options.senderNumber ?? "this number";
    this.contactEmail = options.contactEmail ?? configuredContactEmail();
    this.appUrl = options.appUrl === undefined ? process.env.NEXT_PUBLIC_APP_URL ?? null : options.appUrl;
  }

  private now(): Date {
    return this.clock.now();
  }

  private async schedule(task: ScheduledTaskRequest, actions: EngineAction[]): Promise<void> {
    if (!this.scheduler) return;
    await this.scheduler.schedule(task);
    actions.push({ type: "schedule", gameId: task.gameId, detail: task.dedupeKey });
  }

  private async recordWorkshop(input: Parameters<NonNullable<ConversationEngineOptions["workshopEvents"]>["record"]>[0]): Promise<void> {
    if (!this.workshopEvents) return;
    await this.workshopEvents.record(input).catch(() => undefined);
  }

  private async contextFor(gameId: string | null) {
    if (!gameId) return { game: null, players: [], assignments: [], wishlists: {} };
    const [game, players, assignments] = await Promise.all([
      this.store.getGame(gameId),
      this.store.listPlayers(gameId),
      this.store.listAssignments(gameId)
    ]);
    const wishlistEntries = await Promise.all(players.map(async (player) => [player.id, await this.store.listWishlist(player.id)] as const));
    return {
      game,
      players,
      assignments,
      wishlists: Object.fromEntries(wishlistEntries) as Record<string, readonly string[]>
    };
  }

  private async direct(
    request: DirectMessageRequest,
    actions: EngineAction[]
  ): Promise<void> {
    if (!request.system && await this.store.isOptedOut(request.toHandle)) {
      actions.push({ type: "blocked", gameId: request.gameId ?? undefined, toHandle: request.toHandle, detail: "recipient-opted-out" });
      return;
    }
    const recipientPlayer = request.playerId ? await this.store.getPlayer(request.playerId) : null;
    const addressed = recipientPlayer?.dmChatId && !request.toChatRef ? { ...request, toChatRef: recipientPlayer.dmChatId } : request;
    const context = await this.contextFor(request.gameId);
    const decision = await this.guardian.screenDirect(addressed, context).catch(() => ({ verdict: "block" as const, text: addressed.text, reason: "guardian-error" }));
    if (decision.verdict === "block") {
      actions.push({ type: "blocked", gameId: request.gameId ?? undefined, toHandle: request.toHandle, detail: decision.reason });
      return;
    }
    const safe = { ...addressed, text: decision.verdict === "rewrite" ? decision.text : addressed.text };
    await this.messaging.sendDirect(safe);
    actions.push({ type: "direct", gameId: safe.gameId ?? undefined, toHandle: safe.toHandle, text: safe.text });
  }

  private async broadcast(request: BroadcastRequest, actions: EngineAction[]): Promise<void> {
    const context = await this.contextFor(request.gameId);
    if (!context.game) return;
    const activeRecipients = context.players.filter((player) => player.state === "ACTIVE");
    const optOutFlags = await Promise.all(activeRecipients.map((player) => this.store.isOptedOut(player.handle)));
    const recipients = activeRecipients
      .filter((_player, index) => !optOutFlags[index])
      .map((player) => ({ playerId: player.id, handle: player.handle, name: player.name }));
    if (recipients.length === 0) {
      actions.push({ type: "blocked", gameId: request.gameId, detail: "all-recipients-opted-out" });
      return;
    }
    const addressedRequest = { ...request, recipients, gameCode: request.gameCode ?? context.game.code, groupRef: request.groupRef ?? context.game.groupRef };
    const decision = await this.guardian.screenBroadcast(addressedRequest, {
      game: context.game,
      players: context.players,
      assignments: context.assignments,
      wishlists: context.wishlists
    }).catch(() => ({ verdict: "block" as const, text: request.text, reason: "guardian-error" }));
    if (decision.verdict === "block") {
      actions.push({ type: "blocked", gameId: request.gameId, detail: decision.reason });
      return;
    }
    const safe = { ...addressedRequest, text: decision.verdict === "rewrite" ? decision.text : addressedRequest.text };
    const result = await this.messaging.broadcast(safe);
    if (result?.groupRef && result.groupRef !== context.game.groupRef) {
      await this.store.updateGame(request.gameId, { groupRef: result.groupRef });
    }
    actions.push({ type: "broadcast", gameId: safe.gameId, text: safe.text });
  }

  private async parse(text: string): Promise<ParsedCommand> {
    const deterministic = parseCommand(text);
    if (deterministic.intent !== "unknown" || !this.ai) return deterministic;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const classified = await Promise.race([
        this.ai.classify(text),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), AI_CLASSIFY_TIMEOUT_MS);
        })
      ]);
      return classified ?? deterministic;
    } catch {
      return deterministic;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async memberships(handle: string, includeFinished = false): Promise<Array<{ game: EngineGame; player: EnginePlayer }>> {
    return (await this.store.listMemberships(handle)).filter(
      (entry) => entry.player.state === "ACTIVE" && (entry.game.state === "OPEN" || entry.game.state === "DRAWN" || (includeFinished && entry.game.state === "FINISHED"))
    );
  }

  private async selectMembership(
    handle: string,
    command: ParsedCommand,
    memberships: Array<{ game: EngineGame; player: EnginePlayer }>
  ): Promise<{ game: EngineGame; player: EnginePlayer } | "which-game" | null> {
    if (memberships.length === 0) return null;
    for (const explicit of extractGameCodes(command.args.raw ?? command.matchedText)) {
      const explicitEntry = memberships.find((entry) => entry.game.code === explicit);
      if (explicitEntry) return explicitEntry;
    }

    const pendingGameId = await this.store.getPendingRoute(handle);
    if (pendingGameId) {
      const pending = memberships.find((entry) => entry.game.id === pendingGameId);
      if (pending) {
        await this.store.clearPendingRoute(handle);
        return pending;
      }
      await this.store.clearPendingRoute(handle);
    }

    if (memberships.length === 1) return memberships[0];
    const sorted = [...memberships].sort((first, second) => second.player.lastInteractionAt.localeCompare(first.player.lastInteractionAt));
    if (sorted[0].player.lastInteractionAt !== sorted[1].player.lastInteractionAt) return sorted[0];
    return isGameCommand(command.intent) ? "which-game" : sorted[0];
  }

  private async touch(entry: { game: EngineGame; player: EnginePlayer }, at: Date, chatRef?: string): Promise<EnginePlayer> {
    return (await this.store.updatePlayer(entry.player.id, {
      lastInteractionAt: iso(at),
      ...(chatRef && entry.player.dmChatId !== chatRef ? { dmChatId: chatRef } : {})
    })) ?? entry.player;
  }

  private async replyUnknownWithoutGame(handle: string, actions: EngineAction[], now: Date, chatRef?: string): Promise<void> {
    const since = new Date(now.getTime() - HELP_WINDOW_MS);
    if ((await this.store.helpReplyCountSince(handle, iso(since))) > 0) return;
    await this.direct({
      gameId: null,
      playerId: null,
      toHandle: handle,
      toChatRef: chatRef,
      text: copy.unknownNoGame,
      idempotencyKey: `engine:${keyPart(handle)}:unknown-help:${iso(now).slice(0, 13)}`
    }, actions);
    await this.store.recordHelpReply(handle, iso(now));
  }

  private async handleJoin(handle: string, command: ParsedCommand, actions: EngineAction[], now: Date, chatRef: string | undefined, keySuffix: string): Promise<EngineResult> {
    const code = command.args.code;
    if (!code) {
      const hosted = (await this.store.listHostedGames(handle)).filter((game) => game.state === "OPEN" || game.state === "DRAWN");
      if (hosted.length >= HOST_GAME_LIMIT) {
        await this.direct({ gameId: null, playerId: null, toHandle: handle, toChatRef: chatRef, text: copy.tooManyGames, idempotencyKey: `engine:${keyPart(handle)}:host-limit:${keySuffix}` }, actions);
        return { handled: true, intent: "join", actions };
      }
      if (hosted.length > 0) {
        const existingGame = hosted[0];
        let hostPlayer = await this.store.findPlayer(existingGame.id, handle);
        // Inbound processing is at-least-once. If a worker died after creating
        // the game but before creating the host row or enqueueing the welcome,
        // a redelivery must repair the half-created game rather than strand it.
        if (!hostPlayer) {
          hostPlayer = await this.store.createPlayer({
            id: this.ids.id("player"),
            gameId: existingGame.id,
            handle,
            dmChatId: chatRef ?? null,
            name: null,
            state: "ACTIVE",
            isHost: true,
            nameSetAt: null,
            joinedAt: iso(now),
            leftAt: null,
            remindedNoNameAt: null
          });
        }
        if (!hostPlayer.name) {
          await this.direct({
            gameId: existingGame.id,
            playerId: hostPlayer.id,
            toHandle: handle,
            toChatRef: chatRef,
            text: copy.hostUnnamed(existingGame.code),
            idempotencyKey: `engine:${existingGame.id}:host-welcome:${keySuffix}`
          }, actions);
          await this.schedule({
            gameId: existingGame.id,
            kind: "open-game-host-nudge",
            runAt: iso(new Date(now.getTime() + 48 * 60 * 60 * 1000)),
            dedupeKey: `open-nudge:${existingGame.id}`
          }, actions);
          return { handled: true, intent: "join", gameId: existingGame.id, actions };
        }
        await this.direct({
          gameId: existingGame.id,
          playerId: hostPlayer.id,
          toHandle: handle,
          toChatRef: chatRef,
          text: copy.alreadyHosting(existingGame.code),
          idempotencyKey: `engine:${existingGame.id}:already-host:${keyPart(handle)}:${keySuffix}`
        }, actions);
        return { handled: true, intent: "join", gameId: existingGame.id, actions };
      }

      const createdAt = iso(now);
      const gameId = this.ids.id("game");
      let code = "";
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = this.ids.gameCode();
        if (!(await this.store.findGameByCode(candidate))) {
          code = candidate;
          break;
        }
      }
      if (!code) throw new Error("Could not allocate a unique game code");
      const game = await this.store.createGame({
        id: gameId,
        code,
        name: "Secret Santa",
        hostHandle: handle,
        state: "OPEN",
        budgetMinor: null,
        currency: inferCurrencyFromHandle(handle),
        exchangeDate: null,
        playerCap: DEFAULT_PLAYER_CAP,
        viewerTokenHash: null,
        showPairs: false,
        groupRef: null,
        drawAnnouncedAt: null,
        drawnAt: null,
        finishedAt: null,
        cancelledAt: null
      });
      const player = await this.store.createPlayer({
        id: this.ids.id("player"),
        gameId: game.id,
        handle,
        dmChatId: chatRef ?? null,
        name: null,
        state: "ACTIVE",
        isHost: true,
        nameSetAt: null,
        joinedAt: createdAt,
        leftAt: null,
        remindedNoNameAt: null
      });
      await this.recordWorkshop({ gameId: game.id, agent: "conductor", kind: "join", count: 1 });
      await this.direct({
        gameId: game.id,
        playerId: player.id,
        toHandle: handle,
        text: copy.hostWelcome,
        idempotencyKey: `engine:${game.id}:host-welcome:${keySuffix}`
      }, actions);
      await this.schedule({
        gameId: game.id,
        kind: "open-game-host-nudge",
        runAt: iso(new Date(now.getTime() + 48 * 60 * 60 * 1000)),
        dedupeKey: `open-nudge:${game.id}`
      }, actions);
      return { handled: true, intent: "join", gameId: game.id, actions };
    }

    const game = await this.store.findGameByCode(code);
    if (!game || game.state === "FINISHED" || game.state === "CANCELLED") {
      const text = game?.state === "FINISHED" ? copy.joinFinished : copy.gameNotFound;
      const kind = game?.state === "FINISHED" ? "finished-game" : "missing-game";
      await this.direct({ gameId: null, playerId: null, toHandle: handle, toChatRef: chatRef, text, idempotencyKey: `engine:${keyPart(handle)}:${kind}:${code}:${keySuffix}` }, actions);
      return { handled: true, intent: "join", gameId: game?.id, actions };
    }

    const existing = await this.store.findPlayer(game.id, handle);
    if (existing?.state === "ACTIVE") {
      // A redelivered JOIN can arrive after the player row was created but
      // before the welcome was flushed. Repeating the welcome is harmless
      // because the outbound idempotency key is stable for that redelivery.
      const text = existing.name ? copy.alreadyInGame : copy.guestWelcome;
      await this.direct({ gameId: game.id, playerId: existing.id, toHandle: handle, toChatRef: chatRef, text, idempotencyKey: `engine:${game.id}:already-in:${existing.id}:${keySuffix}` }, actions);
      return { handled: true, intent: "join", gameId: game.id, actions };
    }
    if (game.state !== "OPEN") {
      await this.direct({ gameId: game.id, playerId: existing?.id ?? null, toHandle: handle, toChatRef: chatRef, text: copy.joinClosed, idempotencyKey: `engine:${game.id}:closed-join:${keyPart(handle)}:${keySuffix}` }, actions);
      return { handled: true, intent: "join", gameId: game.id, actions };
    }
    const players = await this.store.listPlayers(game.id);
    if (!existing && players.filter(active).length >= game.playerCap) {
      await this.direct({ gameId: game.id, playerId: null, toHandle: handle, toChatRef: chatRef, text: copy.gameFull, idempotencyKey: `engine:${game.id}:full:${keyPart(handle)}:${keySuffix}` }, actions);
      return { handled: true, intent: "join", gameId: game.id, actions };
    }

    const player = existing
      ? (await this.store.updatePlayer(existing.id, { state: "ACTIVE", leftAt: null, lastInteractionAt: iso(now), ...(chatRef ? { dmChatId: chatRef } : {}) })) ?? existing
      : await this.store.createPlayer({
          id: this.ids.id("player"),
          gameId: game.id,
          handle,
          dmChatId: chatRef ?? null,
          name: null,
          state: "ACTIVE",
          isHost: false,
          nameSetAt: null,
          joinedAt: iso(now),
          leftAt: null,
          remindedNoNameAt: null
        });
    await this.recordWorkshop({ gameId: game.id, agent: "conductor", kind: "join", count: players.filter(active).length + 1 });
    await this.direct({
      gameId: game.id,
      playerId: player.id,
      toHandle: handle,
      toChatRef: chatRef,
      text: existing ? copy.rejoined(player.name) : copy.guestWelcome,
      idempotencyKey: `engine:${game.id}:guest-welcome:${player.id}:${keySuffix}`
    }, actions);
    if (!player.name) {
      await this.schedule({
        gameId: game.id,
        playerId: player.id,
        kind: "unnamed-player-nudge",
        runAt: iso(new Date(now.getTime() + 24 * 60 * 60 * 1000)),
        dedupeKey: `unnamed-nudge:${player.id}`
      }, actions);
    }
    return { handled: true, intent: "join", gameId: game.id, actions };
  }

  private async wishlistFor(playerId: string): Promise<string[]> {
    return this.store.listWishlist(playerId);
  }

  private async addWish(playerId: string, item: string): Promise<string | null> {
    // Deterministic capture is the contract and the fallback. When configured,
    // AI may only tighten messy free text into one concise item; it can never
    // turn an empty or deterministic wish into nothing.
    const deterministic = normaliseWishText(item);
    if (!deterministic) return null;
    let normalised = deterministic;
    const messy = deterministic.length > 80 || /[;,]|\band\b/i.test(item);
    if (messy && this.wishlistStructuring) {
      const structured = await this.wishlistStructuring.structure(deterministic).catch(() => null);
      const cleaned = structured ? normaliseWishText(structured, 160) : "";
      if (cleaned) normalised = cleaned;
    }
    const existing = await this.wishlistFor(playerId);
    const next = appendWishItem(existing, normalised);
    if (next.length !== existing.length) {
      await this.store.appendWishlist(playerId, normalised);
    }
    return normalised;
  }

  private async wishlistCoverageCount(gameId: string): Promise<number> {
    const players = await this.store.listPlayers(gameId);
    let count = 0;
    for (const player of players.filter(active)) {
      if ((await this.wishlistFor(player.id)).length > 0) count += 1;
    }
    return count;
  }

  private async forwardReceiverUpdateIfDrawn(
    game: EngineGame,
    player: EnginePlayer,
    text: string,
    key: string,
    actions: EngineAction[]
  ): Promise<void> {
    if (game.state !== "DRAWN") return;
    const assignments = await this.store.listAssignments(game.id);
    const assignment = assignments.find((entry) => entry.receiverId === player.id);
    if (!assignment) return;
    const giver = await this.store.getPlayer(assignment.giverId);
    if (!giver || giver.state !== "ACTIVE") return;
    await this.direct({
      gameId: game.id,
      playerId: giver.id,
      toHandle: giver.handle,
      text,
      idempotencyKey: `engine:${game.id}:forward-wish:${player.id}:${key}`,
      replyingToRecipient: false
    }, actions);
  }

  private async forwardWishIfDrawn(game: EngineGame, player: EnginePlayer, wish: string, actions: EngineAction[]): Promise<void> {
    const receiverName = player.name ?? "Your receiver";
    await this.forwardReceiverUpdateIfDrawn(game, player, copy.forwardedWish(receiverName, wish), keyPart(wish), actions);
  }

  private async forwardWishClearIfDrawn(game: EngineGame, player: EnginePlayer, actions: EngineAction[]): Promise<void> {
    const receiverName = player.name ?? "Your receiver";
    await this.forwardReceiverUpdateIfDrawn(game, player, copy.forwardedWishClear(receiverName), `clear:${shortHash(player.lastInteractionAt)}`, actions);
  }

  private async setWishPrompt(gameId: string, playerId: string, open: boolean): Promise<void> {
    await this.store.setGameFlag(gameId, `wish-prompt:${playerId}`, open ? "open" : "closed");
  }

  private async wishPromptOpen(gameId: string, playerId: string): Promise<boolean> {
    return (await this.store.getGameFlag(gameId, `wish-prompt:${playerId}`)) === "open";
  }

  private async announceDraw(
    game: EngineGame,
    assignments: EngineAssignment[],
    players: EnginePlayer[],
    actions: EngineAction[],
    now: Date
  ): Promise<void> {
    const activePlayers = players.filter(active);
    const byId = new Map(activePlayers.map((player) => [player.id, player]));
    const directActionsBefore = actions.filter((action) => action.type === "direct").length;
    for (const assignment of assignments) {
      const giver = byId.get(assignment.giverId);
      const receiver = byId.get(assignment.receiverId);
      if (!giver || !receiver) continue;
      const wishes = await this.wishlistFor(receiver.id);
      const budget = game.budgetMinor === null ? null : formatMoney(game.budgetMinor, game.currency);
      const date = game.exchangeDate ? formatExchangeDate(game.exchangeDate) : null;
      await this.direct({
        gameId: game.id,
        playerId: giver.id,
        toHandle: giver.handle,
        text: copy.assignment(receiver.name ?? "your receiver", budget, wishes.length ? wishes.join("; ") : null, date),
        idempotencyKey: `engine:${game.id}:assignment:${giver.id}`,
        replyingToRecipient: false
      }, actions);
    }
    const directActionsAfter = actions.filter((action) => action.type === "direct").length;
    if (directActionsAfter > directActionsBefore) await this.store.updateGame(game.id, { drawAnnouncedAt: iso(now) });
    await this.broadcast({ gameId: game.id, text: copy.drawnBroadcast, idempotencyKey: `engine:${game.id}:drawn-broadcast`, allowGroupCreate: true }, actions);
    await this.schedule({
      gameId: game.id,
      kind: "auto-finish",
      runAt: autoFinishRunAt(game, now),
      dedupeKey: `auto-finish:${game.id}:${game.exchangeDate ?? "draw-plus-60"}`
    }, actions);
  }

  private async executeDraw(game: EngineGame, players: EnginePlayer[], actions: EngineAction[], now: Date): Promise<void> {
    const currentlyActive = players.filter(active);
    const optOutFlags = await Promise.all(currentlyActive.map((player) => this.store.isOptedOut(player.handle)));
    const suspended = currentlyActive.filter((_player, index) => optOutFlags[index]);
    const activePlayers = currentlyActive.filter((_player, index) => !optOutFlags[index]);
    if (activePlayers.length < 3 || activePlayers.some((player) => !player.name)) {
      const text = activePlayers.length < 3 ? copy.drawNotEnough : copy.drawUnnamed;
      const host = activePlayers.find((player) => player.isHost) ?? activePlayers[0];
      if (host) {
        await this.direct({ gameId: game.id, playerId: host.id, toHandle: host.handle, text, idempotencyKey: `engine:${game.id}:draw-refused` }, actions);
      }
      return;
    }

    const activeIds = new Set(activePlayers.map((player) => player.id));
    const exclusions = (await this.store.listExclusions(game.id)).filter((entry) => activeIds.has(entry.playerAId) && activeIds.has(entry.playerBId));
    let result;
    try {
      result = drawAssignments(
        activePlayers.map((player) => player.id),
        exclusions.map((entry) => ({ player_a: entry.playerAId, player_b: entry.playerBId })),
        `${game.id}:${game.version}`
      );
    } catch (error) {
      if (error instanceof NoValidDrawError) {
        const host = activePlayers.find((player) => player.isHost);
        if (host) {
          await this.direct({ gameId: game.id, playerId: host.id, toHandle: host.handle, text: copy.drawImpossible, idempotencyKey: `engine:${game.id}:draw-impossible` }, actions);
        }
        return;
      }
      throw error;
    }

    const assignments: EngineAssignment[] = result.pairs.map((pair) => ({
      gameId: game.id,
      giverId: pair.giver,
      receiverId: pair.receiver,
      seed: result.seed
    }));
    // STOP is not itself LEAVE: START before the draw preserves membership.
    // Once a valid draw is ready, still-opted-out people cannot receive their
    // assignments. The store removes them in the same database transaction as
    // the draw whenever the atomic RPC is available. Failed/refused draws do
    // not remove them.
    const drawn = await this.store.performDraw(game.id, assignments, iso(now), suspended.map((player) => player.id));
    if (!drawn) {
      const current = await this.store.getGame(game.id);
      const persistedAssignments = await this.store.listAssignments(game.id);
      if (current?.state === "DRAWN" && !current.drawAnnouncedAt && persistedAssignments.length > 0) {
        await this.announceDraw(current, persistedAssignments, activePlayers, actions, now);
        return;
      }
      const host = activePlayers.find((player) => player.isHost);
      if (host) {
        await this.direct({ gameId: game.id, playerId: host.id, toHandle: host.handle, text: copy.drawAlready, idempotencyKey: `engine:${game.id}:draw-race:${host.id}` }, actions);
      }
      return;
    }

    await this.announceDraw(drawn, assignments, activePlayers, actions, now);
    await this.recordWorkshop({ gameId: game.id, agent: "matchmaker", kind: "draw", count: assignments.length });
  }

  private async remindPlayers(game: EngineGame, players: EnginePlayer[], actions: EngineAction[], now: Date): Promise<void> {
    const lastReminder = await this.store.getGameFlag(game.id, "last-remind-at");
    if (lastReminder && now.getTime() - Date.parse(lastReminder) < REMIND_INTERVAL_MS) {
      const host = players.find((player) => player.isHost && active(player));
      if (host) await this.direct({ gameId: game.id, playerId: host.id, toHandle: host.handle, text: copy.remindTooSoon, idempotencyKey: `engine:${game.id}:remind-too-soon` }, actions);
      return;
    }
    for (const player of players.filter(active)) {
      const wishes = await this.wishlistFor(player.id);
      if (!player.name || wishes.length === 0) {
        await this.direct({
          gameId: game.id,
          playerId: player.id,
          toHandle: player.handle,
          text: player.name ? copy.wishesEmpty : copy.nameNudge,
          idempotencyKey: `engine:${game.id}:remind:${player.id}:${iso(now)}`,
          replyingToRecipient: false
        }, actions);
      }
    }
    await this.store.setGameFlag(game.id, "last-remind-at", iso(now));
    const host = players.find((player) => player.isHost && active(player));
    if (host) await this.direct({ gameId: game.id, playerId: host.id, toHandle: host.handle, text: copy.reminded, idempotencyKey: `engine:${game.id}:reminded:${iso(now)}` }, actions);
  }

  private async sendHostOnboarding(game: EngineGame, player: EnginePlayer, actions: EngineAction[]): Promise<void> {
    if (!player.isHost || await this.store.getGameFlag(game.id, "host-onboarding-sent")) return;
    const viewerLink = !game.viewerTokenHash && this.viewerLinks ? await this.viewerLinks.create(game.id, game.code) : null;
    if (viewerLink) {
      const linked = await this.store.updateGame(game.id, { viewerTokenHash: viewerLink.tokenHash });
      // A concurrent worker owns onboarding when the conditional game update
      // loses. Never send an unpersisted viewer link.
      if (!linked) return;
    }
    await this.direct({
      gameId: game.id,
      playerId: player.id,
      toHandle: player.handle,
      text: copy.hostShare(game.code, this.senderNumber, this.appUrl ? `${this.appUrl.replace(/\/$/, "")}/j/${game.code}` : null),
      idempotencyKey: `engine:${game.id}:host-share`
    }, actions);
    if (viewerLink) {
      await this.direct({
        gameId: game.id,
        playerId: player.id,
        toHandle: player.handle,
        text: copy.viewerLink(viewerLink.url),
        idempotencyKey: `engine:${game.id}:viewer-link`
      }, actions);
    }
    await this.store.setGameFlag(game.id, "host-onboarding-sent", "sent");
  }

  private async gameCommand(
    entry: { game: EngineGame; player: EnginePlayer },
    command: ParsedCommand,
    actions: EngineAction[],
    now: Date,
    keySuffix: string
  ): Promise<void> {
    const { game } = entry;
    let player = entry.player;
    const players = await this.store.listPlayers(game.id);
    const isHost = player.isHost || player.handle === game.hostHandle;
    const directToPlayer = (text: string, key: string) => this.direct({
      gameId: game.id,
      playerId: player.id,
      toHandle: player.handle,
      text,
      idempotencyKey: `engine:${game.id}:${key}:${player.id}:${keySuffix}`
    }, actions);

    if (!player.name && game.state === "OPEN" && command.intent === "unknown" && command.args.raw?.trim()) {
      command = { ...command, intent: "name", args: { name: command.args.raw.trim().slice(0, 40) }, confidence: "exact" };
    }

    switch (command.intent) {
      case "help":
        await directToPlayer(helpCopy(isHost, this.contactEmail), "help");
        return;
      case "leave": {
        player = (await this.store.updatePlayer(player.id, { state: "LEFT", leftAt: iso(now) })) ?? player;
        await directToPlayer(copy.leftGame, "left");
        return;
      }
      case "name": {
        if (!command.args.name) return;
        player = (await this.store.updatePlayer(player.id, { name: command.args.name, nameSetAt: iso(now) })) ?? player;
        await this.setWishPrompt(game.id, player.id, true);
        await directToPlayer(copy.nameSet(command.args.name), "name");
        await this.sendHostOnboarding(game, player, actions);
        return;
      }
      case "wish": {
        if (!command.args.wish) return;
        const wish = await this.addWish(player.id, command.args.wish);
        if (!wish) return;
        await this.setWishPrompt(game.id, player.id, false);
        await directToPlayer(copy.wishAdded, `wish:${(await this.wishlistFor(player.id)).length}`);
        await this.recordWorkshop({ gameId: game.id, agent: "interviewer", kind: "wishlist", count: await this.wishlistCoverageCount(game.id) });
        await this.forwardWishIfDrawn(game, player, wish, actions);
        return;
      }
      case "wishes": {
        const wishes = await this.wishlistFor(player.id);
        await directToPlayer(wishes.length ? copy.wishesList(wishes) : copy.wishesEmpty, "wishes");
        return;
      }
      case "clearWishes":
        await this.store.clearWishlist(player.id);
        await directToPlayer(copy.wishesCleared, "clear-wishes");
        await this.forwardWishClearIfDrawn(game, player, actions);
        return;
      case "players": {
        const activePlayers = players.filter(active);
        await directToPlayer(copy.playersList(activePlayers.length, activePlayers.map((entry) => entry.name ?? "Unnamed player")), "players");
        return;
      }
      case "status": {
        if (game.state === "OPEN") {
          const activePlayers = players.filter(active);
          const missing: string[] = [];
          if (activePlayers.length < 3) missing.push("at least three players");
          if (activePlayers.some((entry) => !entry.name)) missing.push("names");
          await directToPlayer(copy.statusOpen(missing), "status");
        } else if (game.state === "DRAWN") await directToPlayer(copy.statusDrawn, "status");
        else if (game.state === "FINISHED") await directToPlayer(copy.statusFinished, "status");
        else await directToPlayer(copy.statusCancelled, "status");
        return;
      }
      case "confirmCancel":
        break;
      default:
        break;
    }

    const hostCommands = new Set(["budget", "date", "exclude", "include", "kick", "remind", "draw", "reopen", "cancel", "confirmCancel", "renameGame", "close", "showPairs"]);
    if (hostCommands.has(command.intent) && !isHost) {
      await directToPlayer(copy.hostOnly, "host-only");
      return;
    }

    switch (command.intent) {
      case "budget": {
        if (!command.args.amountMinor) {
          await directToPlayer(copy.budgetBad, "budget-bad");
          return;
        }
        const currency = command.args.currency ?? game.currency;
        await this.store.updateGame(game.id, { budgetMinor: command.args.amountMinor, currency });
        await this.recordWorkshop({ gameId: game.id, agent: "treasurer", kind: "budget", count: Math.round(command.args.amountMinor / 100) });
        await directToPlayer(copy.budgetSet(command.args.amountMinor, currency), "budget");
        if (game.state === "DRAWN") {
          await this.broadcast({ gameId: game.id, text: copy.budgetChanged(command.args.amountMinor, currency), idempotencyKey: `engine:${game.id}:budget-changed:${command.args.amountMinor}:${currency}:${keySuffix}` }, actions);
        }
        return;
      }
      case "date": {
        const parsed = command.args.datePhrase ? parseExchangeDate(command.args.datePhrase, now) : null;
        if (!parsed) {
          await directToPlayer(copy.dateBad, "date-bad");
          return;
        }
        await this.store.updateGame(game.id, { exchangeDate: parsed.iso });
        await directToPlayer(copy.dateSet(parsed.display), "date");
        if (game.state === "DRAWN") {
          await this.broadcast({ gameId: game.id, text: copy.dateChanged(parsed.display), idempotencyKey: `engine:${game.id}:date-changed:${parsed.iso}:${keySuffix}` }, actions);
          const updatedGame = { ...game, exchangeDate: parsed.iso };
          await this.schedule({
            gameId: game.id,
            kind: "auto-finish",
            runAt: autoFinishRunAt(updatedGame, now),
            dedupeKey: `auto-finish:${game.id}:${parsed.iso}`
          }, actions);
        }
        return;
      }
      case "exclude":
      case "include": {
        if (game.state !== "OPEN") {
          await directToPlayer(copy.exclusionsAfterDraw, "exclusions-after-draw");
          return;
        }
        if (!command.args.firstName || !command.args.secondName) {
          await directToPlayer(command.intent === "exclude" ? copy.exclusionMissing : copy.includeMissing, "pair-missing");
          return;
        }
        const first = matchPlayerByName(players, command.args.firstName);
        const second = matchPlayerByName(players, command.args.secondName);
        if (!first || !second || first === "ambiguous" || second === "ambiguous" || first.id === second.id) {
          await directToPlayer(copy.namesAmbiguous, "pair-ambiguous");
          return;
        }
        if (command.intent === "exclude") {
          await this.store.addExclusion({ gameId: game.id, playerAId: first.id, playerBId: second.id });
          await directToPlayer(copy.exclusionSet(first.name ?? "first player", second.name ?? "second player"), `exclude:${pairKey(first.id, second.id)}`);
        } else {
          const removed = await this.store.removeExclusion(game.id, first.id, second.id);
          await directToPlayer(removed ? copy.exclusionRemoved(first.name ?? "first player", second.name ?? "second player") : copy.exclusionNotFound, `include:${pairKey(first.id, second.id)}`);
        }
        return;
      }
      case "kick": {
        if (game.state !== "OPEN") {
          await directToPlayer(copy.cannotKickAfterDraw, "kick-after-draw");
          return;
        }
        const target = matchPlayerByName(players, command.args.name);
        if (!target || target === "ambiguous" || target.id === player.id) {
          await directToPlayer(copy.kickMissing, "kick-missing");
          return;
        }
        await this.store.updatePlayer(target.id, { state: "LEFT", leftAt: iso(now) });
        await directToPlayer(copy.kicked(target.name ?? "That player"), `kick:${target.id}`);
        return;
      }
      case "remind":
        await this.remindPlayers(game, players, actions, now);
        return;
      case "draw":
        if (game.state === "DRAWN" && !game.drawAnnouncedAt) {
          const assignments = await this.store.listAssignments(game.id);
          if (assignments.length > 0) {
            await this.announceDraw(game, assignments, players, actions, now);
            return;
          }
        }
        if (game.state !== "OPEN") {
          await directToPlayer(copy.drawAlready, "draw-already");
          return;
        }
        await this.executeDraw(game, players, actions, now);
        return;
      case "reopen": {
        if (game.state !== "DRAWN") {
          await directToPlayer(copy.reopenTooLate, "reopen-no");
          return;
        }
        if (game.drawAnnouncedAt) {
          await directToPlayer(copy.reopenTooLate, "reopen-late");
          return;
        }
        const reopened = await this.store.reopenDraw(game.id);
        await directToPlayer(reopened ? copy.reopened : copy.reopenTooLate, "reopen");
        return;
      }
      case "cancel": {
        if (game.state !== "OPEN" && game.state !== "DRAWN") return;
        await this.store.setCancelConfirmation(game.id, iso(new Date(now.getTime() + CANCEL_WINDOW_MS)));
        await directToPlayer(copy.cancelAsk, "cancel-ask");
        return;
      }
      case "confirmCancel": {
        const expiresAt = await this.store.getCancelConfirmation(game.id);
        if (!expiresAt) return;
        if (Date.parse(expiresAt) < now.getTime()) {
          await this.store.clearCancelConfirmation(game.id);
          await directToPlayer(copy.cancelExpired, "cancel-expired");
          return;
        }
        const cancelled = await this.store.transitionGame(game.id, game.state, "CANCELLED", { cancelledAt: iso(now) });
        if (cancelled) {
          await this.store.clearCancelConfirmation(game.id);
          await this.broadcast({ gameId: game.id, text: copy.cancelledBroadcast, idempotencyKey: `engine:${game.id}:cancelled` }, actions);
        }
        return;
      }
      case "renameGame": {
        if (!command.args.name) return;
        await this.store.updateGame(game.id, { name: command.args.name });
        await directToPlayer(copy.gameRenamed(command.args.name), "rename");
        return;
      }
      case "close": {
        if (game.state !== "DRAWN") {
          await directToPlayer(copy.closeBeforeDraw, "close-before-draw");
          return;
        }
        const closed = await this.store.transitionGame(game.id, "DRAWN", "FINISHED", { finishedAt: iso(now) });
        if (closed) await this.broadcast({ gameId: game.id, text: copy.closedBroadcast, idempotencyKey: `engine:${game.id}:closed` }, actions);
        return;
      }
      case "showPairs": {
        if (game.state !== "FINISHED") {
          await directToPlayer(copy.showPairsOnlyAfterFinish, "show-pairs-too-early");
          return;
        }
        const nextValue = !game.showPairs;
        await this.store.updateGame(game.id, { showPairs: nextValue });
        await directToPlayer(nextValue ? copy.pairsShown : copy.pairsHidden, `show-pairs:${nextValue}`);
        return;
      }
      default:
        break;
    }

    if (command.intent === "unknown") {
      if (await this.wishPromptOpen(game.id, player.id)) {
        const wish = (command.args.raw ?? "").trim().slice(0, 300);
        if (wish) {
          const normalisedWish = await this.addWish(player.id, wish);
          if (!normalisedWish) return;
          await this.setWishPrompt(game.id, player.id, false);
          await directToPlayer(copy.wishAdded, `implicit-wish:${(await this.wishlistFor(player.id)).length}`);
          await this.recordWorkshop({ gameId: game.id, agent: "interviewer", kind: "wishlist", count: await this.wishlistCoverageCount(game.id) });
          await this.forwardWishIfDrawn(game, player, normalisedWish, actions);
          return;
        }
      }
      if (game.state === "DRAWN" && this.giftScout) {
        const assignment = (await this.store.listAssignments(game.id)).find((entry) => entry.giverId === player.id);
        const receiver = assignment ? await this.store.getPlayer(assignment.receiverId) : null;
        if (receiver) {
          const answer = await this.giftScout.answerQuestion({
            game,
            giver: player,
            receiver,
            question: command.args.raw ?? "",
            wishlist: await this.wishlistFor(receiver.id),
            budgetMinor: game.budgetMinor,
            currency: game.currency
          }).catch(() => null);
          if (answer) await this.recordWorkshop({ gameId: game.id, agent: "giftscout", kind: "search", count: answer.ideaCount });
          await directToPlayer(answer?.text ?? copy.giftFallback, "gift-answer");
          return;
        }
      }
      await this.store.logUnmatchedPhrase(redactUnmatched(command.args.raw ?? ""), game.id);
      actions.push({ type: "log", gameId: game.id, detail: "unmatched-phrase" });
      await directToPlayer(isHost ? copy.hostHelp : copy.help, "unknown-help");
    }
  }

  async handleInbound(input: EngineInboundMessage): Promise<EngineResult> {
    let effectiveInput = input;
    if (!input.text.trim() && input.media?.length) {
      if (await this.store.isOptedOut(input.handle)) {
        return { handled: true, intent: "unknown", actions: [] };
      }
      // Never spend AI budget or invoke a media provider for a sender who is
      // not in an active game; bodyless media has no wishlist context there.
      const possibleMemberships = await this.store.listMemberships(normaliseHandle(input.handle));
      const inActiveGame = possibleMemberships.some((entry) => entry.player.state === "ACTIVE" && (entry.game.state === "OPEN" || entry.game.state === "DRAWN"));
      if (!inActiveGame) {
        const actions: EngineAction[] = [];
        await this.replyUnknownWithoutGame(normaliseHandle(input.handle), actions, input.receivedAt ? new Date(input.receivedAt) : this.now(), input.chatRef);
        return { handled: true, intent: "unknown", actions };
      }
      const understood = this.mediaUnderstanding
        ? await this.mediaUnderstanding.understand(input.media[0]).catch(() => null)
        : null;
      if (understood?.trim()) {
        effectiveInput = { ...input, text: `WISH ${understood.trim().slice(0, 140)}` };
      } else {
        const actions: EngineAction[] = [];
        await this.direct({
          gameId: null,
          playerId: null,
          toHandle: input.handle,
          toChatRef: input.chatRef,
          text: copy.mediaUnreadable,
          idempotencyKey: `engine:${keyPart(input.handle)}:media-unreadable:${keyPart(input.providerMessageId ?? input.receivedAt ?? input.media[0].url)}`
        }, actions);
        return { handled: true, intent: "unknown", actions };
      }
    }
    const trustKeyword = classifyTrustKeyword(effectiveInput.text);
    const parsedCommand = await this.parse(effectiveInput.text);
    const run = this.inboundQueue.then(() => this.handleInboundSerialised(effectiveInput, parsedCommand, trustKeyword));
    this.inboundQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  private async handleInboundSerialised(
    input: EngineInboundMessage,
    parsedCommand: ParsedCommand,
    trustKeyword: ReturnType<typeof classifyTrustKeyword>
  ): Promise<EngineResult> {
    const actions: EngineAction[] = [];
    const handle = normaliseHandle(input.handle);
    const keySuffix = inboundKey(input);
    const now = input.receivedAt ? new Date(input.receivedAt) : this.now();
    const safeParsedCommand = parsedCommand.confidence === "ai" && ["stop", "start", "deleteMe"].includes(parsedCommand.intent)
      ? { ...parsedCommand, intent: "unknown" as const, args: { ...parsedCommand.args, raw: input.text } }
      : parsedCommand;
    let command: ParsedCommand = trustKeyword === "stop"
      ? { ...parsedCommand, intent: "stop" }
      : trustKeyword === "start"
        ? { ...parsedCommand, intent: "start" }
        : trustKeyword === "delete_me"
          ? { ...parsedCommand, intent: "deleteMe" }
          : safeParsedCommand;

    if (command.intent === "stop") {
      // Persist the legal opt-out before attempting the one allowed final
      // confirmation. If outbound enqueueing fails, the redelivered job can
      // retry the confirmation while suppression is already active.
      await this.store.optOut(handle);
      await this.direct({ gameId: null, playerId: null, toHandle: handle, toChatRef: input.chatRef, text: stoppedText, idempotencyKey: `engine:${keyPart(handle)}:stop:${keySuffix}`, system: true }, actions);
      return { handled: true, intent: "stop", actions };
    }
    if (command.intent === "start") {
      await this.store.optIn(handle);
      await this.direct({ gameId: null, playerId: null, toHandle: handle, toChatRef: input.chatRef, text: restartText, idempotencyKey: `engine:${keyPart(handle)}:start:${keySuffix}` }, actions);
      return { handled: true, intent: "start", actions };
    }
    if (await this.store.isOptedOut(handle)) {
      return { handled: true, intent: command.intent, actions };
    }

    if (command.intent === "join") {
      return this.handleJoin(handle, command, actions, now, input.chatRef, keySuffix);
    }

    const memberships = await this.memberships(handle, command.intent === "showPairs" || command.intent === "status");
    const exactCode = extractGameCodes(input.text).find((candidate) => normaliseCommandText(input.text).toUpperCase() === candidate);
    if (exactCode && memberships.some((membership) => membership.game.code === exactCode)) {
      command = { ...command, intent: "routeGame", args: { ...command.args, code: exactCode } };
    }
    if (command.intent === "deleteMe") {
      if (memberships.length > 0) {
        const entry = memberships[0];
        await this.direct({
          gameId: entry.game.id,
          playerId: entry.player.id,
          toHandle: handle,
          text: deleteMeMustLeaveFirstText,
          idempotencyKey: `engine:${entry.game.id}:delete-refused:${entry.player.id}:${keySuffix}`
        }, actions);
        return { handled: true, intent: "deleteMe", gameId: entry.game.id, actions };
      }
      await this.store.deleteHandleData(handle);
      await this.direct({ gameId: null, playerId: null, toHandle: handle, toChatRef: input.chatRef, text: deletedText, idempotencyKey: `engine:${keyPart(handle)}:deleted:${keySuffix}`, system: true }, actions);
      return { handled: true, intent: "deleteMe", actions };
    }
    if (command.intent === "routeGame" && command.args.code) {
      const entry = memberships.find((membership) => membership.game.code === command.args.code);
      if (entry) {
        await this.store.setPendingRoute(handle, entry.game.id);
        await this.direct({
          gameId: entry.game.id,
          playerId: entry.player.id,
          toHandle: handle,
          text: copy.routeRemembered(entry.game.code),
          idempotencyKey: `engine:${entry.game.id}:route:${entry.player.id}:${keySuffix}`
        }, actions);
        return { handled: true, intent: "routeGame", gameId: entry.game.id, actions };
      }
    }
    if (command.intent === "routeGame") {
      command = { ...command, intent: "unknown", args: { ...command.args, raw: command.args.raw ?? input.text } };
    }

    const selected = await this.selectMembership(handle, command, memberships);
    if (!selected) {
      if (command.intent === "help") {
        await this.direct({ gameId: null, playerId: null, toHandle: handle, toChatRef: input.chatRef, text: helpCopy(false, this.contactEmail), idempotencyKey: `engine:${keyPart(handle)}:help:${keySuffix}` }, actions);
      } else {
        await this.replyUnknownWithoutGame(handle, actions, now, input.chatRef);
        if (command.intent !== "unknown") await this.store.logUnmatchedPhrase(redactUnmatched(command.args.raw ?? input.text), null);
      }
      return { handled: command.intent !== "unknown", intent: command.intent, actions };
    }
    if (selected === "which-game") {
      await this.direct({ gameId: null, playerId: null, toHandle: handle, toChatRef: input.chatRef, text: copy.whichGame, idempotencyKey: `engine:${keyPart(handle)}:which-game:${keySuffix}` }, actions);
      return { handled: true, intent: command.intent, actions };
    }

    const player = await this.touch(selected, now, input.chatRef);
    const entry = { game: selected.game, player };
    await this.gameCommand(entry, command, actions, now, keySuffix);
    return { handled: true, intent: command.intent, gameId: selected.game.id, actions };
  }

  /** Entry point for WS-B's scheduled-task runner once it materialises tasks by kind. */
  async handleScheduledTask(task: ScheduledTaskRequest): Promise<EngineResult> {
    const run = this.inboundQueue.then(() => this.handleScheduledTaskSerialised(task));
    this.inboundQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  private async handleScheduledTaskSerialised(task: ScheduledTaskRequest): Promise<EngineResult> {
    const actions: EngineAction[] = [];
    const now = this.now();
    const game = await this.store.getGame(task.gameId);
    if (!game) return { handled: false, intent: "unknown", actions };

    if (task.kind === "open-game-host-nudge" && game.state === "OPEN") {
      const players = (await this.store.listPlayers(game.id)).filter(active);
      if (players.length < 3 && !(await this.store.getGameFlag(game.id, "open-nudge-sent"))) {
        const host = players.find((player) => player.isHost);
        if (host) {
          await this.direct({
            gameId: game.id,
            playerId: host.id,
            toHandle: host.handle,
            text: copy.hostNudge(game.code),
            idempotencyKey: `engine:${game.id}:open-host-nudge`,
            replyingToRecipient: false
          }, actions);
          await this.store.setGameFlag(game.id, "open-nudge-sent", iso(now));
        }
      }
    }

    if (task.kind === "unnamed-player-nudge" && task.playerId && game.state === "OPEN") {
      const player = await this.store.getPlayer(task.playerId);
      if (player && player.state === "ACTIVE" && !player.name && !player.remindedNoNameAt) {
        await this.direct({
          gameId: game.id,
          playerId: player.id,
          toHandle: player.handle,
          text: copy.nameNudge,
          idempotencyKey: `engine:${game.id}:name-nudge:${player.id}`,
          replyingToRecipient: false
        }, actions);
        await this.store.updatePlayer(player.id, { remindedNoNameAt: iso(now) });
      }
    }

    if (task.kind === "auto-finish") {
      await this.autoFinishGame(game, actions, now);
    }
    return { handled: true, intent: "status", gameId: game.id, actions };
  }

  private async autoFinishGame(game: EngineGame, actions: EngineAction[], now: Date): Promise<void> {
    if (game.state !== "DRAWN") return;
    const finishAfterExchange = game.exchangeDate ? Date.parse(game.exchangeDate) + 7 * 24 * 60 * 60 * 1000 : null;
    const finishAfterDraw = game.drawnAt ? Date.parse(game.drawnAt) + 60 * 24 * 60 * 60 * 1000 : null;
    const due = finishAfterExchange !== null ? now.getTime() >= finishAfterExchange : finishAfterDraw !== null && now.getTime() >= finishAfterDraw;
    if (!due) return;
    const closed = await this.store.transitionGame(game.id, "DRAWN", "FINISHED", { finishedAt: iso(now) });
    if (closed) await this.broadcast({ gameId: game.id, text: copy.closedBroadcast, idempotencyKey: `engine:${game.id}:auto-finished` }, actions);
  }

  /** Sweep hook for the job runner; individual scheduled tasks remain the primary path. */
  async runAutoFinishSweep(): Promise<number> {
    const run = this.inboundQueue.then(() => this.runAutoFinishSweepSerialised());
    this.inboundQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  private async runAutoFinishSweepSerialised(): Promise<number> {
    const actions: EngineAction[] = [];
    let finished = 0;
    for (const game of await this.store.listActiveGames()) {
      const before = game.state;
      await this.autoFinishGame(game, actions, this.now());
      if (before === "DRAWN" && actions.some((action) => action.gameId === game.id && action.text === copy.closedBroadcast)) finished += 1;
    }
    return finished;
  }
}

export function createConversationEngine(options: ConversationEngineOptions): ConversationEngine {
  return new ConversationEngine(options);
}
