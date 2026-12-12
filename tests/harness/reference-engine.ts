import type {
  EnginePort,
  GameSnapshot,
  GameState,
  InboundEvent,
  IntakePort,
  ProviderPort
} from "./ports";
import { draw } from "../../lib/agents/matchmaker";

/**
 * Reference engine — an in-memory implementation of the conversation engine
 * described in the final public-launch spec (docs/PRODUCT.md sections 2.1-2.3).
 *
 * IMPORTANT: this is NOT the production engine. It exists so the quality
 * harness is executable and green while WS-A/WS-B/WS-C land the real modules.
 * Every behavioural test is written against `EnginePort`; when `lib/engine/`
 * exists, `binding.ts` is re-pointed at an adapter over the real engine and
 * this file becomes the documentation of expected behaviour. Do not ship or
 * import this file outside tests/ and scripts/.
 */

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 chars, no 0/O/1/I
const PLAYER_CAP = 30;
const HELP_REPLY =
  "Text JOIN to start a Secret Santa or JOIN <CODE> to join one. Reply HELP for help, STOP to opt out.";
const STOP_REPLY =
  "You have been opted out of all messages from Santa Protocol. Reply START to opt back in.";
const DRAW_ALIASES = [
  "go ahead",
  "lets go",
  "let's go",
  "we're ready",
  "were ready",
  "we are ready",
  "start the draw",
  "do the draw",
  "draw",
  "go"
];

function normaliseHandle(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes("@")) return trimmed.toLowerCase();
  const digits = trimmed.replace(/[^\d+]/g, "");
  return digits.startsWith("+") ? digits : `+${digits}`;
}

