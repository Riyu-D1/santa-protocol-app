import { describe, expect, it } from "vitest";
import { mockPublicView, mockRecords } from "./mock-fixture";
import { assertPublicSafe, emptyReferrals, publicKey, toPublicView } from "./public-view";
import { mockPaymentRequestId } from "@/lib/agents/treasurer/view";

const referrals = { ...emptyReferrals, source: "database" as const };

describe("public live view", () => {
  it("masks phones and hides pairs before reveal", () => {
    const view = mockPublicView("block", referrals);
    assertPublicSafe(view);
    expect(view.mock).toBe(true);
    expect(view.revealed).toBe(false);
    expect(view.pairs).toBeNull();
    expect(view.assignmentCount).toBe(3);
    expect(view.blocks[0]?.ruleId).toBe("G1");
    expect(view.leaksBlocked).toBe(1);
    const json = JSON.stringify(view);
    expect(json).not.toContain("+447700900111");
    expect(json).not.toContain("checkout");
    expect(json).not.toContain("giver_id");
    expect(json).toContain("+44 •••• •• 111");
    expect(json).not.toContain("gives to");
    expect(view.players.map((player) => player.label)).toEqual(["Ada", "Ben", "Chi"]);
    expect(view.workshop.map((event) => event.kind)).toContain("draw");
    expect(view.workshop.map((event) => event.kind)).toContain("search");
    expect(JSON.stringify(view.workshop)).not.toContain("gives to");
    expect(JSON.stringify(view.workshop)).not.toContain("+447700900111");
  });

  it("drops workshop rows that name a pair or a phone", () => {
    const records = mockRecords("board", referrals);
    records.workshopEvents = [
      {
        id: "00000000-0000-4000-8000-0000000000aa",
        game_id: records.game.id,
        agent: "matchmaker",
        kind: "draw",
        summary: "Ada gives to Ben",
        created_at: "2026-12-12T10:09:00.000Z"
      },
      {
        id: "00000000-0000-4000-8000-0000000000ab",
        game_id: records.game.id,
        agent: "giftscout",
        kind: "search",
        summary: "Gift Scout found 3 candidates.",
        created_at: "2026-12-12T10:03:00.000Z"
      },
      {
        id: "00000000-0000-4000-8000-0000000000ac",
        game_id: records.game.id,
        agent: "interviewer",
        kind: "wishlist",
        summary: "Wish from +447700900222",
        created_at: "2026-12-12T10:02:00.000Z"
      }
    ];
    const view = toPublicView(records);
    assertPublicSafe(view);
    expect(view.workshop).toEqual([
      {
        id: publicKey("w", "00000000-0000-4000-8000-0000000000ab"),
        at: "2026-12-12T10:03:00.000Z",
        agent: "giftscout",
        kind: "search",
        summary: "Gift Scout found 3 candidates."
      }
    ]);
  });

  it("never exposes pairs, even after reveal", () => {
    const hidden = toPublicView(mockRecords("board", referrals));
    expect(hidden.pairs).toBeNull();
    const revealed = mockPublicView("reveal", referrals);
    assertPublicSafe(revealed);
    expect(revealed.revealed).toBe(true);
    expect(revealed.pairs).toBeNull();
    // Count-only draw information may remain.
    expect(revealed.assignmentCount).toBe(3);
    const json = JSON.stringify(revealed);
    expect(json).not.toContain("gives to");
    expect(json).not.toContain("giverLabel");
    expect(json).not.toContain("receiverLabel");
  });

  it("never exposes pairs for a closed game either", () => {
    const records = mockRecords("reveal", referrals);
    records.game = { ...records.game, state: "CLOSED" };
    const closed = toPublicView(records);
    assertPublicSafe(closed);
    expect(closed.revealed).toBe(true);
    expect(closed.game.state).toBe("CLOSED");
    expect(closed.pairs).toBeNull();
    expect(closed.assignmentCount).toBe(3);
    const json = JSON.stringify(closed);
    expect(json).not.toContain("gives to");
    expect(json).not.toContain("+447700900111");
  });

  it("assertPublicSafe rejects any pairs, before or after reveal", () => {
    const pair = [{ giverLabel: "Ada", receiverLabel: "Ben" }];
    const hidden = { ...mockPublicView("board", referrals), pairs: pair };
    expect(() => assertPublicSafe(hidden)).toThrow(/pairs/);
    const revealed = { ...mockPublicView("reveal", referrals), pairs: pair };
    expect(() => assertPublicSafe(revealed)).toThrow(/pairs/);
    const empty = { ...mockPublicView("reveal", referrals), pairs: [] };
    expect(() => assertPublicSafe(empty)).toThrow(/pairs/);
  });

  it("labels demo payments as mock without inventing a referral count", () => {
    const view = mockPublicView("paid", referrals);
    expect(view.payments.some((payment) => payment.status === "succeeded" && payment.mock)).toBe(true);
    expect(view.referrals).toEqual(referrals);
  });

  it("never exposes an amount for demo/test payments", () => {
    const records = mockRecords("paid", referrals);
    const view = toPublicView({ ...records, demoMode: true });
    expect(view.payments.length).toBeGreaterThan(0);
    expect(view.payments.every((payment) => payment.mock && payment.amountMinor === 0)).toBe(true);

    const real = mockRecords("paid", referrals);
    const realGame = { ...real.game, is_demo: false };
    const [first, ...rest] = real.payments;
    if (!first) throw new Error("fixture has payments");
    const mixed = toPublicView({
      ...real,
      demoMode: false,
      game: realGame,
      payments: [{ ...first, linq_payment_request_id: mockPaymentRequestId(realGame.id, first.player_id) }, ...rest]
    });
    expect(mixed.payments[0]).toMatchObject({ mock: true, amountMinor: 0 });
    expect(mixed.payments.slice(1).every((payment) => !payment.mock)).toBe(true);
  });
});
