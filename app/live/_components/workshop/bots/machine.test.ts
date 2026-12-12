import { describe, expect, it } from "vitest";
import { SCENE_BEAT_MS, type BeatKind } from "../../../_lib/beats";
import type { WorkshopAgentId } from "../../../_lib/workshop";
import { PHONE_SPOT, STATION_ORDER, TREE_POSITION, TREE_RADIUS } from "../scene/layout";
import {
  BOUNDS,
  MAX_WALK_SPEED,
  arrive,
  createSample,
  gatherSpot,
  homeOf,
  makePath,
  planBeat,
  routeAround,
  sampleTrack,
  stateSequence,
  type BeatInput,
  type Path,
  type Plan,
  type Point
} from "./machine";

const tree: Point = { x: TREE_POSITION[0], z: TREE_POSITION[2] };
const KINDS = Object.keys(SCENE_BEAT_MS) as BeatKind[];
const WORK_KINDS = KINDS.filter((kind) => kind !== "reveal");

function beat(kind: BeatKind, agent: WorkshopAgentId, handoffFrom: WorkshopAgentId | null = null): BeatInput {
  return { id: `${kind}-${agent}-${handoffFrom ?? "none"}`, seq: 1, kind, agent, handoffFrom };
}

function minTreeDistance(path: Path): number {
  let min = Infinity;
  for (let i = 0; i < path.pts.length; i += 2) {
    min = Math.min(min, Math.hypot((path.pts[i] as number) - tree.x, (path.pts[i + 1] as number) - tree.z));
  }
  return min;
}

function inBounds(path: Path): boolean {
  for (let i = 0; i < path.pts.length; i += 2) {
    const x = path.pts[i] as number;
    const z = path.pts[i + 1] as number;
    if (x < BOUNDS.minX || x > BOUNDS.maxX || z < BOUNDS.minZ || z > BOUNDS.maxZ) return false;
  }
  return true;
}

function allPaths(plan: Plan): Path[] {
  return STATION_ORDER.flatMap((agent) => plan.tracks[agent].segments.flatMap((s) => (s.path ? [s.path] : [])));
}

function handoffEnd(plan: Plan, agent: WorkshopAgentId): number {
  const seg = plan.tracks[agent].segments.find((s) => s.state === "handoff");
  if (!seg) throw new Error(`${agent} has no handoff`);
  return seg.t1;
}

