/**
 * Integration-test scaffolding: a full game driven end to end through the
 * isolated fake messaging provider.
 *
 * Today these tests drive the in-memory harness (see harness.ts). Once the
 * real webhook handler and `lib/messaging` adapters land, rewire `inject()`
 * to call the actual webhook entrypoint — the scenarios, sequencing and
 * assertions all stay the same.
 */

import { describe, expect, it, beforeEach } from "vitest";
import { FakeProvider } from "./fake-provider";
import { GameHarness } from "./harness";

const HOST = "+15550000001";
const players = ["+15550000002", "+15550000003", "+15550000004", "+15550000005"];

function setup() {
  const provider = new FakeProvider();
  const harness = new GameHarness(provider);
  const inject = (from: string, text: string, groupId?: string) =>
    provider.inject({ from, text, groupId }, (event) => harness.handleWebhook(event));
  return { provider, harness, inject };
}

describe("full game flow", () => {
  let provider: FakeProvider;
  let harness: GameHarness;
  let inject: (from: string, text: string, groupId?: string) => Promise<{ duplicate: boolean }>;

  beforeEach(() => {
    ({ provider, harness, inject } = setup());
  });

  it("runs JOIN through 5 players, poll, lock, match and DONE-path", async () => {
    await inject(HOST, "JOIN");
    const game = [...harness.games.values()][0];
    expect(game.state).toBe("OPEN");

    // Host gets the code plus the required first-message disclosure.
    const welcome = provider.messagesTo(HOST)[0].text;
    expect(welcome).toContain(game.code);
    expect(welcome).toContain("STOP");

    for (const phone of players) {
      await inject(phone, `JOIN ${game.code}`);
    }

    // Auto-start: group created and budget poll sent the moment player 3 joined,
    // with no manual tick involved.
    expect(game.groupId).not.toBeNull();
    expect(game.state).toBe("POLLING");
    const poll = provider.sent.find((m) => m.kind === "poll");
    expect(poll).toBeDefined();
    expect(poll?.options).toEqual(["$10", "$20", "$30"]);

    for (const phone of [HOST, ...players]) {
      await inject(phone, "2", game.groupId ?? undefined);
    }

    // Poll closes the instant the last vote lands.
    expect(game.state).toBe("REMINDING");
    expect(game.budget).toBe("$20");

    // Everyone got exactly one private match, nobody has themselves.
    const matches = [...game.players.values()].map((p) => p.match);
    for (const player of game.players.values()) {
      expect(player.match).not.toBeNull();
      expect(player.match).not.toBe(player.phone);
    }
    expect(new Set(matches).size).toBe(game.players.size); // everyone receives exactly once

    // Wishlist and bought commands work after the draw.
    await inject(HOST, "WISHLIST size M, loves vinyl");
    await inject(HOST, "BOUGHT");
    expect(game.players.get(HOST)?.wishlist).toEqual(["size M, loves vinyl"]);
    expect(game.players.get(HOST)?.bought).toBe(true);
  });

  it("auto-starts without any manual tick even if a player joins slowly", async () => {
    await inject(HOST, "JOIN");
    const game = [...harness.games.values()][0];
    // Only two players — still open, no stall later because the trigger is the join itself.
    await inject(players[0], `JOIN ${game.code}`);
    expect(game.state).toBe("OPEN");
    expect(game.groupId).toBeNull();
    await inject(players[1], `JOIN ${game.code}`);
    // Third player joined: poll already out, no cron involved.
    expect(game.state).toBe("POLLING");
    expect(provider.sent.some((m) => m.kind === "poll")).toBe(true);
  });

  it("stray bare JOIN starts a game instead of silently doing nothing", async () => {
    await inject(HOST, "JOIN");
    const game = [...harness.games.values()][0];
    expect(game.players.get(HOST)?.isHost).toBe(true);
    // A one-player game stays OPEN and is visible for the 24h expiry sweep.
    expect(game.players.size).toBe(1);
    expect(game.state).toBe("OPEN");
  });

  it("JOIN with a bad code gets a helpful reply, not silence", async () => {
    await inject(players[0], "JOIN ZZZZ");
    const reply = provider.messagesTo(players[0]).at(-1)?.text;
    expect(reply).toMatch(/can't find an open game/);
  });

  it("STOP mid-game opts out globally and blocks all further messages", async () => {
    await inject(HOST, "JOIN");
    const game = [...harness.games.values()][0];
    for (const phone of players.slice(0, 3)) await inject(phone, `JOIN ${game.code}`);

    const before = provider.sent.length;
    await inject(players[0], "STOP");
    expect(provider.optedOut.has(players[0])).toBe(true);

    // Provider-level guard: anything attempted to an opted-out phone throws.
    await expect(provider.sendDirect(players[0], "ping")).rejects.toThrow(/opted out/);
    // The only added message was the one-time confirmation.
    expect(provider.messagesTo(players[0]).at(-1)?.text).toMatch(/opted out/);
    expect(provider.sent.length).toBe(before + 1);

    // Further texts from the player are ignored entirely.
    const count = provider.sent.length;
    await inject(players[0], "1", game.groupId ?? undefined);
    expect(provider.sent.length).toBe(count);
  });

  it("START opts back in", async () => {
    await inject(players[0], "STOP");
    await inject(players[0], "START");
    expect(provider.optedOut.has(players[0])).toBe(false);
    expect(provider.messagesTo(players[0]).at(-1)?.text).toMatch(/opted in/);
  });

  it("DELETE ME erases the player and confirms once", async () => {
    await inject(HOST, "JOIN");
    const game = [...harness.games.values()][0];
    await inject(players[0], `JOIN ${game.code}`);
    await inject(players[0], "DELETE ME");
    expect(game.players.has(players[0])).toBe(false);
    expect(provider.messagesTo(players[0]).at(-1)?.text).toMatch(/erased/);
  });

  it("a player can leave before the lock", async () => {
    await inject(HOST, "JOIN");
    const game = [...harness.games.values()][0];
    await inject(players[0], `JOIN ${game.code}`);
    await inject(players[0], "LEAVE");
    expect(game.players.has(players[0])).toBe(false);
  });

  it("a player cannot leave after the draw", async () => {
    await inject(HOST, "JOIN");
    const game = [...harness.games.values()][0];
    for (const phone of players.slice(0, 2)) await inject(phone, `JOIN ${game.code}`);
    for (const phone of [HOST, ...players.slice(0, 2)]) {
      await inject(phone, "1", game.groupId ?? undefined);
    }
    await inject(players[0], "LEAVE");
    expect(game.players.has(players[0])).toBe(true);
    expect(provider.messagesTo(players[0]).at(-1)?.text).toMatch(/already drawn/);
  });

  it("duplicate webhook deliveries are processed exactly once", async () => {
    await inject(HOST, "JOIN");
    const game = [...harness.games.values()][0];
    // Re-deliver the same event object: the second must be dropped as a duplicate.
    const event = provider.parseInbound({ from: players[0], text: `JOIN ${game.code}` });
    const first = await harness.handleWebhook(event);
    const second = await harness.handleWebhook(event);
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(game.players.size).toBe(2); // joined exactly once
  });

  it("two simultaneous joins don't double-count or double-start", async () => {
    await inject(HOST, "JOIN");
    const game = [...harness.games.values()][0];
    await Promise.all([
      inject(players[0], `JOIN ${game.code}`),
      inject(players[1], `JOIN ${game.code}`),
      inject(players[2], `JOIN ${game.code}`)
    ]);
    expect(game.players.size).toBe(4);
    // Exactly one group and one poll even under concurrent advancement.
    expect(harness.games.size).toBe(1);
    expect(provider.sent.filter((m) => m.kind === "poll")).toHaveLength(1);
    expect(game.transitions.filter((t) => t.to === "POLLING")).toHaveLength(1);
  });

  it("HELP answers with commands in plain language", async () => {
    await inject(players[0], "HELP");
    const reply = provider.messagesTo(players[0]).at(-1)?.text ?? "";
    expect(reply).toContain("STOP");
    expect(reply).toMatch(/START|STATUS/);
  });
});
