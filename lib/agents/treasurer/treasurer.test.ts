import { describe, expect, it, vi } from "vitest";
import { games as gameTable } from "../../db/games";
import { payments as paymentTable } from "../../db/payments";
import { players as playerTable } from "../../db/players";
import type { Game, OutboundIntent, Player } from "../../types";
import { TreasurerError } from "./errors";
import {
  markDemoPaid,
  onPaymentCanceled,
  onPaymentExpired,
  onPaymentSucceeded,
  reconcilePayments,
  remindPot,
  requestPot,
  type TreasurerDeps
} from "./index";
import type { CreateLinqPaymentRequestInput } from "./linq-payments";
import { MemoryDatabaseClient } from "./testing/memory-db";
import { TEST_MODE_PAYMENT_TEXT } from "./copy";
import { isMockPayment, toPaymentView } from "./view";

interface FixtureOptions {
  players?: number;
  budget?: number;
  cap?: number;
  currency?: string;
  state?: Game["state"];
  isDemo?: boolean;
  demoMode?: boolean;
  blockCards?: boolean;
  leaveLast?: boolean;
  withoutDm?: boolean;
}

interface Fixture {
  client: MemoryDatabaseClient;
  game: Game;
  players: Player[];
  sends: OutboundIntent[];
  created: CreateLinqPaymentRequestInput[];
  retrieved: string[];
  ready: string[];
  succeeded: string[];
  deps: Partial<TreasurerDeps>;
}

async function fixture(options: FixtureOptions = {}): Promise<Fixture> {
  const client = new MemoryDatabaseClient();
  const game = await gameTable.create(
    {
      code: "POT1",
      name: "MOCK pot",
      budget_minor: options.budget ?? 1000,
      currency: options.currency ?? "usd",
      state: options.state ?? "COLLECTING",
      is_demo: options.isDemo ?? false,
      rules_json: options.cap === undefined ? {} : { per_player_cap_minor: options.cap }
    },
    client
  );
  const count = options.players ?? 2;
  const players: Player[] = [];
  for (let index = 0; index < count; index += 1) {
    const last = index === count - 1;
    players.push(
      await playerTable.create(
        {
          game_id: game.id,
          handle: `+1555000000${index}`,
          display_name: `HandleMustNotLeak ${index}`,
          joined_via: "manual",
          dm_chat_id: options.withoutDm && last ? null : `chat-${index}`,
          state: options.leaveLast && last ? "LEFT" : "INTERVIEWED",
          created_at: `2026-01-01T00:00:0${index}.000Z`
        },
        client
      )
    );
  }

  const sends: OutboundIntent[] = [];
  const created: CreateLinqPaymentRequestInput[] = [];
  const retrieved: string[] = [];
  const ready: string[] = [];
  const succeeded: string[] = [];
  let sequence = 0;
  const deps: Partial<TreasurerDeps> = {
    client,
    demoMode: options.demoMode ?? false,
    now: () => new Date("2026-12-12T12:00:00.000Z"),
    send: async (intent) => {
      sends.push(intent);
      if (options.blockCards && intent.experience) return { status: "blocked" };
      return { status: "sent", messageId: `msg:${intent.idempotencyKey}` };
    },
    createPaymentRequest: async (input) => {
      created.push(input);
      sequence += 1;
      return {
        id: `linq-${sequence}`,
        amount: input.amountMinor,
        currency: "usd",
        checkout_url: `https://example.com/pay/${sequence}`,
        status: "requested"
      };
    },
    retrievePaymentRequest: async (id) => {
      retrieved.push(id);
      return {
        id,
        amount: 0,
        currency: "usd",
        checkout_url: "https://example.com/pay/reconcile",
        status: "requested"
      };
    },
    notifyConductor: async (event) => {
      if (event.type === "game.ready_to_reveal") ready.push(event.game_id);
      else succeeded.push(event.player_id);
    }
  };
  return { client, game, players, sends, created, retrieved, ready, succeeded, deps };
}

function textOf(intent: OutboundIntent): string {
  return intent.parts.map((part) => String(part.value ?? "")).join(" ");
}

