import { afterEach, describe, expect, it } from "vitest";
import { mockPublicView, mockRecords } from "./mock-fixture";
import { assertPublicSafe, emptyReferrals, toPublicView } from "./public-view";
import { mockPaymentRequestId } from "@/lib/game/payments";

const referrals = { ...emptyReferrals, source: "database" as const };

afterEach(() => {
  delete process.env.FEATURE_POT_PAYMENTS;
});

describe("public live view privacy lockdown", () => {
  it("never shows handles, masked handles, player UUIDs or pairs before FINISHED", () => {
    const view = mockPublicView("block", referrals);
    assertPublicSafe(view);
    expect(view.mock).toBe(true);
    expect(view.revealed).toBe(false);
    expect(view.pairs).toBeNull();
    expect(view.assignmentCount).toBe(3);
    const json = JSON.stringify(view);
    expect(json).not.toContain("+447700900111");
    expect(json).not.toContain("••••"); // no masked handles either
    expect(json).not.toContain("checkout");
    expect(json).not.toContain("giver_id");
    expect(json).not.toContain("00000000-0000-4000-8000-000000000002"); // Ada's player UUID
    expect(json).not.toContain("gives to");
    expect(json).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i);
    expect(view.players.map((player) => player.label)).toEqual(["Ada", "Ben", "Chi"]);
    expect(view.players.every((player) => /^p\d+$/.test(player.id))).toBe(true);
    expect(view.workshop.map((event) => event.kind)).toContain("draw");
  });

  it("never leaks DM text or AI output text into the feed", () => {
    const records = mockRecords("board", referrals);
    const view = toPublicView(records);
    const actions = view.feed.map((item) => item.action);
    // Fixed category labels only.
    for (const action of actions) {
      expect(["Message relayed", "Message screened", "Step completed", "Hit a snag"]).toContain(action);
    }
    const json = JSON.stringify(view.feed);
    expect(json).not.toContain("vision=");
    expect(json).not.toContain("body_redacted");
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
        id: "w1",
        at: "2026-12-12T10:03:00.000Z",
        agent: "giftscout",
        kind: "search",
        summary: "Gift Scout found 3 candidates."
      }
    ]);
  });

  it("keeps the public MOCK reveal free of pair structure", () => {
    const view = mockPublicView("reveal", referrals);
    expect(view.game.state).toBe("FINISHED");
    expect(view.revealed).toBe(false);
    expect(view.pairs).toBeNull();
    expect(JSON.stringify(view)).not.toContain("gives to");
  });

  it("keeps pairs hidden on a finished game until the host toggles SHOW PAIRS", () => {
    const records = mockRecords("reveal", referrals, true);
    const withoutToggle = toPublicView({
      ...records,
      game: { ...records.game, show_pairs: false } as typeof records.game
    });
    expect(withoutToggle.pairs).toBeNull();
    expect(withoutToggle.revealed).toBe(false);
  });

  it("shows first-name pairs after FINISHED with the host toggle on", () => {
    const revealed = mockPublicView("reveal", referrals, true);
    assertPublicSafe(revealed);
    expect(revealed.revealed).toBe(true);
    expect(revealed.pairs).toEqual([
      { giverLabel: "Ada", receiverLabel: "Ben" },
      { giverLabel: "Ben", receiverLabel: "Chi" },
      { giverLabel: "Chi", receiverLabel: "Ada" }
    ]);
  });

  it("hides the pot payments entirely unless the experimental flag is on", () => {
    const view = mockPublicView("paid", referrals);
    expect(view.payments).toEqual([]);

    process.env.FEATURE_POT_PAYMENTS = "true";
    const flagged = mockPublicView("paid", referrals);
    expect(flagged.payments.length).toBeGreaterThan(0);
    expect(flagged.payments.every((payment) => payment.mock && payment.amountMinor === 0)).toBe(true);
  });

  it("never exposes an amount for demo/test payments even with the flag on", () => {
    process.env.FEATURE_POT_PAYMENTS = "true";
    const records = mockRecords("paid", referrals);
    const realGame = { ...records.game, is_demo: false };
    const [first, ...rest] = records.payments;
    if (!first) throw new Error("fixture has payments");
    const mixed = toPublicView({
      ...records,
      demoMode: false,
      game: realGame,
      payments: [{ ...first, linq_payment_request_id: mockPaymentRequestId(realGame.id, first.player_id) }, ...rest]
    });
    expect(mixed.payments[0]).toMatchObject({ mock: true, amountMinor: 0 });
    expect(mixed.payments.slice(1).every((payment) => !payment.mock)).toBe(true);
  });

  it("never populates referral marketing counts", () => {
    const view = mockPublicView("board", referrals);
    expect(view.referrals.referredGames).toBe(0);
    expect(view.referrals.distinctSources).toBe(0);
  });
});
