import { z } from "zod";
import { isUniqueViolation } from "../../db/errors";
import { getDatabaseClient, type DatabaseClient } from "../../db/client";
import { games as gameTable } from "../../db/games";
import { payments as paymentTable } from "../../db/payments";
import { players as playerTable } from "../../db/players";
import { loadEnv } from "../../config/env";
import type {
  Game,
  OutboundIntent,
  OutboundSendResult,
  Payment,
  PaymentStatus,
  PaymentSucceededEvent,
  Player
} from "../../types";
import { LINQ_USD_MIN_MINOR, resolvePerPlayerCap, splitPot } from "./amounts";
import { TEST_MODE_PAYMENT_TEXT, potReminderText, potRequestText } from "./copy";
import { TreasurerError } from "./errors";
import {
  createLinqPaymentRequest,
  retrieveLinqPaymentRequest,
  type CreateLinqPaymentRequestInput,
  type LinqPaymentRequest
} from "./linq-payments";
import { notifyConductorStub, sendThroughOutbound } from "./stubs";
import { isMockPayment, mockPaymentRequestId, toPaymentView, type PaymentView } from "./view";
import { recordWorkshopEvent } from "../../workshop/record";

const remindersSent = new Set<string>();

export interface TreasurerDeps {
  client: DatabaseClient;
  now: () => Date;
  demoMode: boolean;
  send: (intent: OutboundIntent) => Promise<OutboundSendResult>;
  createPaymentRequest: (input: CreateLinqPaymentRequestInput) => Promise<LinqPaymentRequest>;
  retrievePaymentRequest: (linqPaymentRequestId: string) => Promise<LinqPaymentRequest>;
  notifyConductor: (event: { type: "game.ready_to_reveal"; game_id: string } | PaymentSucceededEvent) => Promise<void>;
}

export interface PaymentStatusEvent {
  type: "payment.succeeded" | "payment.canceled" | "payment.expired";
  game_id: string;
  player_id: string;
  payment_id: string;
}

async function resolveDeps(partial: Partial<TreasurerDeps> = {}): Promise<TreasurerDeps> {
  return {
    client: partial.client ?? getDatabaseClient(),
    now: partial.now ?? (() => new Date()),
    demoMode: partial.demoMode ?? loadEnv().DEMO_MODE,
    send: partial.send ?? sendThroughOutbound,
    createPaymentRequest: partial.createPaymentRequest ?? ((input) => createLinqPaymentRequest(input)),
    retrievePaymentRequest:
      partial.retrievePaymentRequest ?? ((linqPaymentRequestId) => retrieveLinqPaymentRequest(linqPaymentRequestId)),
    notifyConductor: partial.notifyConductor ?? notifyConductorStub
  };
}

