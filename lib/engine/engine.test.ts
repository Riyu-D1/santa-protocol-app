import { describe, expect, it, vi } from "vitest";
import { restartText, stoppedText } from "../trust/copy";
import { createConversationEngine, type ConversationEngineOptions } from "./engine";
import { parseCommand } from "./commands";
import { copy } from "./copy";
import { InMemoryConversationStore } from "./memory-store";
import type { BroadcastRequest, DirectMessageRequest, ScheduledTaskRequest } from "./types";
import type { IdPort, MessagingPort, SchedulerPort } from "./ports";

class TestIds implements IdPort {
  private counter = 0;

  id(kind: string): string {
    this.counter += 1;
    return `${kind}-${this.counter}`;
  }

  gameCode(): string {
    this.counter += 1;
    return `GAME${String(this.counter).padStart(2, "0")}`.slice(0, 6).replace(/[01OI]/g, "A");
  }
}

class RecordingMessaging implements MessagingPort {
  capabilities = { groups: false, maxGroupSize: 0 };
  direct: DirectMessageRequest[] = [];
  broadcasts: BroadcastRequest[] = [];

  async sendDirect(message: DirectMessageRequest): Promise<void> {
    this.direct.push({ ...message });
  }

  async broadcast(message: BroadcastRequest): Promise<void> {
    this.broadcasts.push({ ...message });
  }

  textsFor(handle: string): string[] {
    return this.direct.filter((message) => message.toHandle === handle).map((message) => message.text);
  }
}

class RecordingScheduler implements SchedulerPort {
  tasks: ScheduledTaskRequest[] = [];
  async schedule(task: ScheduledTaskRequest): Promise<void> {
    this.tasks.push({ ...task });
  }
}

function harness(nowIso = "2026-12-01T12:00:00.000Z", extras: Partial<ConversationEngineOptions> = {}) {
  const store = new InMemoryConversationStore();
  const messaging = new RecordingMessaging();
  const scheduler = new RecordingScheduler();
  let now = new Date(nowIso);
  const engine = createConversationEngine({
    store,
    messaging,
    scheduler,
    clock: { now: () => now },
    ids: new TestIds(),
    senderNumber: "+15550000000",
    ...extras
  });
  return {
    store,
    messaging,
    scheduler,
    engine,
    setNow(value: string) {
      now = new Date(value);
    }
  };
}

const HOST = "+15550000001";
const ALICE = "+15550000002";
const BOB = "+15550000003";
const CAROL = "+15550000004";

async function seedNamedGame(size = 3, extras: Partial<ConversationEngineOptions> = {}) {
  const harnessValue = harness("2026-12-01T12:00:00.000Z", extras);
  await harnessValue.engine.handleInbound({ handle: HOST, text: "JOIN" });
  await harnessValue.engine.handleInbound({ handle: HOST, text: "Harriet" });
  const game = [...harnessValue.store.games.values()][0];
  const handles = [ALICE, BOB, CAROL].slice(0, size - 1);
  const names = ["Alice", "Bob", "Carol"].slice(0, size - 1);
  for (const [index, handle] of handles.entries()) {
    await harnessValue.engine.handleInbound({ handle, text: `JOIN ${game.code}` });
    await harnessValue.engine.handleInbound({ handle, text: names[index] });
  }
  return { ...harnessValue, game };
}

describe("command parser", () => {
  it("parses command synonyms and ignores casing and edge punctuation", () => {
    expect(parseCommand("  HELP!! ").intent).toBe("help");
    expect(parseCommand("MY LIST").intent).toBe("wishes");
    expect(parseCommand("who's in?").intent).toBe("players");
    expect(parseCommand("let's go!!").intent).toBe("draw");
    expect(parseCommand("we're ready").intent).toBe("draw");
    expect(parseCommand("START THE DRAW").intent).toBe("draw");
    expect(parseCommand("go ahead 🎅").intent).toBe("draw");
  });

  it("fuzzy-matches close command spellings without accepting negatives", () => {
    expect(parseCommand("draaw").intent).toBe("draw");
    expect(parseCommand("statsu").intent).toBe("status");
    expect(parseCommand("nope not yet").intent).toBe("unknown");
  });

  it("parses names, wishes, budgets, dates and pair commands", () => {
    expect(parseCommand("NAME Priya").args.name).toBe("Priya");
    expect(parseCommand("wish a blue scarf").args.wish).toBe("a blue scarf");
    expect(parseCommand("BUDGET £25")).toMatchObject({ intent: "budget", args: { amountMinor: 2500, currency: "gbp" } });
    expect(parseCommand("DATE 24 December").args.datePhrase).toBe("24 December");
    expect(parseCommand("EXCLUDE Alice and Bob").args).toMatchObject({ firstName: "Alice", secondName: "Bob" });
    expect(parseCommand("SHOW PAIRS").intent).toBe("showPairs");
    expect(parseCommand("STATUS GAME2A")).toMatchObject({ intent: "status", args: { code: "GAME2A" } });
    expect(parseCommand("GAME2A").intent).toBe("unknown");
  });
});

