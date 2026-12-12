/**
 * In-memory reference harness for integration-test scaffolding.
 *
 * IMPORTANT: this is scaffolding, not the production engine. It models the
 * public-v1 game flow (JOIN -> group -> budget poll -> lock -> private
 * matches -> reminders -> DONE) closely enough to write meaningful end-to-end
 * tests against the fake provider today. As the real state machine and
 * messaging adapters land in `lib/`, these tests should be rewired to drive
 * the real webhook handler instead of this harness — the test cases and the
 * fake provider stay exactly as they are.
 */

import type { FakeProvider, InboundEvent, Phone } from "./fake-provider";

export type GameState =
  | "OPEN"
  | "GROUPED"
  | "POLLING"
  | "LOCKED"
  | "MATCHED"
  | "REMINDING"
  | "DONE"
  | "CANCELLED"
  | "EXPIRED";

export type Player = {
  phone: Phone;
  name: string;
  isHost: boolean;
  vote: string | null;
  wishlist: string[];
  bought: boolean;
  match: Phone | null;
};

export type Game = {
  code: string;
  state: GameState;
  players: Map<Phone, Player>;
  groupId: string | null;
  budget: string | null;
  transitions: { from: GameState | null; to: GameState; at: number }[];
};

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ";
const OPT_OUT = new Set(["STOP", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "STOPALL"]);
const OPT_IN = new Set(["START", "UNSTOP"]);
const MIN_PLAYERS = 3;

export class GameHarness {
  readonly games = new Map<string, Game>();
  private readonly byPhone = new Map<Phone, Game>();
  private readonly seenEventIds = new Set<string>();
  private readonly suppressed = new Set<Phone>();
  private codeCounter = 0;

  constructor(private readonly provider: FakeProvider) {}

  /** The webhook handler under test: dedupe, then process. */
  async handleWebhook(event: InboundEvent): Promise<{ duplicate: boolean }> {
    if (this.seenEventIds.has(event.id)) return { duplicate: true };
    this.seenEventIds.add(event.id);
    await this.process(event);
    return { duplicate: false };
  }

  private async process(event: InboundEvent): Promise<void> {
    const text = event.text.trim();
    const upper = text.toUpperCase();
    const firstWord = upper.split(/\s+/)[0];

    if (OPT_OUT.has(firstWord)) {
      await this.provider.sendDirect(event.from, "You're opted out. We won't text you again. Reply START to opt back in.");
      this.suppressed.add(event.from);
      this.provider.optedOut.add(event.from);
      return;
    }
    if (this.suppressed.has(event.from)) {
      if (OPT_IN.has(firstWord)) {
        this.suppressed.delete(event.from);
        this.provider.optedOut.delete(event.from);
        await this.send(event.from, "Welcome back! You're opted in again.");
      }
      return; // suppressed phones get nothing else, ever
    }
    if (firstWord === "DELETE" && upper.startsWith("DELETE ME")) {
      this.byPhone.delete(event.from);
      for (const game of this.games.values()) game.players.delete(event.from);
      await this.provider.sendDirect(event.from, "Done — your details are erased. This is the last message we'll send.");
      this.suppressed.add(event.from);
      this.provider.optedOut.add(event.from);
      return;
    }
    if (firstWord === "HELP") {
      await this.send(
        event.from,
        "Santa Protocol: Secret Santa over text. Hosts: START, STATUS, REMIND, CANCEL. Players: WISHLIST, ASK, BOUGHT, LEAVE. Reply STOP to opt out."
      );
      return;
    }

    if (firstWord === "JOIN") {
      const code = upper.split(/\s+/)[1];
      if (code) return this.joinGame(event, code);
      return this.startGame(event);
    }

    const game = this.byPhone.get(event.from);
    if (!game) {
      await this.send(
        event.from,
        "Hi! Text JOIN to start a Secret Santa, or JOIN followed by a friend's 4-letter code."
      );
      return;
    }

    if (firstWord === "LEAVE") return this.leaveGame(event, game);
    if (firstWord === "CANCEL" && game.players.get(event.from)?.isHost) return this.cancelGame(game);
    if (firstWord === "STATUS") return this.sendStatus(event, game);
    if (firstWord === "WISHLIST") {
      const player = game.players.get(event.from);
      player?.wishlist.push(text.slice(8).trim());
      return this.send(event.from, "Added to your wishlist. Only your Santa will see it.");
    }
    if (firstWord === "BOUGHT") {
      const player = game.players.get(event.from);
      if (player) player.bought = true;
      return this.send(event.from, "Marked as bought ✅ — one less thing to worry about.");
    }

    // Poll votes arrive as bare numbers in the group thread.
    if (game.state === "POLLING" && /^[1-3]$/.test(text)) return this.recordVote(event, game);

    await this.send(event.from, "Sorry, I didn't catch that. Text HELP for what you can do here.");
  }

  private async startGame(event: InboundEvent): Promise<void> {
    if (this.byPhone.has(event.from)) {
      await this.send(event.from, "You're already in a game! Text STATUS to see how it's going.");
      return;
    }
    const code = this.nextCode();
    const game: Game = {
      code,
      state: "OPEN",
      players: new Map(),
      groupId: null,
      budget: null,
      transitions: [{ from: null, to: "OPEN", at: Date.now() }]
    };
    game.players.set(event.from, {
      phone: event.from,
      name: `Player${game.players.size + 1}`,
      isHost: true,
      vote: null,
      wishlist: [],
      bought: false,
      match: null
    });
    this.games.set(code, game);
    this.byPhone.set(event.from, game);
    await this.send(
      event.from,
      `Welcome to Santa Protocol — Secret Santa over text. Reply STOP to opt out.\nYour game code is ${code}. Friends join by texting JOIN ${code}.`
    );
  }