describe("planBeat", () => {
  it("keeps every bot idle at home without a beat", () => {
    const plan = planBeat({ beat: null });
    const sample = createSample();
    for (const agent of STATION_ORDER) {
      expect(stateSequence(plan.tracks[agent])).toEqual(["idle"]);
      sampleTrack(plan.tracks[agent], 5, sample);
      expect(sample.x).toBeCloseTo(homeOf(agent).x);
      expect(sample.z).toBeCloseTo(homeOf(agent).z);
      expect(sample.carrying).toBe(false);
    }
    expect(plan.actor).toBeNull();
  });

  it("walks a displaced idle bot home, then idles", () => {
    const plan = planBeat({ beat: null, from: { giftscout: { x: 3, z: 2 } } });
    expect(stateSequence(plan.tracks.giftscout)).toEqual(["return", "idle"]);
  });

  it("sends the acting bot to work and leaves the others idle", () => {
    const plan = planBeat({ beat: beat("search", "giftscout"), from: { giftscout: { x: 2, z: 2 } } });
    expect(stateSequence(plan.tracks.giftscout)).toEqual(["walk", "work"]);
    for (const agent of STATION_ORDER.filter((a) => a !== "giftscout")) {
      expect(stateSequence(plan.tracks[agent])).toEqual(["idle"]);
    }
    expect(plan.actor).toBe("giftscout");
  });

  it("sends Santa to the phone for group_created and player_added", () => {
    for (const kind of ["group_created", "player_added"] as const) {
      const plan = planBeat({ beat: beat(kind, "santa") });
      const sample = sampleTrack(plan.tracks.santa, 100, createSample());
      expect(sample.state).toBe("work");
      expect(sample.x).toBeCloseTo(PHONE_SPOT[0]);
      expect(sample.z).toBeCloseTo(PHONE_SPOT[2]);
      expect(plan.focus).toEqual({ x: PHONE_SPOT[0], z: PHONE_SPOT[2] });
    }
  });

  it("runs walk -> handoff -> return for the giver and hands the gift over", () => {
    const plan = planBeat({ beat: beat("search", "giftscout", "interviewer") });
    expect(stateSequence(plan.tracks.interviewer)).toEqual(["work", "walk", "handoff", "return", "idle"]);
    const receiver = stateSequence(plan.tracks.giftscout);
    expect(receiver).toContain("handoff");
    expect(receiver[receiver.length - 1]).toBe("work");

    const release = plan.cues.release;
    expect(release).not.toBeNull();
    const r = release as number;
    const giver = createSample();
    const recv = createSample();
    // Giver holds the gift from pickup until release, then the receiver takes it.
    expect(sampleTrack(plan.tracks.interviewer, 0.05, giver).carrying).toBe(true);
    expect(sampleTrack(plan.tracks.giftscout, 0.05, recv).carrying).toBe(false);
    expect(sampleTrack(plan.tracks.interviewer, r - 0.01, giver).state).toBe("handoff");
    expect(giver.carrying).toBe(true);
    expect(sampleTrack(plan.tracks.interviewer, r + 0.01, giver).carrying).toBe(false);
    expect(sampleTrack(plan.tracks.giftscout, r + 0.01, recv).carrying).toBe(true);
    expect(recv.state).toBe("handoff");
    // Receiver sets it down while working.
    expect(sampleTrack(plan.tracks.giftscout, 100, recv).carrying).toBe(false);
    expect(sampleTrack(plan.tracks.interviewer, 100, giver).state).toBe("idle");
    expect(giver.x).toBeCloseTo(homeOf("interviewer").x);
  });

  it("puts the handoff just in front of the receiver when there is time", () => {
    const plan = planBeat({ beat: beat("draw", "matchmaker", "giftscout") });
    const seg = plan.tracks.giftscout.segments.find((s) => s.state === "handoff");
    const home = homeOf("matchmaker");
    expect(seg).toBeDefined();
    expect(Math.hypot((seg?.x ?? 0) - home.x, (seg?.z ?? 0) - home.z)).toBeLessThan(1.2);
  });

  it("gathers everyone in front of the tree to celebrate on reveal", () => {
    for (const plan of [
      planBeat({ beat: beat("reveal", "santa") }),
      planBeat({ beat: beat("payment", "treasurer", "matchmaker"), revealed: true }),
      planBeat({ beat: null, revealed: true })
    ]) {
      const sample = createSample();
      for (const agent of STATION_ORDER) {
        const seq = stateSequence(plan.tracks[agent]);
        expect(seq[seq.length - 1]).toBe("celebrate");
        sampleTrack(plan.tracks[agent], 100, sample);
        expect(sample.state).toBe("celebrate");
        expect(sample.x).toBeCloseTo(gatherSpot(agent).x);
        expect(sample.z).toBeCloseTo(gatherSpot(agent).z);
        // In front of the tree, clear of it.
        expect(sample.z).toBeGreaterThan(tree.z);
        expect(Math.hypot(sample.x - tree.x, sample.z - tree.z)).toBeGreaterThan(TREE_RADIUS + 0.3);
      }
      expect(plan.cues.celebrate).not.toBeNull();
    }
  });

  it("fits reveal gathering and solo walks inside the beat", () => {
    const reveal = planBeat({ beat: beat("reveal", "santa") });
    expect(reveal.cues.celebrate ?? Infinity).toBeLessThanOrEqual(SCENE_BEAT_MS.reveal / 1000);
    for (const kind of WORK_KINDS) {
      for (const agent of STATION_ORDER) {
        const plan = planBeat({ beat: beat(kind, agent) });
        const segs = plan.tracks[agent].segments;
        expect((segs[segs.length - 1] as { t0: number }).t0).toBeLessThanOrEqual(plan.duration);
      }
    }
  });

  it("finishes every handoff inside the beat and keeps walk speed within the cap", () => {
    for (const kind of WORK_KINDS) {
      for (const agent of STATION_ORDER) {
        for (const giver of STATION_ORDER) {
          if (giver === agent) continue;
          const plan = planBeat({ beat: beat(kind, agent, giver) });
          const limit = plan.duration + 1e-6;
          expect(handoffEnd(plan, giver)).toBeLessThanOrEqual(limit);
          expect(handoffEnd(plan, agent)).toBeLessThanOrEqual(limit);
          for (const a of [agent, giver]) {
            for (const s of plan.tracks[a].segments) {
              if (s.path) expect(s.path.length / (s.t1 - s.t0)).toBeLessThanOrEqual(MAX_WALK_SPEED + 1e-6);
            }
          }
        }
      }
    }
  });

  it("fits the whole handoff in the beat, or walks at the speed cap trying", () => {
    for (const kind of WORK_KINDS) {
      for (const agent of STATION_ORDER) {
        for (const giver of STATION_ORDER) {
          if (giver === agent) continue;
          const plan = planBeat({ beat: beat(kind, agent, giver) });
          for (const a of [agent, giver]) {
            const segs = plan.tracks[a].segments;
            const settled = (segs[segs.length - 1] as { t0: number }).t0 <= plan.duration + 1e-6;
            const walks = segs.filter((s) => s.path && s.state !== "walk");
            const rushed = walks.every((s) => s.path && s.path.length / (s.t1 - s.t0) >= MAX_WALK_SPEED - 1e-6);
            expect(settled || rushed).toBe(true);
          }
        }
      }
    }
  });

  it("keeps all planned paths clear of the tree and inside the floor", () => {
    for (const kind of KINDS) {
      for (const agent of STATION_ORDER) {
        for (const giver of [null, ...STATION_ORDER]) {
          if (giver === agent) continue;
          const plan = planBeat({ beat: beat(kind, agent, giver) });
          for (const path of allPaths(plan)) {
            expect(minTreeDistance(path)).toBeGreaterThan(TREE_RADIUS + 0.3);
            expect(inBounds(path)).toBe(true);
          }
        }
      }
    }
  });
});