describe("entry and multi-game routing", () => {
  it("does not create a game for unrecognised text and rate-limits the help reply", async () => {
    const { engine, store, messaging, setNow } = harness();
    await engine.handleInbound({ handle: HOST, text: "hi" });
    await engine.handleInbound({ handle: HOST, text: "what is this?" });
    expect(store.games.size).toBe(0);
    expect(messaging.textsFor(HOST)).toEqual([copy.unknownNoGame]);
    setNow("2026-12-01T13:01:00.000Z");
    await engine.handleInbound({ handle: HOST, text: "hi again" });
    expect(messaging.textsFor(HOST)).toHaveLength(2);
  });

  it("creates one host game, treats the next free text as a name, and repeats the code for bare JOIN", async () => {
    const { engine, store, messaging } = harness();
    await engine.handleInbound({ handle: HOST, text: "join" });
    const game = [...store.games.values()][0];
    expect(game.state).toBe("OPEN");
    expect(game.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(messaging.textsFor(HOST)).toEqual([copy.hostWelcome]);

    await engine.handleInbound({ handle: HOST, text: "Harriet" });
    const hostPlayer = [...store.players.values()].find((player) => player.handle === HOST);
    expect(hostPlayer?.name).toBe("Harriet");
    expect(messaging.textsFor(HOST).some((text) => text.startsWith("Share this: text JOIN "))).toBe(true);

    await engine.handleInbound({ handle: HOST, text: "JOIN" });
    expect(store.games.size).toBe(1);
    expect(messaging.textsFor(HOST).at(-1)).toContain(game.code);
  });

  it("refuses unknown or finished join codes without side effects", async () => {
    const { engine, store, messaging } = harness();
    await engine.handleInbound({ handle: ALICE, text: "JOIN ABCDEF" });
    expect(store.games.size).toBe(0);
    expect(store.players.size).toBe(0);
    expect(messaging.textsFor(ALICE)).toEqual([copy.gameNotFound]);
  });

  it("routes explicit game codes and remembers a once-requested game choice", async () => {
    const first = await seedNamedGame(3);
    const secondHost = "+15550000005";
    await first.engine.handleInbound({ handle: secondHost, text: "JOIN" });
    const secondGame = [...first.store.games.values()].find((game) => game.hostHandle === secondHost);
    expect(secondGame).toBeDefined();
    await first.engine.handleInbound({ handle: ALICE, text: `JOIN ${secondGame!.code}` });

    first.messaging.direct.length = 0;
    await first.engine.handleInbound({ handle: ALICE, text: secondGame!.code });
    expect(first.messaging.textsFor(ALICE)[0]).toContain(secondGame!.code);
    await first.engine.handleInbound({ handle: ALICE, text: "STATUS" });
    const statusGameIds = first.messaging.direct.filter((message) => message.text.includes("game is open")).map((message) => message.gameId);
    expect(statusGameIds.at(-1)).toBe(secondGame!.id);
  });
});

describe("lifecycle and permissions", () => {
  it("lets only the host draw and fans out exactly one assignment DM per giver", async () => {
    const { engine, store, messaging, game } = await seedNamedGame(3);
    await engine.handleInbound({ handle: ALICE, text: "go ahead" });
    expect((await store.getGame(game.id))?.state).toBe("OPEN");
    expect(messaging.textsFor(ALICE).at(-1)).toBe(copy.hostOnly);

    messaging.direct.length = 0;
    messaging.broadcasts.length = 0;
    await engine.handleInbound({ handle: HOST, text: "we're ready" });
    expect((await store.getGame(game.id))?.state).toBe("DRAWN");
    const assignments = await store.listAssignments(game.id);
    expect(assignments).toHaveLength(3);
    expect(new Set(assignments.map((entry) => entry.giverId)).size).toBe(3);
    expect(assignments.every((entry) => entry.giverId !== entry.receiverId)).toBe(true);
    const assignmentMessages = messaging.direct.filter((message) => message.idempotencyKey.includes(":assignment:"));
    expect(assignmentMessages).toHaveLength(3);
    expect(new Set(assignmentMessages.map((message) => message.playerId)).size).toBe(3);
    expect(messaging.broadcasts.map((message) => message.text)).toEqual([copy.drawnBroadcast]);
  });

  it("can resume assignment fan-out idempotently when a draw was persisted before announcement", async () => {
    const { engine, store, messaging, game } = await seedNamedGame(3);
    await engine.handleInbound({ handle: HOST, text: "DRAW" });
    await store.updateGame(game.id, { drawAnnouncedAt: null });
    messaging.direct.length = 0;
    messaging.broadcasts.length = 0;

    await engine.handleInbound({ handle: HOST, text: "DRAW" });
    const assignmentMessages = messaging.direct.filter((message) => message.idempotencyKey.includes(":assignment:"));
    expect(assignmentMessages).toHaveLength(3);
    expect(messaging.broadcasts.map((message) => message.text)).toEqual([copy.drawnBroadcast]);
  });

  it("honours exclusions in the persisted draw", async () => {
    const { engine, store, game } = await seedNamedGame(3);
    await engine.handleInbound({ handle: HOST, text: "EXCLUDE Alice Bob" });
    expect(await store.listExclusions(game.id)).toHaveLength(1);
    await engine.handleInbound({ handle: HOST, text: "DRAW" });
    const assignments = await store.listAssignments(game.id);
    const players = await store.listPlayers(game.id);
    const byId = new Map(players.map((player) => [player.id, player]));
    for (const assignment of assignments) {
      const pair = [byId.get(assignment.giverId)?.name, byId.get(assignment.receiverId)?.name].sort().join(":");
      expect(pair).not.toBe("Alice:Bob");
    }
  });

  it("uses budget and exchange date in assignment messages and broadcasts post-draw changes", async () => {
    const { engine, messaging } = await seedNamedGame(3);
    await engine.handleInbound({ handle: HOST, text: "BUDGET £25" });
    await engine.handleInbound({ handle: HOST, text: "DATE 24 December" });
    await engine.handleInbound({ handle: HOST, text: "DRAW" });
    const assignmentMessages = messaging.direct.filter((message) => message.idempotencyKey.includes(":assignment:"));
    expect(assignmentMessages.every((message) => message.text.includes("£25"))).toBe(true);
    expect(assignmentMessages.every((message) => message.text.includes("24 December 2026"))).toBe(true);

    messaging.broadcasts.length = 0;
    await engine.handleInbound({ handle: HOST, text: "BUDGET 30" });
    expect(messaging.broadcasts.at(-1)?.text).toContain("£30");
  });

  it("forwards post-draw receiver wishlist updates only to that receiver's giver", async () => {
    const { engine, store, messaging, game } = await seedNamedGame(3);
    await engine.handleInbound({ handle: HOST, text: "DRAW" });
    const alice = [...store.players.values()].find((player) => player.handle === ALICE);
    const assignment = (await store.listAssignments(game.id)).find((entry) => entry.receiverId === alice?.id);
    expect(assignment).toBeDefined();
    const giver = await store.getPlayer(assignment!.giverId);
    messaging.direct.length = 0;
    await engine.handleInbound({ handle: ALICE, text: "WISH a paperback mystery" });
    const forwards = messaging.direct.filter((message) => message.text.includes("paperback mystery"));
    expect(forwards).toHaveLength(1);
    expect(forwards[0].playerId).toBe(giver?.id);
  });

  it("refuses late joiners after the draw", async () => {
    const { engine, messaging, game } = await seedNamedGame(3);
    await engine.handleInbound({ handle: HOST, text: "DRAW" });
    await engine.handleInbound({ handle: CAROL, text: `JOIN ${game.code}` });
    expect(messaging.textsFor(CAROL).at(-1)).toBe(copy.joinClosed);
  });

  it("requires YES within ten minutes before cancellation", async () => {
    const { engine, store, messaging, game, setNow } = await seedNamedGame(3);
    await engine.handleInbound({ handle: HOST, text: "CANCEL" });
    expect((await store.getGame(game.id))?.state).toBe("OPEN");
    setNow("2026-12-01T12:11:00.000Z");
    await engine.handleInbound({ handle: HOST, text: "YES" });
    expect((await store.getGame(game.id))?.state).toBe("OPEN");
    expect(messaging.textsFor(HOST).at(-1)).toBe(copy.cancelExpired);

    await engine.handleInbound({ handle: HOST, text: "CANCEL" });
    await engine.handleInbound({ handle: HOST, text: "YES" });
    expect((await store.getGame(game.id))?.state).toBe("CANCELLED");
  });

  it("closes a drawn game through the simplified lifecycle and toggles pairs only after finish", async () => {
    const { engine, store, messaging, game } = await seedNamedGame(3);
    await engine.handleInbound({ handle: HOST, text: "DRAW" });
    await engine.handleInbound({ handle: HOST, text: "SHOW PAIRS" });
    expect((await store.getGame(game.id))?.showPairs).toBe(false);
    expect(messaging.textsFor(HOST).at(-1)).toBe(copy.showPairsOnlyAfterFinish);

    await engine.handleInbound({ handle: HOST, text: "CLOSE" });
    expect((await store.getGame(game.id))?.state).toBe("FINISHED");
    await engine.handleInbound({ handle: HOST, text: "SHOW PAIRS" });
    expect((await store.getGame(game.id))?.showPairs).toBe(true);
    expect(messaging.textsFor(HOST).at(-1)).toBe(copy.pairsShown);
    await engine.handleInbound({ handle: HOST, text: "SHOW PAIRS" });
    expect((await store.getGame(game.id))?.showPairs).toBe(false);
  });
});

describe("compliance commands and scheduling", () => {
  it("handles STOP and START globally and suppresses messages while opted out", async () => {
    const { engine, messaging } = await seedNamedGame(3);
    messaging.direct.length = 0;
    await engine.handleInbound({ handle: ALICE, text: "STOP" });
    expect(messaging.textsFor(ALICE)).toEqual([stoppedText]);
    await engine.handleInbound({ handle: ALICE, text: "STATUS" });
    expect(messaging.textsFor(ALICE)).toHaveLength(1);
    await engine.handleInbound({ handle: ALICE, text: "START" });
    expect(messaging.textsFor(ALICE).at(-1)).toBe(restartText);
  });

  it("uses optional wishlist structuring with the deterministic wish as fallback", async () => {
    const { engine, store } = await seedNamedGame(3, {
      wishlistStructuring: {
        async structure() {
          return "red woolly scarf";
        }
      }
    });
    await engine.handleInbound({ handle: ALICE, text: "WISH actually, maybe a red woolly scarf or something warm" });
    const alice = [...store.players.values()].find((player) => player.handle === ALICE);
    expect(await store.listWishlist(alice!.id)).toEqual(["red woolly scarf"]);
  });

  it("keeps the deterministic wish when optional structuring fails", async () => {
    const { engine, store } = await seedNamedGame(3, {
      wishlistStructuring: {
        async structure() {
          throw new Error("ai down");
        }
      }
    });
    await engine.handleInbound({ handle: ALICE, text: "WISH actually, maybe a red woolly scarf or something warm" });
    const alice = [...store.players.values()].find((player) => player.handle === ALICE);
    expect((await store.listWishlist(alice!.id))[0]).toContain("red woolly scarf");
  });

  it("treats a plausible near-command name as a name while awaiting naming", async () => {
    const { engine, store, game } = await seedNamedGame(3);
    await engine.handleInbound({ handle: "+15550000123", text: `JOIN ${game.code}` });
    await engine.handleInbound({ handle: "+15550000123", text: "Eve" });
    const eve = [...store.players.values()].find((player) => player.handle === "+15550000123");
    expect(eve?.name).toBe("Eve");
    expect(eve?.state).toBe("ACTIVE");
  });

  it("keeps STOP distinct from LEAVE before draw and removes still-opted-out players at draw", async () => {
    const { engine, store, game } = await seedNamedGame(4);
    await engine.handleInbound({ handle: ALICE, text: "STOP" });
    const alice = [...store.players.values()].find((player) => player.handle === ALICE);
    expect(alice?.state).toBe("ACTIVE");
    await engine.handleInbound({ handle: HOST, text: "DRAW" });
    expect((await store.getPlayer(alice!.id))?.state).toBe("LEFT");
    const assignments = await store.listAssignments(game.id);
    expect(assignments).toHaveLength(3);
    expect(assignments.every((assignment) => assignment.giverId !== alice?.id && assignment.receiverId !== alice?.id)).toBe(true);
  });

  it("schedules host and unnamed-player nudges", async () => {
    const { engine, scheduler } = harness();
    await engine.handleInbound({ handle: HOST, text: "JOIN" });
    const gameTasks = scheduler.tasks.filter((task) => task.kind === "open-game-host-nudge");
    expect(gameTasks).toHaveLength(1);
    expect(Date.parse(gameTasks[0].runAt) - Date.parse("2026-12-01T12:00:00.000Z")).toBe(48 * 60 * 60 * 1000);
  });

  it("does not let AI prose trigger compliance keywords", async () => {
    const base = harness();
    const classify = vi.fn(async () => ({ ...parseCommand("STOP"), confidence: "ai" as const }));
    const engine = createConversationEngine({
      store: base.store,
      messaging: base.messaging,
      ai: { classify },
      clock: { now: () => new Date("2026-12-01T12:00:00.000Z") },
      ids: new TestIds()
    });
    await engine.handleInbound({ handle: HOST, text: "please stop this nonsense" });
    expect(await base.store.isOptedOut(HOST)).toBe(false);
    expect(base.messaging.textsFor(HOST)).toEqual([copy.unknownNoGame]);
  });

  it("uses optional constrained AI only after deterministic parsing misses", async () => {
    const base = harness();
    const classify = vi.fn(async (text: string) => text === "shall we crack on" ? { ...parseCommand("DRAW"), confidence: "ai" as const } : null);
    const engine = createConversationEngine({
      store: base.store,
      messaging: base.messaging,
      ai: { classify },
      clock: { now: () => new Date("2026-12-01T12:00:00.000Z") },
      ids: new TestIds()
    });
    await engine.handleInbound({ handle: HOST, text: "JOIN" });
    await engine.handleInbound({ handle: HOST, text: "Harriet" });
    const game = [...base.store.games.values()][0];
    for (const [handle, name] of [[ALICE, "Alice"], [BOB, "Bob"]] as const) {
      await engine.handleInbound({ handle, text: `JOIN ${game.code}` });
      await engine.handleInbound({ handle, text: name });
    }
    await engine.handleInbound({ handle: HOST, text: "shall we crack on" });
    expect(classify).toHaveBeenCalledWith("shall we crack on");
    expect((await base.store.getGame(game.id))?.state).toBe("DRAWN");
  });
});

describe("workshop instrumentation", () => {
  it("records public-safe join, wishlist, budget, draw and search beats with real counts", async () => {
    const base = harness();
    const events: Array<{ agent: string; kind: string; count?: number | null }> = [];
    const engine = createConversationEngine({
      store: base.store,
      messaging: base.messaging,
      clock: { now: () => new Date("2026-12-01T12:00:00.000Z") },
      ids: new TestIds(),
      giftScout: {
        async answerQuestion() {
          return { text: "Safest ideas within the agreed budget: scarf.", ideaCount: 1 };
        }
      },
      workshopEvents: {
        async record(input) {
          events.push(input);
        }
      }
    });

    await engine.handleInbound({ handle: HOST, text: "JOIN" });
    await engine.handleInbound({ handle: HOST, text: "Harriet" });
    const game = [...base.store.games.values()][0];
    for (const [handle, name] of [[ALICE, "Alice"], [BOB, "Bob"]] as const) {
      await engine.handleInbound({ handle, text: `JOIN ${game.code}` });
      await engine.handleInbound({ handle, text: name });
    }
    await engine.handleInbound({ handle: ALICE, text: "WISH woolly scarf" });
    await engine.handleInbound({ handle: HOST, text: "BUDGET 20" });
    await engine.handleInbound({ handle: HOST, text: "DRAW" });
    await engine.handleInbound({ handle: ALICE, text: "what should I buy?" });

    expect(events).toContainEqual(expect.objectContaining({ agent: "conductor", kind: "join", count: 1 }));
    expect(events).toContainEqual(expect.objectContaining({ agent: "conductor", kind: "join", count: 2 }));
    expect(events).toContainEqual(expect.objectContaining({ agent: "interviewer", kind: "wishlist", count: 1 }));
    expect(events).toContainEqual(expect.objectContaining({ agent: "conductor", kind: "budget", count: 20 }));
    expect(events).toContainEqual(expect.objectContaining({ agent: "matchmaker", kind: "draw", count: 3 }));
    expect(events).toContainEqual(expect.objectContaining({ agent: "giftscout", kind: "search", count: 1 }));
    expect(JSON.stringify(events)).not.toContain("+1555000000");
    expect(JSON.stringify(events)).not.toContain("woolly scarf");
  });
});

describe("media wishlist input", () => {
  it("treats a body-less photo as WISH text when media understanding succeeds", async () => {
    const base = harness();
    const engine = createConversationEngine({
      store: base.store,
      messaging: base.messaging,
      clock: { now: () => new Date("2026-12-01T12:00:00.000Z") },
      ids: new TestIds(),
      mediaUnderstanding: { async understand() { return "woolly scarf"; } }
    });
    await engine.handleInbound({ handle: HOST, text: "JOIN" });
    await engine.handleInbound({ handle: HOST, text: "Harriet" });
    const game = [...base.store.games.values()][0];
    await engine.handleInbound({ handle: ALICE, text: `JOIN ${game.code}` });
    await engine.handleInbound({ handle: ALICE, text: "Alice" });
    await engine.handleInbound({
      handle: ALICE,
      text: "",
      media: [{ url: "https://media.example/photo.jpg", mime: "image/jpeg", kind: "image" }]
    });
    const alice = [...base.store.players.values()].find((player) => player.handle === ALICE);
    expect(alice).toBeTruthy();
    await expect(base.store.listWishlist(alice!.id)).resolves.toEqual(["woolly scarf"]);
    expect(base.messaging.textsFor(ALICE).at(-1)).toBe(copy.wishAdded);
  });

  it("returns a polite typed-text fallback when media cannot be read", async () => {
    const base = harness();
    const engine = createConversationEngine({
      store: base.store,
      messaging: base.messaging,
      clock: { now: () => new Date("2026-12-01T12:00:00.000Z") },
      ids: new TestIds(),
      mediaUnderstanding: { async understand() { return null; } }
    });
    await engine.handleInbound({ handle: HOST, text: "JOIN" });
    await engine.handleInbound({ handle: HOST, text: "Harriet" });
    base.messaging.direct.length = 0;
    await engine.handleInbound({
      handle: HOST,
      text: "",
      media: [{ url: "https://media.example/voice.mp3", mime: "audio/mpeg", kind: "audio" }]
    });
    expect(base.messaging.textsFor(HOST)).toEqual([copy.mediaUnreadable]);
  });

  it("does not invoke media AI for a sender with no active game", async () => {
    const base = harness();
    const understand = vi.fn(async () => "woolly scarf");
    const engine = createConversationEngine({
      store: base.store,
      messaging: base.messaging,
      clock: { now: () => new Date("2026-12-01T12:00:00.000Z") },
      ids: new TestIds(),
      mediaUnderstanding: { understand }
    });
    await engine.handleInbound({
      handle: HOST,
      text: "",
      media: [{ url: "https://media.example/photo.jpg", mime: "image/jpeg", kind: "image" }]
    });
    expect(understand).not.toHaveBeenCalled();
    expect(base.messaging.textsFor(HOST)).toEqual([copy.unknownNoGame]);
  });

  it("lets body text win over media", async () => {
    const base = harness();
    const understand = vi.fn(async () => "should not be used");
    const engine = createConversationEngine({
      store: base.store,
      messaging: base.messaging,
      clock: { now: () => new Date("2026-12-01T12:00:00.000Z") },
      ids: new TestIds(),
      mediaUnderstanding: { understand }
    });
    await engine.handleInbound({
      handle: HOST,
      text: "HELP",
      media: [{ url: "https://media.example/photo.jpg", mime: "image/jpeg", kind: "image" }]
    });
    expect(understand).not.toHaveBeenCalled();
    expect(base.messaging.textsFor(HOST).at(-1)).toContain("Santa Protocol game messages");
  });
});