function eligiblePlayers(rows: Player[]): Player[] {
  return rows
    .filter((player) => player.state !== "LEFT")
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

function potKey(gameId: string, purpose: string, playerId: string): string {
  return `game:${gameId}:treasurer:${purpose}:${playerId}`;
}

function demoRail(game: Game, deps: TreasurerDeps): boolean {
  return deps.demoMode || game.is_demo;
}

async function loadGame(gameId: string, deps: TreasurerDeps): Promise<Game> {
  const game = await gameTable.getById(gameId, deps.client);
  if (!game) throw new TreasurerError("GAME_NOT_FOUND", "Game not found");
  if (game.state === "REVEALED" || game.state === "CLOSED") {
    throw new TreasurerError("GAME_CLOSED", "Pot requests are closed for this game");
  }
  return game;
}

function normaliseCurrency(currency: string): string {
  const code = currency.toLowerCase();
  if (code.length !== 3) throw new TreasurerError("CURRENCY_INVALID", "Currency must be a 3-letter code");
  return code;
}

async function createPotRow(
  game: Game,
  player: Player,
  amountMinor: number,
  currency: string,
  demo: boolean,
  deps: TreasurerDeps,
  forceStatus?: "succeeded"
): Promise<Payment> {
  const zero = amountMinor === 0 || forceStatus === "succeeded";
  const linqId = demo ? mockPaymentRequestId(game.id, player.id) : null;
  const status: PaymentStatus = zero ? "succeeded" : "requested";
  try {
    return await paymentTable.create(
      {
        game_id: game.id,
        player_id: player.id,
        purpose: "pot",
        amount_minor: amountMinor,
        currency,
        linq_payment_request_id: linqId,
        checkout_url: null,
        status,
        card_message_id: null,
        paid_at: zero ? deps.now().toISOString() : null
      },
      deps.client
    );
  } catch (error) {
    if (!isUniqueViolation(error) || !linqId) throw error;
    const existing = await paymentTable.getByLinqPaymentRequestId(linqId, deps.client);
    if (!existing) throw error;
    return existing;
  }
}

async function createRealPotRow(
  game: Game,
  player: Player,
  amountMinor: number,
  deps: TreasurerDeps
): Promise<Payment> {
  const idempotencyKey = potKey(game.id, "pot", player.id);
  const remote = await deps.createPaymentRequest({
    amountMinor,
    gameId: game.id,
    playerId: player.id,
    idempotencyKey
  });
  if (remote.amount !== amountMinor || remote.currency.toLowerCase() !== "usd") {
    throw new TreasurerError("AMOUNT_MISMATCH", "Linq amount does not match the pot share");
  }
  try {
    return await paymentTable.create(
      {
        game_id: game.id,
        player_id: player.id,
        purpose: "pot",
        amount_minor: amountMinor,
        currency: "usd",
        linq_payment_request_id: remote.id,
        checkout_url: remote.checkout_url,
        status: "requested",
        card_message_id: null,
        paid_at: null
      },
      deps.client
    );
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await paymentTable.getByLinqPaymentRequestId(remote.id, deps.client);
    if (!existing) throw error;
    return existing;
  }
}

async function deliver(
  game: Game,
  player: Player,
  payment: Payment,
  demo: boolean,
  deps: TreasurerDeps
): Promise<Payment> {
  if (payment.amount_minor === 0 || payment.card_message_id || payment.status !== "requested") return payment;
  if (!player.dm_chat_id) {
    console.info("treasurer skipped pot delivery; player has no DM chat", {
      gameId: game.id,
      playerId: player.id
    });
    return payment;
  }

  const text = potRequestText(payment.amount_minor, payment.currency, demo);
  const textIntent: OutboundIntent = {
    gameId: game.id,
    chatId: player.dm_chat_id,
    parts: [{ type: "text", value: text }],
    idempotencyKey: potKey(game.id, "pot", player.id),
    agent: "treasurer"
  };
  const textResult = await deps.send(textIntent);
  if (textResult.status === "blocked") return payment;

  let messageId = textResult.messageId ?? textIntent.idempotencyKey;
  if (!demo && payment.checkout_url) {
    const cardIntent: OutboundIntent = {
      gameId: game.id,
      chatId: player.dm_chat_id,
      parts: [],
      experience: {
        name: "agentpay",
        action: "request_payment",
        params: { checkout_url: payment.checkout_url }
      },
      idempotencyKey: potKey(game.id, "pot-card", player.id),
      agent: "treasurer"
    };
    const cardResult = await deps.send(cardIntent);
    if (cardResult.status !== "blocked") {
      messageId = cardResult.messageId ?? cardIntent.idempotencyKey;
    } else {
      const linkIntent: OutboundIntent = {
        gameId: game.id,
        chatId: player.dm_chat_id,
        parts: [{ type: "link", value: payment.checkout_url }],
        idempotencyKey: potKey(game.id, "pot-link", player.id),
        agent: "treasurer"
      };
      const linkResult = await deps.send(linkIntent);
      if (linkResult.status === "blocked") return payment;
      messageId = linkResult.messageId ?? linkIntent.idempotencyKey;
    }
  }

  const updated = await paymentTable.update(payment.id, { card_message_id: messageId }, deps.client);
  return updated ?? payment;
}

async function notifyIfAllPaid(gameId: string, deps: TreasurerDeps): Promise<void> {
  const game = await gameTable.getById(gameId, deps.client);
  if (!game || game.state === "READY" || game.state === "REVEALED" || game.state === "CLOSED") return;
  const active = eligiblePlayers(await playerTable.listByGame(gameId, deps.client));
  const pot = (await paymentTable.listByGame(gameId, deps.client)).filter((row) => row.purpose === "pot");
  const byPlayer = new Map(pot.map((row) => [row.player_id, row]));
  const ready =
    active.length > 0 && active.every((player) => byPlayer.get(player.id)?.status === "succeeded");
  if (!ready) return;
  if (pot.some(isMockPayment)) {
    console.info("MOCK treasurer: all pot rows are paid in demo mode", {
      gameId,
      label: "MOCK",
      money_moved: false
    });
  }
  await deps.notifyConductor({ type: "game.ready_to_reveal", game_id: gameId });
}

function paidAtFor(next: PaymentStatus, remotePaidAt: string | null | undefined, now: Date): string | null {
  if (next !== "succeeded") return null;
  if (remotePaidAt && !Number.isNaN(Date.parse(remotePaidAt))) return new Date(remotePaidAt).toISOString();
  return now.toISOString();
}

async function applyTerminal(
  payment: Payment,
  next: Extract<PaymentStatus, "succeeded" | "canceled" | "expired">,
  source: "linq" | "demo",
  deps: TreasurerDeps,
  remotePaidAt?: string | null
): Promise<Payment> {
  if (source === "linq" && isMockPayment(payment)) {
    console.info("MOCK treasurer refused a real success on a demo payment", {
      paymentId: payment.id,
      gameId: payment.game_id,
      label: "MOCK",
      money_moved: false
    });
    return payment;
  }
  if (source === "demo") {
    if (!deps.demoMode) throw new TreasurerError("DEMO_MODE_REQUIRED", "Demo mode is off");
    if (!isMockPayment(payment)) {
      throw new TreasurerError("REFUSING_REAL_PAYMENT", "Refusing to mark a real payment paid");
    }
    if (payment.status !== "requested" && payment.status !== "succeeded") {
      throw new TreasurerError("PAYMENT_NOT_REQUESTED", "Demo mark paid only applies to a requested payment");
    }
  }
  if (payment.status === next) return payment;
  if (payment.status !== "requested") return payment;

  const updated = await paymentTable.update(
    payment.id,
    { status: next, paid_at: paidAtFor(next, remotePaidAt, deps.now()) },
    deps.client
  );
  if (!updated) throw new TreasurerError("PAYMENT_NOT_FOUND", "Payment not found");
  if (source === "demo" && next === "succeeded") {
    console.info("MOCK treasurer demo payment marked paid", {
      paymentId: updated.id,
      gameId: updated.game_id,
      label: "MOCK",
      money_moved: false
    });
  }
  if (next === "succeeded") {
    const paid = (await paymentTable.listByGame(updated.game_id, deps.client)).filter(
      (row) => row.purpose === "pot" && row.status === "succeeded"
    ).length;
    await recordWorkshopEvent({
      gameId: updated.game_id,
      agent: "treasurer",
      kind: "payment",
      count: Math.max(paid, 1),
      client: deps.client
    });
    await notifyIfAllPaid(updated.game_id, deps);
  }
  return updated;
}

async function findPayment(paymentId: string, deps: TreasurerDeps): Promise<Payment | null> {
  if (z.string().uuid().safeParse(paymentId).success) {
    const byId = await paymentTable.getById(paymentId, deps.client);
    if (byId) return byId;
  }
  return paymentTable.getByLinqPaymentRequestId(paymentId, deps.client);
}

async function applyEvent(
  event: Pick<PaymentStatusEvent, "game_id" | "player_id" | "payment_id">,
  next: Extract<PaymentStatus, "succeeded" | "canceled" | "expired">,
  partial?: Partial<TreasurerDeps>
): Promise<void> {
  const deps = await resolveDeps(partial);
  const payment = await findPayment(event.payment_id, deps);
  if (!payment) throw new TreasurerError("PAYMENT_NOT_FOUND", "Payment not found");
  if (payment.game_id !== event.game_id || payment.player_id !== event.player_id) return;
  await applyTerminal(payment, next, "linq", deps);
}

/**
 * Demo rail: never asks anyone to pay and never calls Linq. Each player's pot row is
 * stored as a MOCK record already marked succeeded, the player gets the test-mode
 * notice once, and the game carries on as if everyone had paid.
 */
async function requestDemoPot(
  game: Game,
  players: Player[],
  shares: number[],
  existing: Payment[],
  byPlayer: Map<string, Payment>,
  currency: string,
  deps: TreasurerDeps
): Promise<Payment[]> {
  let allocated = existing.reduce((sum, row) => sum + row.amount_minor, 0);
  const results: Payment[] = [];
  const newlyPaid: Payment[] = [];
  for (let index = 0; index < players.length; index += 1) {
    const player = players[index];
    if (!player) continue;
    let payment = byPlayer.get(player.id);
    if (!payment) {
      const share = shares[index] ?? 0;
      const amount = Math.max(0, Math.min(share, game.budget_minor - allocated));
      allocated += amount;
      payment = await createPotRow(game, player, amount, currency, true, deps, "succeeded");
      newlyPaid.push(payment);
    } else if (isMockPayment(payment) && payment.status === "requested") {
      payment =
        (await paymentTable.update(
          payment.id,
          { status: "succeeded", paid_at: deps.now().toISOString(), checkout_url: null },
          deps.client
        )) ?? payment;
      newlyPaid.push(payment);
    }
    results.push(await deliverTestNotice(game, player, payment, deps));
  }

  console.info("MOCK treasurer: demo pot marked paid without asking anyone to pay", {
    gameId: game.id,
    label: "MOCK",
    money_moved: false
  });
  await recordWorkshopEvent({
    gameId: game.id,
    agent: "treasurer",
    kind: "budget",
    count: results.length,
    client: deps.client
  });
  if (newlyPaid.length === 0) return results;
  const paid = results.filter((row) => row.status === "succeeded").length;
  if (paid > 0) {
    await recordWorkshopEvent({
      gameId: game.id,
      agent: "treasurer",
      kind: "payment",
      count: paid,
      client: deps.client
    });
  }
  // Same path a real success takes: Conductor marks each player PAID, then moves to READY and reveal.
  for (const row of newlyPaid) {
    await deps.notifyConductor({
      type: "payment.succeeded",
      game_id: game.id,
      player_id: row.player_id,
      payment_id: row.id
    });
  }
  await notifyIfAllPaid(game.id, deps);
  return results;
}

async function deliverTestNotice(
  game: Game,
  player: Player,
  payment: Payment,
  deps: TreasurerDeps
): Promise<Payment> {
  if (!isMockPayment(payment) || payment.card_message_id || !player.dm_chat_id) return payment;
  const intent: OutboundIntent = {
    gameId: game.id,
    chatId: player.dm_chat_id,
    parts: [{ type: "text", value: TEST_MODE_PAYMENT_TEXT }],
    idempotencyKey: potKey(game.id, "pot-test-mode", player.id),
    agent: "treasurer"
  };
  const result = await deps.send(intent);
  if (result.status === "blocked") return payment;
  const updated = await paymentTable.update(
    payment.id,
    { card_message_id: result.messageId ?? intent.idempotencyKey },
    deps.client
  );
  return updated ?? payment;
}

export async function requestPot(gameId: string, partial?: Partial<TreasurerDeps>): Promise<Payment[]> {
  const deps = await resolveDeps(partial);
  const game = await loadGame(gameId, deps);
  const currency = normaliseCurrency(game.currency);
  const players = eligiblePlayers(await playerTable.listByGame(gameId, deps.client));
  const cap = resolvePerPlayerCap(game.budget_minor, game.rules_json);
  const split = splitPot({
    budgetMinor: game.budget_minor,
    playerCount: players.length,
    perPlayerCapMinor: cap
  });
  const demo = demoRail(game, deps);
  if (!demo && currency !== "usd") {
    throw new TreasurerError("CURRENCY_NOT_USD", "Linq payment requests only support usd");
  }
  if (!demo) {
    for (const share of split.shares) {
      if (share > 0 && share < LINQ_USD_MIN_MINOR) {
        throw new TreasurerError(
          "AMOUNT_BELOW_LINQ_MINIMUM",
          "USD payment requests must be at least 50 minor units"
        );
      }
    }
  }

  const existing = (await paymentTable.listByGame(gameId, deps.client)).filter((row) => row.purpose === "pot");
  const byPlayer = new Map<string, Payment>();
  for (const row of existing) {
    const current = byPlayer.get(row.player_id);
    if (!current || row.created_at < current.created_at) byPlayer.set(row.player_id, row);
  }

  if (demo) return requestDemoPot(game, players, split.shares, existing, byPlayer, currency, deps);

  let allocated = existing.reduce((sum, row) => sum + row.amount_minor, 0);
  let createdZero = false;
  const results: Payment[] = [];
  for (let index = 0; index < players.length; index += 1) {
    const player = players[index];
    if (!player) continue;
    const current = byPlayer.get(player.id);
    if (current) {
      results.push(await deliver(game, player, current, demo || isMockPayment(current), deps));
      continue;
    }
    const share = split.shares[index] ?? 0;
    const amount = Math.max(0, Math.min(share, game.budget_minor - allocated));
    allocated += amount;
    const created =
      demo || amount === 0
        ? await createPotRow(game, player, amount, currency, demo, deps)
        : await createRealPotRow(game, player, amount, deps);
    if (created.amount_minor === 0 && created.status === "succeeded") createdZero = true;
    results.push(await deliver(game, player, created, demo || isMockPayment(created), deps));
  }
  if (createdZero) await notifyIfAllPaid(gameId, deps);
  await recordWorkshopEvent({
    gameId,
    agent: "treasurer",
    kind: "budget",
    count: results.length,
    client: deps.client
  });
  return results;
}

export async function remindPot(gameId: string, partial?: Partial<TreasurerDeps>): Promise<void> {
  const deps = await resolveDeps(partial);
  const game = await gameTable.getById(gameId, deps.client);
  if (!game) throw new TreasurerError("GAME_NOT_FOUND", "Game not found");
  const demo = demoRail(game, deps);
  const pot = (await paymentTable.listByGame(gameId, deps.client)).filter(
    (row) => row.purpose === "pot" && row.status === "requested" && row.card_message_id
  );
  const players = new Map(
    (await playerTable.listByGame(gameId, deps.client)).map((player) => [player.id, player])
  );
  for (const payment of pot) {
    const player = players.get(payment.player_id);
    if (!player?.dm_chat_id || player.state === "LEFT") continue;
    const idempotencyKey = potKey(gameId, "pot-reminder", player.id);
    if (remindersSent.has(idempotencyKey)) continue;
    const result = await deps.send({
      gameId,
      chatId: player.dm_chat_id,
      parts: [{ type: "text", value: potReminderText(demo || isMockPayment(payment)) }],
      idempotencyKey,
      agent: "treasurer"
    });
    if (result.status !== "blocked") remindersSent.add(idempotencyKey);
  }
}

export async function onPaymentSucceeded(
  event: PaymentSucceededEvent,
  partial?: Partial<TreasurerDeps>
): Promise<void> {
  await applyEvent(event, "succeeded", partial);
}

export async function onPaymentCanceled(
  event: Omit<PaymentStatusEvent, "type">,
  partial?: Partial<TreasurerDeps>
): Promise<void> {
  await applyEvent(event, "canceled", partial);
}

export async function onPaymentExpired(
  event: Omit<PaymentStatusEvent, "type">,
  partial?: Partial<TreasurerDeps>
): Promise<void> {
  await applyEvent(event, "expired", partial);
}

export async function onPaymentStatus(
  event: PaymentStatusEvent,
  partial?: Partial<TreasurerDeps>
): Promise<void> {
  if (event.type === "payment.succeeded") await applyEvent(event, "succeeded", partial);
  if (event.type === "payment.canceled") await applyEvent(event, "canceled", partial);
  if (event.type === "payment.expired") await applyEvent(event, "expired", partial);
}

export async function markDemoPaid(paymentId: string, partial?: Partial<TreasurerDeps>): Promise<PaymentView> {
  const deps = await resolveDeps(partial);
  const payment = await findPayment(paymentId, deps);
  if (!payment) throw new TreasurerError("PAYMENT_NOT_FOUND", "Payment not found");
  const updated = await applyTerminal(payment, "succeeded", "demo", deps);
  return toPaymentView(updated);
}

export async function reconcilePayments(
  input: { paymentId?: string; gameId?: string },
  partial?: Partial<TreasurerDeps>
): Promise<PaymentView[]> {
  const deps = await resolveDeps(partial);
  if (!input.paymentId && !input.gameId) {
    throw new TreasurerError("RECONCILE_TARGET_REQUIRED", "paymentId or gameId is required");
  }

  let targets: Payment[] = [];
  if (input.paymentId) {
    const payment = await findPayment(input.paymentId, deps);
    if (!payment) throw new TreasurerError("PAYMENT_NOT_FOUND", "Payment not found");
    if (input.gameId && payment.game_id !== input.gameId) {
      throw new TreasurerError("PAYMENT_MISMATCH", "Payment does not belong to that game");
    }
    targets = [payment];
  } else if (input.gameId) {
    targets = (await paymentTable.listByGame(input.gameId, deps.client)).filter((row) => row.purpose === "pot");
  }

  const views: PaymentView[] = [];
  for (const payment of targets) {
    if (isMockPayment(payment) || !payment.linq_payment_request_id) {
      if (isMockPayment(payment)) {
        console.info("MOCK treasurer reconcile skipped Linq for a demo payment", {
          paymentId: payment.id,
          gameId: payment.game_id,
          label: "MOCK",
          money_moved: false
        });
      }
      views.push(toPaymentView(payment));
      continue;
    }
    const remote = await deps.retrievePaymentRequest(payment.linq_payment_request_id);
    if (remote.id !== payment.linq_payment_request_id) {
      throw new TreasurerError("LINQ_ID_MISMATCH", "Linq payment request id does not match");
    }
    if (remote.amount !== payment.amount_minor || remote.currency.toLowerCase() !== payment.currency) {
      throw new TreasurerError("AMOUNT_MISMATCH", "Linq amount does not match the stored pot share");
    }
    if (remote.status === "requested") {
      views.push(toPaymentView(payment));
      continue;
    }
    const updated = await applyTerminal(payment, remote.status, "linq", deps, remote.paid_at);
    views.push(toPaymentView(updated));
  }
  return views;
}

export { toPaymentView, isMockPayment, type PaymentView };