describe("paths", () => {
  it("detours around the tree when the straight line would cross it", () => {
    const a = { x: tree.x - 3, z: tree.z };
    const b = { x: tree.x + 3, z: tree.z };
    expect(routeAround(a, b).length).toBeGreaterThan(2);
    const path = makePath(a, b);
    expect(minTreeDistance(path)).toBeGreaterThan(TREE_RADIUS + 0.3);
    expect(path.length).toBeGreaterThan(6);
    expect(path.length).toBeLessThan(9);
  });

  it("goes straight when the line clears the tree", () => {
    const a = { x: -6, z: 3 };
    const b = { x: 6, z: 3 };
    expect(routeAround(a, b)).toEqual([a, b]);
    expect(makePath(a, b).length).toBeCloseTo(12, 1);
  });

  it("clamps targets into the floor bounds", () => {
    const path = makePath({ x: -20, z: 0 }, { x: 20, z: 10 });
    expect(inBounds(path)).toBe(true);
  });

  it("eases in and out (arrive)", () => {
    expect(arrive(0)).toBe(0);
    expect(arrive(1)).toBeCloseTo(1);
    // Slow near the end: the last 10% of time covers well under 10% of the distance.
    expect(1 - arrive(0.9)).toBeLessThan(0.05);
    for (let u = 0; u < 1; u += 0.05) expect(arrive(u + 0.05)).toBeGreaterThanOrEqual(arrive(u));
  });

  it("samples smoothly along a walk without jumps", () => {
    const plan = planBeat({ beat: beat("draw", "matchmaker", "santa") });
    const track = plan.tracks.santa;
    const s = createSample();
    let prev = sampleTrack(track, 0, createSample());
    for (let t = 0.02; t < 6; t += 0.02) {
      sampleTrack(track, t, s);
      expect(Math.hypot(s.x - prev.x, s.z - prev.z)).toBeLessThan(MAX_WALK_SPEED * 2 * 0.02 + 1e-3);
      prev = { ...s };
    }
  });
});