describe("requestPot", () => {
  it("charges each active player under the cap and sends an agentpay card", async () => {
    const { game, players, sends, created, deps } = await fixture({ cap: 400 });
    const rows = await requestPot(game.id, deps);

    expect(created).toHaveLength(2);
    expect(rows.map((row) => row.amount_minor)).toEqual([400, 400]);
    expect(rows.reduce((sum, row) => sum + row.amount_minor, 0)).toBeLessThanOrEqual(game.budget_minor);
    expect(rows.every((row) => row.currency === "usd" && row.status === "requested")).toBe(true);
    expect(sends.filter((intent) => intent.experience?.name === "agentpay")).toHaveLength(2);
    const card = sends.find((intent) => intent.experience);
    expect(card?.experience).toEqual({
      name: "agentpay",
      action: "request_payment",
      params: { checkout_url: "https://example.com/pay/1" }
    });
    expect(card?.parts).toEqual([]);
    expect(textOf(sends[0]!).includes("https://")).toBe(false);
    expect(JSON.stringify(sends)).not.toContain("+1555");
    expect(JSON.stringify(sends)).not.toContain("HandleMustNotLeak");
    expect(rows[0]?.player_id).toBe(players[0]?.id);
    expect(rows[0]?.card_message_id).toBe(`msg:game:${game.id}:treasurer:pot-card:${players[0]?.id}`);
  });

  it("is idempotent for rows and sends", async () => {
    const { game, sends, created, deps } = await fixture();
    await requestPot(game.id, deps);
    await requestPot(game.id, deps);
    expect(created).toHaveLength(2);
    expect(sends).toHaveLength(4);
    expect(await paymentTable.countByGame(game.id, deps.client)).toBe(2);
  });

  it("sends the link part when the card is blocked", async () => {
    const { game, sends, deps } = await fixture({ players: 1, blockCards: true });
    const [row] = await requestPot(game.id, deps);
    const link = sends.find((intent) => intent.parts.some((part) => part.type === "link"));
    expect(link?.parts).toEqual([{ type: "link", value: "https://example.com/pay/1" }]);
    expect(row?.card_message_id).toContain("pot-link");
  });

  it("in demo mode never asks to pay: marks MOCK rows paid, sends the test notice once and moves on", async () => {
    const { game, players, sends, created, ready, succeeded, deps } = await fixture({
      players: 3,
      budget: 100,
      demoMode: true,
      currency: "gbp"
    });
    const createSpy = vi.fn(deps.createPaymentRequest!);
    deps.createPaymentRequest = createSpy;
    const rows = await requestPot(game.id, deps);
    expect(createSpy).not.toHaveBeenCalled();
    expect(created).toHaveLength(0);
    expect(rows.map((row) => row.amount_minor)).toEqual([34, 33, 33]);
    expect(rows.every(isMockPayment)).toBe(true);
    expect(rows.every((row) => row.status === "succeeded" && row.paid_at === "2026-12-12T12:00:00.000Z")).toBe(true);
    expect(rows.every((row) => row.checkout_url === null && row.currency === "gbp")).toBe(true);
    expect(sends.map(textOf)).toEqual([TEST_MODE_PAYMENT_TEXT, TEST_MODE_PAYMENT_TEXT, TEST_MODE_PAYMENT_TEXT]);
    expect(sends.map((intent) => intent.chatId)).toEqual(players.map((player) => player.dm_chat_id));
    expect(sends.some((intent) => intent.experience || intent.parts.some((part) => part.type === "link"))).toBe(false);
    expect(toPaymentView(rows[0]!)).toMatchObject({ label: "MOCK", demo_mode: true, money_moved: false });
    expect(succeeded).toEqual(players.map((player) => player.id));
    expect(ready).toEqual([game.id]);

    await requestPot(game.id, deps);
    expect(sends).toHaveLength(3);
    expect(created).toHaveLength(0);
    expect(ready).toEqual([game.id]);
    expect(await paymentTable.countByGame(game.id, deps.client)).toBe(3);
  });

  it("treats an is_demo game as demo even when DEMO_MODE is off", async () => {
    const { game, sends, created, ready, deps } = await fixture({ players: 2, isDemo: true });
    const rows = await requestPot(game.id, deps);
    expect(created).toHaveLength(0);
    expect(rows.every((row) => isMockPayment(row) && row.status === "succeeded")).toBe(true);
    expect(sends.map(textOf)).toEqual([TEST_MODE_PAYMENT_TEXT, TEST_MODE_PAYMENT_TEXT]);
    expect(ready).toEqual([game.id]);
  });

  it("outside demo mode still asks to pay and does not move on", async () => {
    const { game, sends, created, ready, deps } = await fixture({ players: 2 });
    const rows = await requestPot(game.id, deps);
    expect(created).toHaveLength(2);
    expect(rows.every((row) => !isMockPayment(row) && row.status === "requested" && row.checkout_url)).toBe(true);
    expect(sends.map(textOf)).not.toContain(TEST_MODE_PAYMENT_TEXT);
    expect(textOf(sends[0]!)).toContain("Tap the card to pay");
    expect(ready).toEqual([]);
  });

  it("refuses a non-usd game and a share below 50 when Linq would be called", async () => {
    const gbp = await fixture({ currency: "gbp", players: 1 });
    await expect(requestPot(gbp.game.id, gbp.deps)).rejects.toMatchObject({ code: "CURRENCY_NOT_USD" });
    expect(gbp.created).toHaveLength(0);

    const tiny = await fixture({ budget: 40, players: 1 });
    await expect(requestPot(tiny.game.id, tiny.deps)).rejects.toMatchObject({
      code: "AMOUNT_BELOW_LINQ_MINIMUM"
    });
    expect(await paymentTable.countByGame(tiny.game.id, tiny.deps.client)).toBe(0);
  });

  it("skips players who left and still records a player with no DM", async () => {
    const left = await fixture({ players: 3, leaveLast: true });
    const rows = await requestPot(left.game.id, left.deps);
    expect(rows).toHaveLength(2);
    expect(rows.some((row) => row.player_id === left.players[2]?.id)).toBe(false);

    const quiet = await fixture({ players: 1, withoutDm: true });
    const [row] = await requestPot(quiet.game.id, quiet.deps);
    expect(row?.status).toBe("requested");
    expect(row?.card_message_id).toBeNull();
    expect(quiet.sends).toHaveLength(0);
  });

  it("does not open a new charge once the budget is already allocated", async () => {
    const { client, game, created, deps } = await fixture({ players: 2, budget: 1000 });
    await requestPot(game.id, deps);
    await playerTable.create(
      {
        game_id: game.id,
        handle: "+15550000009",
        display_name: "HandleMustNotLeak late",
        joined_via: "manual",
        dm_chat_id: "chat-late",
        state: "INTERVIEWED",
        created_at: "2026-02-01T00:00:00.000Z"
      },
      client
    );
    const rows = await requestPot(game.id, deps);
    expect(created).toHaveLength(2);
    expect(rows.reduce((sum, row) => sum + row.amount_minor, 0)).toBe(1000);
    expect(rows.some((row) => row.amount_minor === 0 && row.status === "succeeded")).toBe(true);
  });

  it("rejects a revealed game", async () => {
    const { game, deps } = await fixture({ state: "REVEALED" });
    await expect(requestPot(game.id, deps)).rejects.toBeInstanceOf(TreasurerError);
  });
});

