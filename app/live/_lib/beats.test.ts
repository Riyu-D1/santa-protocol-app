import { describe, expect, it } from "vitest";
import { isPublicWorkshopSummary } from "@/lib/workshop/summary";
import {
  countFromSummary,
  REVEAL_SUMMARY,
  SCENE_BEAT_MS,
  sceneBeats,
  sceneSnapshot,
  type SceneBeat
} from "./beats";
import { mockPublicView } from "./mock-fixture";
import { emptyReferrals, publicKey, type PublicLiveView } from "./public-view";

const referrals = { ...emptyReferrals, source: "database" as const };

describe("payment ticket labels", () => {
  it("says Test payment for demo rows and Paid or Requested for real ones", () => {
    const base = liveWithoutEvents("COLLECTING");
    const view: PublicLiveView = {
      ...base,
      payments: [
        { id: "p1", playerLabel: "Ada", amountMinor: 0, currency: "usd", status: "succeeded", mock: true },
        { id: "p2", playerLabel: "Ben", amountMinor: 1000, currency: "usd", status: "succeeded", mock: false },
        { id: "p3", playerLabel: "Chi", amountMinor: 1000, currency: "usd", status: "requested", mock: false }
      ]
    };
    const snap = sceneSnapshot(view, []);
    expect(snap.payments.map((payment) => payment.statusLabel)).toEqual(["Test payment", "Paid", "Requested"]);
  });
});

function upTo(beats: SceneBeat[], kind: SceneBeat["kind"]): SceneBeat[] {
  const index = beats.findIndex((beat) => beat.kind === kind);
  return index < 0 ? beats : beats.slice(0, index + 1);
}

function liveWithoutEvents(state: PublicLiveView["game"]["state"]): PublicLiveView {
  const base = mockPublicView("board", referrals);
  return {
    ...base,
    mock: false,
    game: { ...base.game, code: "REAL1", isDemo: false, state },
    workshop: [],
    revealed: state === "REVEALED" || state === "CLOSED",
    pairs: null
  };
}

describe("sceneBeats", () => {
  it("makes one beat per workshop event, in order, with handoffs", () => {
    const view = mockPublicView("board", referrals);
    const beats = sceneBeats(view.workshop, view);
    expect(beats).toHaveLength(view.workshop.length);
    expect(beats.map((beat) => beat.id)).toEqual(view.workshop.map((event) => event.id));
    expect(beats.map((beat) => beat.seq)).toEqual(beats.map((_, index) => index));
    expect(beats.map((beat) => beat.summary)).toEqual(view.workshop.map((event) => event.summary));
    expect(beats[0]?.handoffFrom).toBeNull();
    expect(beats[1]?.handoffFrom).toBeNull();
    const draw = beats.find((beat) => beat.kind === "draw");
    expect(draw?.agent).toBe("matchmaker");
    expect(draw?.handoffFrom).toBe("giftscout");
    const wishlist = beats.find((beat) => beat.kind === "wishlist");
    expect(wishlist?.handoffFrom).toBe("santa");
  });

  it("adds the reveal beat only when the game is revealed", () => {
    const hidden = mockPublicView("board", referrals);
    expect(sceneBeats(hidden.workshop, hidden).some((beat) => beat.kind === "reveal")).toBe(false);

    const revealed = mockPublicView("reveal", referrals);
    const beats = sceneBeats(revealed.workshop, revealed);
    const last = beats.at(-1);
    expect(last).toMatchObject({ kind: "reveal", agent: "santa", summary: REVEAL_SUMMARY, seq: beats.length - 1 });
    expect(last?.handoffFrom).toBe("treasurer");
    expect(beats.filter((beat) => beat.kind === "reveal")).toHaveLength(1);
  });

  it("uses a public, count-free reveal line", () => {
    expect(isPublicWorkshopSummary(REVEAL_SUMMARY)).toBe(true);
  });

  it("invents nothing for a live game without stored events", () => {
    const view = liveWithoutEvents("COLLECTING");
    expect(sceneBeats(view.workshop, view)).toEqual([]);
    const revealed = liveWithoutEvents("REVEALED");
    expect(sceneBeats(revealed.workshop, revealed).map((beat) => beat.kind)).toEqual(["reveal"]);
  });

  it("has pacing for every beat kind", () => {
    for (const kind of ["join", "group_created", "player_added", "wishlist", "search", "draw", "budget", "payment", "reveal"] as const) {
      expect(SCENE_BEAT_MS[kind]).toBeGreaterThan(0);
    }
  });
});