  private async joinGame(event: InboundEvent, code: string): Promise<void> {
    const game = this.games.get(code);
    if (!game || game.state !== "OPEN") {
      await this.send(event.from, `Hmm, I can't find an open game with code ${code}. Check the code and try again.`);
      return;
    }
    if (game.players.has(event.from)) return;
    game.players.set(event.from, {
      phone: event.from,
      name: `Player${game.players.size + 1}`,
      isHost: false,
      vote: null,
      wishlist: [],
      bought: false,
      match: null
    });
    this.byPhone.set(event.from, game);
    await this.send(event.from, `You're in! Game ${code}. Once everyone's joined, the group picks a budget.`);

    // Auto-start: the moment the third player joins, create the group and
    // send the budget poll in the same step — no waiting on a cron tick.
    if (game.players.size >= MIN_PLAYERS && game.state === "OPEN") {
      await this.advanceToPolling(game);
    }
  }

  private async advanceToPolling(game: Game): Promise<void> {
    // Idempotency guard: checked and flipped synchronously before any await,
    // so concurrent joins can't double-create the group or double-send the poll.
    if (game.state !== "OPEN") return;
    this.transition(game, "GROUPED");
    const members = [...game.players.keys()];
    const group = await this.provider.createGroup(`Santa · ${game.code}`, members);
    game.groupId = group.id;
    this.transition(game, "POLLING");
    await this.provider.sendPoll(group.id, "What budget works for everyone? Reply 1, 2 or 3.", ["$10", "$20", "$30"]);
  }

  private async recordVote(event: InboundEvent, game: Game): Promise<void> {
    const player = game.players.get(event.from);
    if (!player || player.vote) return;
    player.vote = ["$10", "$20", "$30"][Number(event.text.trim()) - 1];
    await this.send(event.from, `Vote counted: ${player.vote}.`);

    // Close the poll the instant everyone has voted — no deadline needed.
    if ([...game.players.values()].every((p) => p.vote)) {
      const votes = [...game.players.values()].map((p) => p.vote as string);
      game.budget = votes.sort()[Math.floor(votes.length / 2)];
      this.transition(game, "LOCKED");
      if (game.groupId) await this.provider.sendGroup(game.groupId, `Budget locked at ${game.budget}. Drawing names…`);
      await this.drawAndMatch(game);
    }
  }

  private async drawAndMatch(game: Game): Promise<void> {
    const phones = [...game.players.keys()];
    const shuffled = this.derange(phones);
    phones.forEach((phone, i) => {
      const player = game.players.get(phone);
      if (player) player.match = shuffled[i];
    });
    this.transition(game, "MATCHED");
    for (const player of game.players.values()) {
      const giftee = game.players.get(player.match as Phone);
      await this.send(
        player.phone,
        `You're the Secret Santa for ${giftee?.name ?? "your giftee"}! Budget ${game.budget}. Text WISHLIST ideas anytime, and BOUGHT when you've got it.`
      );
    }
    this.transition(game, "REMINDING");
  }

  private async leaveGame(event: InboundEvent, game: Game): Promise<void> {
    if (game.state === "LOCKED" || game.state === "MATCHED" || game.state === "REMINDING") {
      await this.send(event.from, "Names are already drawn — someone is counting on you! Text the host if there's a problem.");
      return;
    }
    game.players.delete(event.from);
    this.byPhone.delete(event.from);
    await this.send(event.from, "No problem — you're out of the game. Thanks for the heads-up!");
    // Fair re-draw: still open, so nothing to redo; a locked game never gets here.
  }

  private async cancelGame(game: Game): Promise<void> {
    this.transition(game, "CANCELLED");
    if (game.groupId) await this.provider.sendGroup(game.groupId, "The host cancelled this game. Thanks for playing along — maybe next time!");
  }

  private async sendStatus(event: InboundEvent, game: Game): Promise<void> {
    const voted = [...game.players.values()].filter((p) => p.vote).length;
    await this.send(
      event.from,
      `Game ${game.code}: ${game.state}. ${game.players.size} players joined, ${voted} votes in.`
    );
  }

  /** Deterministic derangement: a rotation is always a valid no-self-match draw. */
  private derange(phones: Phone[]): Phone[] {
    return phones.map((_, i) => phones[(i + 1) % phones.length]);
  }

  private transition(game: Game, to: GameState): void {
    game.transitions.push({ from: game.state, to, at: Date.now() });
    game.state = to;
  }

  private async send(to: Phone, text: string): Promise<void> {
    if (this.suppressed.has(to)) return;
    await this.provider.sendDirect(to, text);
  }

  private nextCode(): string {
    // Deterministic, collision-free codes keep tests reproducible:
    // a base-23 encoding of the counter never repeats within a run.
    let n = ++this.codeCounter;
    let out = "";
    for (let i = 0; i < 4; i++) {
      out = CODE_ALPHABET[n % CODE_ALPHABET.length] + out;
      n = Math.floor(n / CODE_ALPHABET.length);
    }
    return out;
  }
}