describe("payment state changes", () => {
  it("marks a real payment succeeded once and tells Conductor only when all are paid", async () => {
    const { game, players, ready, deps } = await fixture();
    const rows = await requestPot(game.id, deps);
    const first = rows[0];
    const second = rows[1];
    if (!first || !second || !players[0] || !players[1]) throw new Error("fixture missing players");

    await onPaymentSucceeded(
      { type: "payment.succeeded", game_id: game.id, player_id: players[0].id, payment_id: first.id },
      deps
    );
    expect(ready).toHaveLength(0);
    expect((await paymentTable.getById(first.id, deps.client))?.status).toBe("succeeded");

    await onPaymentSucceeded(
      { type: "payment.succeeded", game_id: game.id, player_id: players[0].id, payment_id: first.id },
      deps
    );
    expect((await paymentTable.getById(first.id, deps.client))?.paid_at).toBe("2026-12-12T12:00:00.000Z");
    expect(ready).toHaveLength(0);

    await onPaymentCanceled(
      { game_id: game.id, player_id: players[0].id, payment_id: first.id },
      deps
    );
    expect((await paymentTable.getById(first.id, deps.client))?.status).toBe("succeeded");

    await onPaymentSucceeded(
      { type: "payment.succeeded", game_id: game.id, player_id: players[1].id, payment_id: second.id },
      deps
    );
    expect(ready).toEqual([game.id]);
    await onPaymentSucceeded(
      { type: "payment.succeeded", game_id: game.id, player_id: players[1].id, payment_id: second.id },
      deps
    );
    expect(ready).toEqual([game.id]);
  });

  it("moves requested payments to canceled or expired and ignores a mismatched game", async () => {
    const { game, players, deps } = await fixture();
    const rows = await requestPot(game.id, deps);
    const first = rows[0];
    const second = rows[1];
    if (!first || !second || !players[0] || !players[1]) throw new Error("fixture missing players");

    await onPaymentExpired({ game_id: game.id, player_id: players[0].id, payment_id: first.id }, deps);
    expect((await paymentTable.getById(first.id, deps.client))?.status).toBe("expired");
    await onPaymentSucceeded(
      { type: "payment.succeeded", game_id: game.id, player_id: players[0].id, payment_id: first.id },
      deps
    );
    expect((await paymentTable.getById(first.id, deps.client))?.status).toBe("expired");

    await onPaymentCanceled(
      { game_id: "00000000-0000-4000-8000-000000000000", player_id: players[1].id, payment_id: second.id },
      deps
    );
    expect((await paymentTable.getById(second.id, deps.client))?.status).toBe("requested");
  });

  it("labels a demo mark-paid as MOCK and refuses to fake a real success", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const demo = await fixture({ players: 1, demoMode: true });
    const [row] = await requestPot(demo.game.id, demo.deps);
    if (!row || !demo.players[0]) throw new Error("fixture missing player");

    await onPaymentSucceeded(
      { type: "payment.succeeded", game_id: demo.game.id, player_id: demo.players[0].id, payment_id: row.id },
      demo.deps
    );
    expect((await paymentTable.getById(row.id, demo.deps.client))?.status).toBe("succeeded");

    const view = await markDemoPaid(row.id, demo.deps);
    expect(view).toMatchObject({ status: "succeeded", label: "MOCK", money_moved: false, demo_mode: true });
    expect(view.checkout_url).toBeNull();
    const logged = info.mock.calls.map((call) => JSON.stringify(call)).join("\n");
    expect(logged).toContain("MOCK");
    expect(logged).not.toContain("+1555");
    expect(demo.ready).toEqual([demo.game.id]);

    const real = await fixture({ players: 1 });
    const [realRow] = await requestPot(real.game.id, real.deps);
    if (!realRow) throw new Error("fixture missing payment");
    await expect(markDemoPaid(realRow.id, { ...real.deps, demoMode: true })).rejects.toMatchObject({
      code: "REFUSING_REAL_PAYMENT"
    });
    expect((await paymentTable.getById(realRow.id, real.deps.client))?.status).toBe("requested");
    info.mockRestore();
  });

  it("reconciles Linq status idempotently and does not fetch MOCK rows", async () => {
    const real = await fixture({ players: 1 });
    const [row] = await requestPot(real.game.id, real.deps);
    if (!row?.linq_payment_request_id) throw new Error("fixture missing linq id");
    real.deps.retrievePaymentRequest = async (id) => {
      real.retrieved.push(id);
      return {
        id,
        amount: row.amount_minor,
        currency: "usd",
        checkout_url: "https://example.com/pay/1",
        status: "succeeded",
        paid_at: "2026-12-12T15:00:00.000Z"
      };
    };
    const [view] = await reconcilePayments({ paymentId: row.id }, real.deps);
    expect(view).toMatchObject({ status: "succeeded", label: null, money_moved: true });
    expect((await paymentTable.getById(row.id, real.deps.client))?.paid_at).toBe("2026-12-12T15:00:00.000Z");
    await reconcilePayments({ gameId: real.game.id }, real.deps);
    expect(real.ready).toEqual([real.game.id]);

    const demo = await fixture({ players: 1, demoMode: true });
    const [mockRow] = await requestPot(demo.game.id, demo.deps);
    if (!mockRow) throw new Error("fixture missing mock payment");
    const [mockView] = await reconcilePayments({ paymentId: mockRow.id }, demo.deps);
    expect(demo.retrieved).toHaveLength(0);
    expect(mockView).toMatchObject({ status: "succeeded", label: "MOCK", money_moved: false });
  });

  it("does not apply a Linq payload whose amount disagrees", async () => {
    const { game, deps, retrieved } = await fixture({ players: 1 });
    const [row] = await requestPot(game.id, deps);
    if (!row) throw new Error("fixture missing payment");
    deps.retrievePaymentRequest = async (id) => {
      retrieved.push(id);
      return {
        id,
        amount: row.amount_minor + 1,
        currency: "usd",
        checkout_url: "https://example.com/pay/1",
        status: "succeeded"
      };
    };
    await expect(reconcilePayments({ paymentId: row.id }, deps)).rejects.toMatchObject({ code: "AMOUNT_MISMATCH" });
    expect((await paymentTable.getById(row.id, deps.client))?.status).toBe("requested");
  });

  it("sends at most one reminder", async () => {
    const { game, sends, deps } = await fixture({ players: 1 });
    await requestPot(game.id, deps);
    const before = sends.length;
    await remindPot(game.id, deps);
    await remindPot(game.id, deps);
    expect(sends).toHaveLength(before + 1);
    expect(textOf(sends.at(-1)!)).toContain("reminder");
    expect(sends.at(-1)?.idempotencyKey).toContain(":treasurer:pot-reminder:");
  });

  it("never reminds anyone to pay in demo mode", async () => {
    const { game, sends, deps } = await fixture({ players: 1, demoMode: true });
    await requestPot(game.id, deps);
    const before = sends.length;
    await remindPot(game.id, deps);
    expect(sends).toHaveLength(before);
  });
});