describe("countFromSummary", () => {
  it("reads the count from real summaries", () => {
    expect(countFromSummary("Interviewer collected 2 wishlists. Contents stay private.")).toBe(2);
    expect(countFromSummary("Gift Scout found 3 candidates.")).toBe(3);
    expect(countFromSummary("Matchmaker shuffled 3 pairs. Names stay hidden.")).toBe(3);
    expect(countFromSummary("Matchmaker shuffled the pairs. Names stay hidden.")).toBeNull();
  });
});

describe("sceneSnapshot", () => {
  const view = mockPublicView("board", referrals);
  const beats = sceneBeats(view.workshop, view);

  it("starts empty before any beat plays", () => {
    const snap = sceneSnapshot(view, []);
    expect(snap.players).toEqual([]);
    expect(snap.groupCreated).toBe(false);
    expect(snap.wishCount).toBe(0);
    expect(snap.searchCount).toBe(0);
    expect(snap.drawCount).toBe(0);
    expect(snap.payments).toEqual([]);
    expect(snap.poll).toBeNull();
    expect(snap.revealed).toBe(false);
    expect(snap.pairs).toBeNull();
    expect(snap.phase).toBe("Waiting for players");
  });

  it("adds players as join beats play", () => {
    const two = sceneSnapshot(view, beats.slice(0, 2));
    expect(two.players.map((player) => player.label)).toEqual(["Ada", "Ben"]);
    expect(two.players.map((player) => player.initials)).toEqual(["A", "B"]);
    expect(two.players.every((player) => !player.inChat)).toBe(true);
    expect(two.phase).toBe("Waiting for players");
  });

  it("moves players into the chat one player_added beat at a time", () => {
    const played = upTo(beats, "group_created");
    const opened = sceneSnapshot(view, played);
    expect(opened.groupCreated).toBe(true);
    expect(opened.phase).toBe("Group chat open");
    expect(opened.players.filter((player) => player.inChat)).toHaveLength(0);
    const oneIn = sceneSnapshot(view, beats.slice(0, played.length + 1));
    expect(oneIn.players.map((player) => player.inChat)).toEqual([true, false, false]);
  });

  it("shows counts only, parsed from the latest played beat", () => {
    const snap = sceneSnapshot(view, upTo(beats, "draw"));
    expect(snap.wishCount).toBe(2);
    expect(snap.searchCount).toBe(3);
    expect(snap.drawCount).toBe(3);
    expect(snap.phase).toBe("Names drawn secretly");
    expect(snap.pairs).toBeNull();
    expect(JSON.stringify(snap)).not.toContain("gives to");
  });

  it("falls back to the assignment count when a draw summary has no number", () => {
    const draw = beats.find((beat) => beat.kind === "draw");
    if (!draw) throw new Error("mock has a draw beat");
    const snap = sceneSnapshot(view, [{ ...draw, summary: "Matchmaker shuffled the pairs. Names stay hidden." }]);
    expect(snap.drawCount).toBe(view.assignmentCount);
  });

  it("holds the poll and payments until the budget beat", () => {
    const beforeBudget = sceneSnapshot(view, upTo(beats, "draw"));
    expect(beforeBudget.poll).toBeNull();
    expect(beforeBudget.payments).toEqual([]);
    const budget = sceneSnapshot(view, upTo(beats, "budget"));
    expect(budget.phase).toBe("Choosing the budget");
    expect(budget.poll?.purpose).toBe("budget");
    expect(budget.poll?.options).toEqual([
      { id: publicKey("opt", "a"), text: "$15", votes: 2 },
      { id: publicKey("opt", "b"), text: "$20", votes: 1 },
      { id: publicKey("opt", "c"), text: "$25", votes: 0 }
    ]);
    expect(budget.payments.map((payment) => [payment.label, payment.stamped, payment.mock])).toEqual([
      ["Ada", true, true],
      ["Ben", false, true],
      ["Chi", false, true]
    ]);
    expect(budget.payments.every((payment) => payment.statusLabel === "Test payment")).toBe(true);
    const end = sceneSnapshot(view, beats);
    expect(end.phase).toBe("Collecting payments");
    expect(end.revealed).toBe(false);
    expect(end.pairs).toBeNull();
  });

  it("keeps pairs null before and after the reveal beat", () => {
    const revealedView = mockPublicView("reveal", referrals);
    expect(revealedView.pairs).toBeNull();
    const revealBeats = sceneBeats(revealedView.workshop, revealedView);
    const beforeReveal = sceneSnapshot(revealedView, revealBeats.slice(0, -1));
    expect(beforeReveal.revealed).toBe(false);
    expect(beforeReveal.pairs).toBeNull();
    const after = sceneSnapshot(revealedView, revealBeats);
    expect(after.revealed).toBe(true);
    expect(after.phase).toBe("Gift exchange complete");
    expect(after.pairs).toBeNull();
    expect(JSON.stringify(after)).not.toContain("gives to");
  });

  it("never shows pairs, even if the view somehow carries them", () => {
    const leaky = { ...view, pairs: [{ giverLabel: "Ada", receiverLabel: "Ben" }] };
    expect(sceneSnapshot(leaky, sceneBeats(leaky.workshop, leaky)).pairs).toBeNull();
    const leakyRevealed = { ...mockPublicView("reveal", referrals), pairs: [{ giverLabel: "Ada", receiverLabel: "Ben" }] };
    const snap = sceneSnapshot(leakyRevealed, sceneBeats(leakyRevealed.workshop, leakyRevealed));
    expect(snap.revealed).toBe(true);
    expect(snap.pairs).toBeNull();
    expect(JSON.stringify(snap)).not.toContain("gives to");
  });

  it("plays only joins in the lobby", () => {
    const lobby = { ...view, game: { ...view.game, state: "OPEN" as const } };
    const joins = sceneBeats(
      lobby.workshop.filter((event) => event.kind === "join"),
      lobby
    );
    expect(joins.map((beat) => beat.kind)).toEqual(["join", "join", "join"]);
    const snap = sceneSnapshot(lobby, joins);
    expect(snap.players).toHaveLength(3);
    expect(snap.phase).toBe("Waiting for players");
    expect(snap.groupCreated).toBe(false);
    expect(snap.players.every((player) => !player.inChat)).toBe(true);
    expect(snap.poll).toBeNull();
    expect(snap.payments).toEqual([]);
  });

  it("shows real players and state for a live game without stored events", () => {
    const live = liveWithoutEvents("COLLECTING");
    const snap = sceneSnapshot(live, sceneBeats(live.workshop, live));
    expect(snap.players.map((player) => player.label)).toEqual(["Ada", "Ben", "Chi"]);
    expect(snap.players.every((player) => player.inChat)).toBe(true);
    expect(snap.groupCreated).toBe(true);
    expect(snap.wishCount).toBe(0);
    expect(snap.searchCount).toBe(0);
    expect(snap.drawCount).toBe(0);
    expect(snap.payments).toHaveLength(3);
    expect(snap.poll?.options).toHaveLength(3);
    expect(snap.phase).toBe("Collecting payments");
    expect(snap.pairs).toBeNull();
  });

  it("shows a live lobby with no events as players outside the chat", () => {
    const live = liveWithoutEvents("OPEN");
    const snap = sceneSnapshot(live, []);
    expect(snap.players).toHaveLength(3);
    expect(snap.groupCreated).toBe(false);
    expect(snap.players.every((player) => !player.inChat)).toBe(true);
    expect(snap.phase).toBe("Waiting for players");
  });

  it("drops players who left", () => {
    const live = liveWithoutEvents("COLLECTING");
    const leftOne = {
      ...live,
      players: live.players.map((player, index) => (index === 1 ? { ...player, state: "LEFT" as const } : player))
    };
    expect(sceneSnapshot(leftOne, []).players.map((player) => player.label)).toEqual(["Ada", "Chi"]);
  });

  it("marks a closed game as complete, still without pairs", () => {
    const closed = liveWithoutEvents("CLOSED");
    const snap = sceneSnapshot(closed, sceneBeats(closed.workshop, closed));
    expect(snap.revealed).toBe(true);
    expect(snap.phase).toBe("Game complete");
    expect(snap.pairs).toBeNull();
    expect(JSON.stringify(snap)).not.toContain("gives to");
  });

  it("labels every phase in plain English", () => {
    for (const state of ["DRAFT", "OPEN", "POLLING", "LOCKED", "DRAWN", "INTERVIEWING", "COLLECTING", "READY", "REVEALED", "CLOSED"] as const) {
      const snap = sceneSnapshot(liveWithoutEvents(state), []);
      expect(snap.phase).toMatch(/[a-z]/);
      expect(snap.phase).not.toBe(state);
    }
    expect(sceneSnapshot(liveWithoutEvents("REVEALED"), []).phase).toBe("Gift exchange complete");
    expect(sceneSnapshot(liveWithoutEvents("CLOSED"), []).phase).toBe("Game complete");
    expect(sceneSnapshot(liveWithoutEvents("INTERVIEWING"), []).phase).toBe("Collecting wishlists");
    expect(sceneSnapshot(liveWithoutEvents("DRAWN"), []).phase).toBe("Names drawn secretly");
  });
});