export function normaliseCommandText(text: string): string {
  return text
    .trim()
    .replace(/[.!?,;:\u2026]+$/u, "")
    .replace(/^[\uD83C-\uDBFF\uDC00-\uDFFF\u2600-\u27BF\s]+/u, "")
    .replace(/[\uD83C-\uDBFF\uDC00-\uDFFF\u2600-\u27BF\s]+$/u, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

function makeCode(seedFn: () => number): string {
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += CODE_ALPHABET[Math.floor(seedFn() * CODE_ALPHABET.length)];
  }
  return code;
}

interface PlayerRec {
  handle: string;
  name: string | null;
  state: "active" | "left";
  wishlist: string[];
  awaitingName: boolean;
  awaitingWish: boolean;
}

interface GameRec {
  code: string;
  state: GameState;
  hostHandle: string;
  players: Map<string, PlayerRec>;
  assignments: Array<{ giver: string; receiver: string }>;
  budgetAmount: number | null;
  budgetCurrency: string | null;
  version: number;
}

export interface ReferenceEngineOptions {
  random?: () => number;
  now?: () => number;
}

export class ReferenceEngine implements EnginePort {
  private games = new Map<string, GameRec>();
  private optedOut = new Set<string>();
  private helpSentAt = new Map<string, number>();
  private random: () => number;
  private now: () => number;
  private idCounter = 0;

  constructor(
    private readonly provider: ProviderPort,
    options: ReferenceEngineOptions = {}
  ) {
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
  }

  // ----- read side -------------------------------------------------------

  private snapshot(game: GameRec): GameSnapshot {
    return {
      code: game.code,
      state: game.state,
      hostHandle: game.hostHandle,
      players: [...game.players.values()].map((p) => ({
        handle: p.handle,
        name: p.name,
        state: p.state
      })),
      assignments: game.assignments.map((a) => ({ ...a })),
      budgetAmount: game.budgetAmount,
      budgetCurrency: game.budgetCurrency
    };
  }

  gameByCode(code: string): GameSnapshot | undefined {
    const game = this.games.get(code.toUpperCase());
    return game ? this.snapshot(game) : undefined;
  }

  gamesHostedBy(handle: string): GameSnapshot[] {
    const h = normaliseHandle(handle);
    return [...this.games.values()]
      .filter((g) => g.hostHandle === h)
      .map((g) => this.snapshot(g));
  }

  gamesForHandle(handle: string): GameSnapshot[] {
    const h = normaliseHandle(handle);
    return [...this.games.values()]
      .filter((g) => g.players.get(h)?.state === "active")
      .map((g) => this.snapshot(g));
  }

  allGames(): GameSnapshot[] {
    return [...this.games.values()].map((g) => this.snapshot(g));
  }

  /** Test-only: expose opt-out state. */
  isOptedOut(handle: string): boolean {
    return this.optedOut.has(normaliseHandle(handle));
  }

  // ----- write side ------------------------------------------------------

  private async send(to: string, text: string): Promise<void> {
    if (this.optedOut.has(to)) return;
    this.idCounter += 1;
    await this.provider.sendText(to, text, `ref-${this.idCounter}`);
  }

  async handleInbound(event: InboundEvent): Promise<void> {
    const from = normaliseHandle(event.from);
    const raw = event.text ?? "";
    const text = raw.trim();
    const cmd = normaliseCommandText(text);

    if (this.optedOut.has(from)) {
      if (cmd === "start" || cmd === "unstop") {
        this.optedOut.delete(from);
        await this.send(from, "You have been opted back in. Reply STOP at any time to opt out.");
      }
      return;
    }

    // Carrier-grade keywords first, regardless of game context.
    if (cmd === "stop" || cmd === "stop all" || cmd === "unsubscribe") {
      this.optedOut.add(from);
      for (const game of this.games.values()) {
        const player = game.players.get(from);
        if (player && player.state === "active") {
          player.state = "left";
        }
      }
      // STOP confirmation is always sent, even though future texts are blocked.
      this.idCounter += 1;
      await this.provider.sendText(from, STOP_REPLY, `ref-${this.idCounter}`);
      return;
    }
    if (cmd === "start" || cmd === "unstop") {
      await this.send(from, "You are already opted in. Reply STOP at any time to opt out.");
      return;
    }
    if (cmd === "help" || cmd === "info") {
      await this.send(
        from,
        "Santa Protocol: Secret Santa over text. Msg&data rates may apply. Reply STOP to opt out."
      );
      return;
    }

    // JOIN — bare or with a code.
    const joinMatch = cmd.match(/^join(?:\s+([a-z0-9]{4,8}))?$/i);
    if (joinMatch) {
      await this.handleJoin(from, joinMatch[1]?.toUpperCase());
      return;
    }

    // Route to the sender's most relevant game (single active game wins).
    const activeGames = [...this.games.values()].filter((g) => {
      const player = g.players.get(from);
      return player?.state === "active" && g.state !== "FINISHED" && g.state !== "CANCELLED";
    });
    const game = activeGames[0];

    if (!game) {
      // B2 core rule: unrecognised text from a number with no active game
      // NEVER creates a game. One help reply per hour.
      const lastHelp = this.helpSentAt.get(from) ?? 0;
      if (this.now() - lastHelp >= 60 * 60 * 1000) {
        this.helpSentAt.set(from, this.now());
        await this.send(from, HELP_REPLY);
      }
      return;
    }

    await this.handleInGame(from, game, text, cmd);
  }

  private async handleJoin(from: string, code: string | undefined): Promise<void> {
    if (code) {
      const game = this.games.get(code);
      if (!game || game.state === "FINISHED" || game.state === "CANCELLED") {
        await this.send(from, "I couldn't find that game. Check the code and try again.");
        return;
      }
      if (game.state !== "OPEN") {
        await this.send(
          from,
          "That game has already drawn names, so joining is closed. Text JOIN to start your own."
        );
        return;
      }
      const existing = game.players.get(from);
      if (existing) {
        if (existing.state === "left") {
          existing.state = "active";
          await this.send(from, "Welcome back — you're in again. What's your name?");
          existing.awaitingName = existing.name === null;
        } else {
          await this.send(from, "You're already in this game. Reply HELP for what you can do.");
        }
        return;
      }
      if ([...game.players.values()].filter((p) => p.state === "active").length >= PLAYER_CAP) {
        await this.send(from, "That game is full, sorry.");
        return;
      }
      game.players.set(from, {
        handle: from,
        name: null,
        state: "active",
        wishlist: [],
        awaitingName: true,
        awaitingWish: false
      });
      game.version += 1;
      await this.send(
        from,
        `You're in! What should we call you? The host will draw names when everyone's ready.`
      );
      return;
    }

    // Bare JOIN. Never create a second game for an existing host.
    const hosted = [...this.games.values()].filter(
      (g) => g.hostHandle === from && (g.state === "OPEN" || g.state === "DRAWN")
    );
    if (hosted.length > 0) {
      await this.send(
        from,
        `You already have a game on the go — code ${hosted[0].code}. Share it with your group, or text DRAW when everyone's in.`
      );
      return;
    }
    const hostedOpenCount = [...this.games.values()].filter(
      (g) => g.hostHandle === from && g.state !== "FINISHED" && g.state !== "CANCELLED"
    ).length;
    if (hostedOpenCount >= 3) {
      await this.send(from, "You're already running three games — that's the limit, sorry.");
      return;
    }
    // Spec edge case: a bare JOIN only ever creates a game when the sender is
    // not already in any active game context. Android users arriving with an
    // empty body land here only if JOIN survived; empty/unknown text never
    // reaches this branch.
    let codeNew = makeCode(this.random);
    while (this.games.has(codeNew)) codeNew = makeCode(this.random);
    const game: GameRec = {
      code: codeNew,
      state: "OPEN",
      hostHandle: from,
      players: new Map(),
      assignments: [],
      budgetAmount: null,
      budgetCurrency: null,
      version: 0
    };
    game.players.set(from, {
      handle: from,
      name: null,
      state: "active",
      wishlist: [],
      awaitingName: true,
      awaitingWish: false
    });
    this.games.set(codeNew, game);
    await this.send(
      from,
      `Welcome to Santa Protocol! Your game code is ${codeNew}. What should we call you?`
    );
    await this.send(
      from,
      `Share this with your group: text JOIN ${codeNew} to this number.`
    );
  }

  private async handleInGame(
    from: string,
    game: GameRec,
    rawText: string,
    cmd: string
  ): Promise<void> {
    const player = game.players.get(from);
    if (!player) return;
    const isHost = game.hostHandle === from;

    // Name capture: the message after joining, unless it is a command.
    if (player.awaitingName && !this.looksLikeCommand(cmd)) {
      player.name = rawText.trim().slice(0, 40);
      player.awaitingName = false;
      game.version += 1;
      await this.send(
        from,
        `Lovely, ${player.name}. Now tell me a wish or two — text WISH followed by what you'd like.`
      );
      player.awaitingWish = true;
      return;
    }

    const nameMatch = cmd.match(/^name\s+(.+)$/);
    if (nameMatch) {
      player.name = rawText.trim().replace(/^name\s+/i, "").slice(0, 40);
      player.awaitingName = false;
      game.version += 1;
      await this.send(from, `Got it — you're ${player.name} now.`);
      return;
    }

    const wishMatch = rawText.trim().match(/^wish\s+(.+)$/i);
    if (wishMatch) {
      player.wishlist.push(wishMatch[1].slice(0, 200));
      player.awaitingWish = false;
      game.version += 1;
      await this.send(from, "Added to your wishlist. Text WISHES to see it.");
      await this.forwardWishlistIfDrawn(game, player);
      return;
    }
    if (cmd === "wishes" || cmd === "my list") {
      const list = player.wishlist.length
        ? player.wishlist.map((w, i) => `${i + 1}. ${w}`).join("\n")
        : "Your wishlist is empty.";
      await this.send(from, list);
      return;
    }
    if (cmd === "clear wishes") {
      player.wishlist = [];
      game.version += 1;
      await this.send(from, "Wishlist cleared.");
      return;
    }
    if (cmd === "players" || cmd === "who" || cmd === "status") {
      const active = [...game.players.values()].filter((p) => p.state === "active");
      const names = active.map((p) => p.name ?? "someone unnamed").join(", ");
      await this.send(from, `${active.length} in so far: ${names}.`);
      return;
    }
    if (cmd === "leave") {
      player.state = "left";
      game.version += 1;
      await this.send(from, "You've left the game. Text JOIN <code> to rejoin while it's open.");
      return;
    }

    if (isHost) {
      const budgetMatch = cmd.match(/^budget\s+(?:[£$€]?\s?)(\d+)/);
      if (budgetMatch) {
        game.budgetAmount = Number(budgetMatch[1]);
        game.budgetCurrency = this.currencyFor(game.hostHandle);
        const symbol = cmd.includes("£") ? "£" : cmd.includes("$") ? "$" : cmd.includes("€") ? "€" : null;
        if (symbol === "£") game.budgetCurrency = "GBP";
        if (symbol === "$") game.budgetCurrency = "USD";
        if (symbol === "€") game.budgetCurrency = "EUR";
        game.version += 1;
        await this.send(from, `Budget set to ${game.budgetAmount} ${game.budgetCurrency}.`);
        return;
      }
      if (cmd === "cancel") {
        game.state = "CANCELLED";
        game.version += 1;
        await this.send(from, "Game cancelled. Everyone has been told.");
        return;
      }
      if (cmd === "close") {
        if (game.state === "DRAWN") {
          game.state = "FINISHED";
          game.version += 1;
          await this.send(from, "Game closed — hope the exchange was lovely. 🎄");
        } else {
          await this.send(from, "You can only close a game after the draw.");
        }
        return;
      }
      if (DRAW_ALIASES.includes(cmd)) {
        await this.attemptDraw(game);
        return;
      }
    } else if (DRAW_ALIASES.includes(cmd)) {
      await this.send(from, "Only the host can start the draw — give them a nudge.");
      return;
    }

    // Free text: open wishlist prompt means treat it as a wish.
    if (player.awaitingWish && cmd.length > 2) {
      player.wishlist.push(rawText.trim().slice(0, 200));
      player.awaitingWish = false;
      game.version += 1;
      await this.send(from, "Added to your wishlist. Text WISHES to see it.");
      await this.forwardWishlistIfDrawn(game, player);
      return;
    }

    await this.send(
      from,
      isHost
        ? "I didn't catch that. You can text DRAW, BUDGET, PLAYERS or CLOSE — or HELP for the full list."
        : "I didn't catch that. Text HELP for what you can do, or STOP to opt out."
    );
  }

  private looksLikeCommand(cmd: string): boolean {
    return (
      /^(join|help|stop|start|unstop|leave|wish|wishes|clear|players|who|status|budget|draw|cancel|close|name|delete)\b/.test(
        cmd
      ) || DRAW_ALIASES.includes(cmd)
    );
  }

  private currencyFor(hostHandle: string): string {
    if (hostHandle.startsWith("+44")) return "GBP";
    if (hostHandle.startsWith("+353")) return "EUR";
    if (hostHandle.startsWith("+61")) return "AUD";
    if (hostHandle.startsWith("+64")) return "NZD";
    if (hostHandle.startsWith("+91")) return "INR";
    if (hostHandle.startsWith("+27")) return "ZAR";
    if (hostHandle.startsWith("+65")) return "SGD";
    return "USD";
  }

  private async attemptDraw(game: GameRec): Promise<void> {
    // Conditional transition: exactly one concurrent attempt may move
    // OPEN -> DRAWN. Mirrors the production `UPDATE ... WHERE state='OPEN'`.
    if (game.state !== "OPEN") {
      await this.send(game.hostHandle, "The names are already drawn for this game.");
      return;
    }
    const active = [...game.players.values()].filter((p) => p.state === "active");
    const named = active.filter((p) => p.name !== null);
    if (active.length < 3) {
      await this.send(
        game.hostHandle,
        `Not yet — you need at least 3 players and you have ${active.length}. Share the code ${game.code} wider.`
      );
      return;
    }
    if (named.length < active.length) {
      await this.send(
        game.hostHandle,
        "A few players haven't given their name yet. Text REMIND to nudge them."
      );
      return;
    }
    // Commit the transition before any side effects.
    game.state = "DRAWN";
    game.version += 1;

    const ids = active.map((p) => p.handle);
    const seed = `${game.code}-draw`;
    const result = draw(ids, [], seed);
    game.assignments = result.pairs.map((p) => ({ giver: p.giver, receiver: p.receiver }));

    for (const pair of game.assignments) {
      const receiver = game.players.get(pair.receiver);
      const receiverName = receiver?.name ?? "your recipient";
      const wishes = receiver?.wishlist.length
        ? receiver.wishlist.join("; ")
        : "no wishlist yet, I'll forward it when it arrives";
      const budget = game.budgetAmount
        ? ` Budget ${game.budgetAmount} ${game.budgetCurrency ?? ""}.`
        : "";
      await this.send(
        pair.giver,
        `You're buying for ${receiverName}.${budget} Their wishlist: ${wishes} 🤫`
      );
    }
    for (const p of active) {
      await this.send(p.handle, "The names are drawn, check your messages 🤫");
    }
  }

  private async forwardWishlistIfDrawn(game: GameRec, receiver: PlayerRec): Promise<void> {
    if (game.state !== "DRAWN") return;
    const pair = game.assignments.find((a) => a.receiver === receiver.handle);
    if (!pair) return;
    const latest = receiver.wishlist[receiver.wishlist.length - 1];
    if (!latest) return;
    await this.send(
      pair.giver,
      `${receiver.name ?? "Your recipient"} added to their wishlist: ${latest}`
    );
  }
}

/**
 * Webhook intake reference: synchronous event-id claim before the first
 * await (mirroring the atomic `INSERT INTO webhook_events` in production),
 * then per-game serial processing. Parallel duplicate deliveries of the same
 * eventId are processed exactly once.
 */
export class ReferenceIntake implements IntakePort {
  private claimed = new Set<string>();
  private processed = new Map<string, number>();
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly engine: EnginePort) {}

  processedCount(eventId: string): number {
    return this.processed.get(eventId) ?? 0;
  }

  async accept(event: InboundEvent): Promise<void> {
    // Atomic claim: synchronous check-and-set, no await in between.
    if (this.claimed.has(event.eventId)) return;
    this.claimed.add(event.eventId);

    // Serialised processing: the in-memory analogue of the per-game advisory
    // lock. (The reference uses one global chain; the real engine must lock
    // per game so unrelated games proceed in parallel.)
    const run = this.queue.then(async () => {
      await this.engine.handleInbound(event);
      this.processed.set(event.eventId, (this.processed.get(event.eventId) ?? 0) + 1);
    });
    this.queue = run.catch(() => undefined);
    await run;
  }
}
