/**
 * Pure, framework-free bot choreography for the Elf Workshop.
 * planBeat() turns one scene beat into a timed track per bot; sampleTrack() reads a track at a
 * time in seconds without allocating, so Cast can call it every frame.
 * Coordinates are floor XZ in metres (same space as scene/layout.ts). Yaw 0 faces +Z.
 */
import type { BeatKind, SceneBeat } from "../../../_lib/beats";
import { SCENE_BEAT_MS } from "../../../_lib/beats";
import type { WorkshopAgentId } from "../../../_lib/workshop";
import {
  CAMERA_HOME,
  PHONE_POSITION,
  PHONE_SPOT,
  STATION_ORDER,
  STATIONS,
  TREE_POSITION,
  TREE_RADIUS,
  type BotState
} from "../scene/layout";

export interface Point {
  x: number;
  z: number;
}

/** Walkable floor rectangle. */
export const BOUNDS = { minX: -7, maxX: 7, minZ: -3, maxZ: 4 } as const;
/** Paths never come closer than this to the tree centre. */
export const TREE_CLEARANCE = TREE_RADIUS + 0.4;
/** Waypoint radius used when detouring around the tree. */
const DETOUR_RADIUS = TREE_RADIUS + 0.6;

export const WALK_SPEED = 1.6;
export const MAX_WALK_SPEED = 3;
/** How long the giver and receiver stand together while the gift changes hands. */
export const HANDOFF_SECONDS = 0.8;
/** Giver lifts the gift at its station before walking. */
const PICKUP_SECONDS = 0.25;
/** Receiver keeps the gift this long after starting work, then sets it down. */
const SET_DOWN_SECONDS = 0.6;
/** Distance between giver and receiver during a handoff. */
const HANDOFF_GAP = 0.85;
/** Time kept free at the end of a beat. */
const SLACK = 0.15;

/** A sampled polyline with cumulative arc length. Built once per plan. */
export interface Path {
  /** Flat x,z pairs. */
  pts: number[];
  /** Cumulative arc length at each point. */
  cum: number[];
  length: number;
}

export interface Segment {
  state: BotState;
  /** Start and end in seconds from the beat start. The last segment ends at Infinity. */
  t0: number;
  t1: number;
  /** Walking segments follow a path; stationary ones stand at (x, z). */
  path: Path | null;
  x: number;
  z: number;
  /** Target yaw while stationary. Walking segments face along the path. */
  yaw: number;
}

export interface Track {
  agent: WorkshopAgentId;
  segments: Segment[];
  /** Interval in seconds while the bot holds the glowing gift. */
  carry: { from: number; to: number } | null;
}

export interface Plan {
  beatId: string | null;
  /** Beat length in seconds (SCENE_BEAT_MS). */
  duration: number;
  tracks: Record<WorkshopAgentId, Track>;
  /** Acting bot, or null when idle or gathering for the reveal. */
  actor: WorkshopAgentId | null;
  /** Where the camera should lean: the actor's target or the gathering ring centre. */
  focus: Point;
  /** Moments worth a tiny camera shake: gift release, reveal celebration start. */
  cues: { release: number | null; celebrate: number | null };
}

export interface BotSample {
  x: number;
  z: number;
  yaw: number;
  /** Ground speed in m/s (0 when standing). */
  speed: number;
  state: BotState;
  carrying: boolean;
}

export type BeatInput = Pick<SceneBeat, "id" | "kind" | "agent" | "handoffFrom" | "seq">;

export interface PlanInput {
  beat: BeatInput | null;
  /** snapshot.revealed: gather and celebrate even without a reveal beat. */
  revealed?: boolean;
  /** Live bot positions at plan start. Missing bots start at home. */
  from?: Partial<Record<WorkshopAgentId, Point>>;
}

// ---------- small math ----------

const TAU = Math.PI * 2;

export function dist(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/** Yaw that makes +Z face from a toward b. */
export function yawTo(ax: number, az: number, bx: number, bz: number): number {
  return Math.atan2(bx - ax, bz - az);
}

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  let r = (a + Math.PI) % TAU;
  if (r < 0) r += TAU;
  return r - Math.PI;
}

export function lerpAngle(a: number, b: number, t: number): number {
  return a + wrapAngle(b - a) * t;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clampToBounds(p: Point): Point {
  return { x: clamp(p.x, BOUNDS.minX, BOUNDS.maxX), z: clamp(p.z, BOUNDS.minZ, BOUNDS.maxZ) };
}

const tree: Point = { x: TREE_POSITION[0], z: TREE_POSITION[2] };

// ---------- layout lookups ----------

export function homeOf(agent: WorkshopAgentId): Point {
  const spot = STATIONS[agent].workSpot;
  return { x: spot[0], z: spot[2] };
}

/** Where the acting bot works for this beat. Santa uses the phone to open the chat. */
export function workTarget(agent: WorkshopAgentId, kind: BeatKind): Point {
  if (agent === "santa" && (kind === "group_created" || kind === "player_added")) {
    return { x: PHONE_SPOT[0], z: PHONE_SPOT[2] };
  }
  return homeOf(agent);
}

function yawToCamera(p: Point): number {
  return yawTo(p.x, p.z, CAMERA_HOME[0], CAMERA_HOME[2]);
}

/** Working yaw: mostly toward the prop, turned three-quarters toward the camera so the visor reads. */
export function workYaw(agent: WorkshopAgentId, kind: BeatKind, at: Point): number {
  const target = workTarget(agent, kind);
  const atPhone = agent === "santa" && target.x === PHONE_SPOT[0] && target.z === PHONE_SPOT[2];
  const prop = atPhone ? yawTo(at.x, at.z, PHONE_POSITION[0], PHONE_POSITION[2]) : STATIONS[agent].facing;
  return lerpAngle(prop, yawToCamera(at), atPhone ? 0.45 : 0.62);
}

/** Gathering ring in front of the tree; bots keep their left-to-right station order. */
export function gatherSpot(agent: WorkshopAgentId): Point {
  const i = STATION_ORDER.indexOf(agent);
  const n = STATION_ORDER.length;
  const angle = -1.08 + (2.16 * i) / (n - 1);
  // A shallow V rather than a tight arc: the outer elves frame the tree while the centre elf
  // steps forward, so the lit tree stays visible behind the celebration on portrait screens.
  const r = TREE_RADIUS + 1.0 + (1 - Math.abs(angle) / 1.08) * 0.55;
  return clampToBounds({ x: tree.x + Math.sin(angle) * r, z: tree.z + Math.cos(angle) * r });
}

export const GATHER_CENTER: Point = { x: tree.x, z: tree.z + TREE_RADIUS + 0.95 };

// ---------- paths ----------

/**
 * Waypoints from a to b. A straight line when it clears the tree; otherwise it hugs an arc around
 * the tree between the tangent points. The front (+Z, open floor) side is preferred unless it is
 * much longer than going behind, where the stations are.
 */
export function routeAround(a: Point, b: Point, center: Point = tree, radius = DETOUR_RADIUS): Point[] {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 1e-9 ? clamp(((center.x - a.x) * dx + (center.z - a.z) * dz) / len2, 0, 1) : 0;
  const d = Math.hypot(a.x + dx * t - center.x, a.z + dz * t - center.z);
  if (d >= radius) return [a, b];

  const aAng = Math.atan2(a.x - center.x, a.z - center.z);
  const bAng = Math.atan2(b.x - center.x, b.z - center.z);
  const short = wrapAngle(bAng - aAng);
  const long = short > 0 ? short - TAU : short + TAU;
  // Which sweep passes the front (angle 0 = +Z)?
  const toFront = wrapAngle(-aAng);
  const shortHitsFront = Math.sign(toFront) === Math.sign(short) && Math.abs(toFront) <= Math.abs(short);
  const front = arcWaypoints(a, b, center, radius, aAng, shortHitsFront ? short : long);
  const back = arcWaypoints(a, b, center, radius, aAng, shortHitsFront ? long : short);
  return polylineLength(front) <= polylineLength(back) * 1.35 ? front : back;
}

function arcWaypoints(a: Point, b: Point, center: Point, radius: number, aAng: number, sweep: number): Point[] {
  const dir = sweep > 0 ? 1 : -1;
  const tanA = Math.acos(clamp(radius / Math.max(dist(a, center), 1e-6), 0, 1));
  const tanB = Math.acos(clamp(radius / Math.max(dist(b, center), 1e-6), 0, 1));
  const start = aAng + dir * tanA;
  let arc = sweep - dir * (tanA + tanB);
  if (arc * dir < 0) arc = 0;
  const steps = Math.max(1, Math.ceil(Math.abs(arc) / 0.5));
  const out: Point[] = [a];
  for (let i = 0; i <= steps; i += 1) {
    const ang = start + (arc * i) / steps;
    const p = { x: center.x + Math.sin(ang) * radius, z: center.z + Math.cos(ang) * radius };
    // Skip arc points that sit on top of an endpoint.
    if (dist(p, a) > 0.3 && dist(p, b) > 0.3) out.push(p);
  }
  out.push(b);
  return out;
}

function polylineLength(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += dist(points[i - 1] as Point, points[i] as Point);
  return total;
}

/** Centripetal Catmull-Rom through the waypoints, sampled every ~0.08 m, kept off the tree and in bounds. */
export function buildPath(waypoints: Point[]): Path {
  const pts: number[] = [];
  const push = (x: number, z: number) => {
    // Keep clear of the tree, then inside the floor rectangle.
    let px = x;
    let pz = z;
    const ox = px - tree.x;
    const oz = pz - tree.z;
    const r = Math.hypot(ox, oz);
    if (r < TREE_CLEARANCE) {
      const k = r > 1e-6 ? TREE_CLEARANCE / r : 1;
      px = tree.x + (r > 1e-6 ? ox * k : 0);
      pz = tree.z + (r > 1e-6 ? oz * k : TREE_CLEARANCE);
    }
    pts.push(clamp(px, BOUNDS.minX, BOUNDS.maxX), clamp(pz, BOUNDS.minZ, BOUNDS.maxZ));
  };

  const w = waypoints.filter((p, i) => i === 0 || dist(p, waypoints[i - 1] as Point) > 1e-4);
  const first = w[0] ?? { x: 0, z: 0 };
  if (w.length < 2) {
    push(first.x, first.z);
    push(first.x, first.z);
  } else {
    for (let i = 0; i < w.length - 1; i += 1) {
      const p1 = w[i] as Point;
      const p2 = w[i + 1] as Point;
      const p0 = w[i - 1] ?? { x: 2 * p1.x - p2.x, z: 2 * p1.z - p2.z };
      const p3 = w[i + 2] ?? { x: 2 * p2.x - p1.x, z: 2 * p2.z - p1.z };
      const n = Math.max(2, Math.ceil(dist(p1, p2) / 0.08));
      for (let k = i === 0 ? 0 : 1; k <= n; k += 1) {
        const q = catmullRom(p0, p1, p2, p3, k / n);
        push(q.x, q.z);
      }
    }
  }

  const cum: number[] = [0];
  for (let i = 2; i < pts.length; i += 2) {
    const seg = Math.hypot((pts[i] as number) - (pts[i - 2] as number), (pts[i + 1] as number) - (pts[i - 1] as number));
    cum.push((cum[cum.length - 1] as number) + seg);
  }
  return { pts, cum, length: cum[cum.length - 1] as number };
}

/** Barry-Goldman centripetal Catmull-Rom (alpha 0.5): no cusps or overshoot on uneven spacing. */
function catmullRom(p0: Point, p1: Point, p2: Point, p3: Point, u: number): Point {
  const knot = (a: Point, b: Point) => Math.max(Math.sqrt(dist(a, b)), 1e-4);
  const t0 = 0;
  const t1 = t0 + knot(p0, p1);
  const t2 = t1 + knot(p1, p2);
  const t3 = t2 + knot(p2, p3);
  const t = t1 + (t2 - t1) * u;
  const mix = (a: Point, b: Point, ta: number, tb: number): Point => {
    const k = (t - ta) / (tb - ta);
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
  };
  const a1 = mix(p0, p1, t0, t1);
  const a2 = mix(p1, p2, t1, t2);
  const a3 = mix(p2, p3, t2, t3);
  const b1 = mix(a1, a2, t0, t2);
  const b2 = mix(a2, a3, t1, t3);
  return mix(b1, b2, t1, t2);
}

/** Path from a to b that routes around the tree. */
export function makePath(a: Point, b: Point): Path {
  return buildPath(routeAround(clampToBounds(a), clampToBounds(b)));
}

/** Point at arc length s along a path (allocates; plan-time only). */
export function pointAt(path: Path, s: number): Point {
  const out: BotSample = { x: 0, z: 0, yaw: 0, speed: 0, state: "walk", carrying: false };
  writePathPoint(path, s, out);
  return { x: out.x, z: out.z };
}

/** Writes position and heading at arc length s into out. */
function writePathPoint(path: Path, s: number, out: BotSample): void {
  const { pts, cum, length } = path;
  const target = clamp(s, 0, length);
  // Binary search the segment containing target.
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((cum[mid] as number) <= target) lo = mid;
    else hi = mid;
  }
  const c0 = cum[lo] as number;
  const c1 = cum[hi] as number;
  const k = c1 > c0 ? (target - c0) / (c1 - c0) : 0;
  const x0 = pts[lo * 2] as number;
  const z0 = pts[lo * 2 + 1] as number;
  const x1 = pts[hi * 2] as number;
  const z1 = pts[hi * 2 + 1] as number;
  out.x = x0 + (x1 - x0) * k;
  out.z = z0 + (z1 - z0) * k;
  if (c1 > c0) out.yaw = Math.atan2(x1 - x0, z1 - z0);
}

// ---------- timing ----------

/** Trapezoid velocity profile: quick start, longer ease-out arrive. Fractions of the walk time. */
const ACCEL = 0.2;
const DECEL = 0.35;
const PEAK = 1 / (1 - ACCEL / 2 - DECEL / 2);

/** Normalised distance (0..1) at normalised time u, with arrive behaviour. */
export function arrive(u: number): number {
  const t = clamp(u, 0, 1);
  if (t < ACCEL) return (PEAK * t * t) / (2 * ACCEL);
  const cruiseEnd = 1 - DECEL;
  const atAccel = (PEAK * ACCEL) / 2;
  if (t <= cruiseEnd) return atAccel + PEAK * (t - ACCEL);
  const r = 1 - t;
  return 1 - (PEAK * r * r) / (2 * DECEL);
}

/** Normalised speed (d arrive / du) at u. */
function arriveRate(u: number): number {
  const t = clamp(u, 0, 1);
  if (t < ACCEL) return (PEAK * t) / ACCEL;
  if (t <= 1 - DECEL) return PEAK;
  return (PEAK * (1 - t)) / DECEL;
}

/** Average walk speed that covers `length` in `budget` seconds, kept within 1.6..3 m/s. */
export function speedFor(length: number, budget: number): number {
  if (budget <= 1e-3) return MAX_WALK_SPEED;
  return clamp(length / budget, WALK_SPEED, MAX_WALK_SPEED);
}

// ---------- track building ----------

class TrackBuilder {
  readonly segments: Segment[] = [];
  t = 0;
  pos: Point;
  carry: { from: number; to: number } | null = null;

  constructor(readonly agent: WorkshopAgentId, start: Point) {
    this.pos = start;
  }

  /** Walk along a path at an average speed. Skips tiny moves. */
  walk(state: BotState, path: Path, speed: number): this {
    if (path.length < 0.05) return this;
    const dur = path.length / speed;
    const end = { x: path.pts[path.pts.length - 2] as number, z: path.pts[path.pts.length - 1] as number };
    this.segments.push({ state, t0: this.t, t1: this.t + dur, path, x: end.x, z: end.z, yaw: 0 });
    this.t += dur;
    this.pos = end;
    return this;
  }

  /** Stand for dur seconds (Infinity for the final pose). Merges with an identical previous pose. */
  stand(state: BotState, dur: number, yaw: number): this {
    if (dur <= 1e-4) return this;
    this.segments.push({ state, t0: this.t, t1: this.t + dur, path: null, x: this.pos.x, z: this.pos.z, yaw });
    this.t += dur;
    return this;
  }

  /** Stand until absolute time t (no-op if already past). */
  until(state: BotState, t: number, yaw: number): this {
    return this.stand(state, t - this.t, yaw);
  }

  finish(state: BotState, yaw: number): Track {
    this.stand(state, Infinity, yaw);
    return { agent: this.agent, segments: this.segments, carry: this.carry };
  }
}

function idleYaw(at: Point, focus: Point | null): number {
  const cam = yawToCamera(at);
  if (!focus || dist(at, focus) < 0.5) return cam;
  return lerpAngle(cam, yawTo(at.x, at.z, focus.x, focus.z), 0.3);
}

/** Bot not involved in the beat: walk home if displaced, then idle there. */
function idleTrack(agent: WorkshopAgentId, start: Point, focus: Point | null, duration: number): Track {
  const b = new TrackBuilder(agent, start);
  const home = homeOf(agent);
  const path = makePath(start, home);
  b.walk("return", path, speedFor(path.length, duration * 0.6));
  return b.finish("idle", idleYaw(home, focus));
}

function startOf(input: PlanInput, agent: WorkshopAgentId): Point {
  return input.from?.[agent] ?? homeOf(agent);
}

/** Build the per-bot plan for a beat (or for no beat). Pure. */
export function planBeat(input: PlanInput): Plan {
  const { beat } = input;
  const duration = beat ? SCENE_BEAT_MS[beat.kind] / 1000 : 0;
  const tracks = {} as Record<WorkshopAgentId, Track>;

  // Reveal: everyone gathers in front of the tree and celebrates.
  if (beat?.kind === "reveal" || input.revealed) {
    const budget = Math.max(duration, 2.5) * 0.45;
    const builders = STATION_ORDER.map((agent) => {
      const b = new TrackBuilder(agent, startOf(input, agent));
      const path = makePath(b.pos, gatherSpot(agent));
      return b.walk("walk", path, speedFor(path.length, budget));
    });
    // Everyone starts celebrating together once the last bot arrives.
    const arriveBy = Math.max(...builders.map((b) => b.t));
    for (const b of builders) {
      const face = yawToCamera(b.pos);
      b.until("idle", arriveBy, face);
      // Each elf carries a gift to the tree and sets it down as the celebration starts.
      b.carry = { from: 0, to: arriveBy };
      tracks[b.agent] = b.finish("celebrate", face);
    }
    return {
      beatId: beat?.id ?? null,
      duration,
      tracks,
      actor: null,
      focus: GATHER_CENTER,
      cues: { release: null, celebrate: arriveBy }
    };
  }

  if (!beat) {
    for (const agent of STATION_ORDER) tracks[agent] = idleTrack(agent, startOf(input, agent), null, 2);
    return { beatId: null, duration, tracks, actor: null, focus: GATHER_CENTER, cues: { release: null, celebrate: null } };
  }

  const actor = beat.agent;
  const target = workTarget(actor, beat.kind);
  const giver = beat.handoffFrom && beat.handoffFrom !== actor ? beat.handoffFrom : null;
  let release: number | null = null;

  if (giver) {
    const g = new TrackBuilder(giver, startOf(input, giver));
    const r = new TrackBuilder(actor, startOf(input, actor));
    const pickup = Math.min(PICKUP_SECONDS, duration * 0.1);
    const hold = Math.min(HANDOFF_SECONDS, duration * 0.3);
    const home = homeOf(giver);

    // Route the giver to the spot just in front of the receiver's work target, then to the target.
    const front = clampToBounds({ x: target.x, z: target.z + HANDOFF_GAP });
    const toFront = buildPath([...routeAround(clampToBounds(g.pos), front), target]);
    const fullGap = Math.max(0, toFront.length - HANDOFF_GAP);
    const walkBudget = Math.max(0, duration - SLACK - pickup - hold);
    const giverReach = MAX_WALK_SPEED * walkBudget;

    // If the giver cannot reach the front spot in time, both walk at top speed and meet partway
    // (the receiver starts `pickup` seconds earlier).
    let giverDist = fullGap;
    if (fullGap > giverReach) {
      const meetAt = (fullGap + MAX_WALK_SPEED * pickup) / (2 * MAX_WALK_SPEED);
      giverDist = clamp(MAX_WALK_SPEED * (meetAt - pickup), 0, giverReach);
    }
    // The receiver walks out no further than it can by the deadline; in very short beats a small
    // gap may remain and the gift changes hands across it.
    const receiverReach = MAX_WALK_SPEED * (pickup + walkBudget);
    const meet = pointAt(toFront, giverDist);
    let stand = pointAt(toFront, Math.min(toFront.length, Math.max(giverDist + HANDOFF_GAP, toFront.length - receiverReach)));
    let recvPath = makePath(r.pos, stand);
    if (recvPath.length > receiverReach) {
      // Receiver starts away from its target (e.g. Santa heading to the phone): stop where it can.
      stand = pointAt(recvPath, receiverReach * 0.95);
      recvPath = makePath(r.pos, stand);
    }

    // Giver: pick up at the station, walk over, hand off, go home.
    const giverPath = buildPath(routeAround(clampToBounds(g.pos), meet));
    const backPath = makePath(meet, home);
    const vg = speedFor(giverPath.length + backPath.length, walkBudget);
    g.stand("work", pickup, yawTo(g.pos.x, g.pos.z, meet.x, meet.z));
    g.walk("walk", giverPath, vg);

    // Receiver: walk to its stand spot (usually its work target), meeting the giver on arrival.
    r.walk("walk", recvPath, speedFor(recvPath.length, Math.max(g.t, 0.4)));

    const hs = Math.max(g.t, r.t);
    // Rounding in the route estimate can make arrival late; trim the hold so it ends in the beat.
    const holdNow = Math.max(0.3, Math.min(hold, duration - SLACK * 0.5 - hs));
    release = hs + holdNow * 0.5;
    g.until("idle", hs, yawTo(g.pos.x, g.pos.z, stand.x, stand.z));
    r.until("idle", hs, yawTo(r.pos.x, r.pos.z, meet.x, meet.z));
    g.stand("handoff", holdNow, yawTo(g.pos.x, g.pos.z, stand.x, stand.z));
    r.stand("handoff", holdNow, yawTo(r.pos.x, r.pos.z, meet.x, meet.z));
    g.carry = { from: 0, to: release };

    g.walk("return", backPath, speedFor(backPath.length, duration - SLACK - g.t));
    tracks[giver] = g.finish("idle", idleYaw(home, target));

    const settle = makePath(r.pos, target);
    r.walk("walk", settle, speedFor(settle.length, duration - SLACK - r.t));
    r.carry = { from: release, to: Math.max(release + 0.2, r.t + SET_DOWN_SECONDS) };
    tracks[actor] = r.finish("work", workYaw(actor, beat.kind, target));
  } else {
    const b = new TrackBuilder(actor, startOf(input, actor));
    const path = makePath(b.pos, target);
    b.walk("walk", path, speedFor(path.length, duration * 0.5));
    tracks[actor] = b.finish("work", workYaw(actor, beat.kind, target));
  }

  for (const agent of STATION_ORDER) {
    if (!tracks[agent]) tracks[agent] = idleTrack(agent, startOf(input, agent), target, duration);
  }

  return { beatId: beat.id, duration, tracks, actor, focus: target, cues: { release, celebrate: null } };
}

/** Samples a track at time t (seconds since the beat started) into out. No allocations. */
export function sampleTrack(track: Track, t: number, out: BotSample): BotSample {
  const segs = track.segments;
  let seg = segs[segs.length - 1] as Segment;
  for (let i = 0; i < segs.length; i += 1) {
    const s = segs[i] as Segment;
    if (t < s.t1) {
      seg = s;
      break;
    }
  }
  out.state = seg.state;
  if (seg.path) {
    const dur = seg.t1 - seg.t0;
    const u = dur > 0 ? (t - seg.t0) / dur : 1;
    writePathPoint(seg.path, arrive(u) * seg.path.length, out);
    out.speed = dur > 0 && u >= 0 && u <= 1 ? (arriveRate(u) * seg.path.length) / dur : 0;
  } else {
    out.x = seg.x;
    out.z = seg.z;
    out.yaw = seg.yaw;
    out.speed = 0;
  }
  out.carrying = track.carry !== null && t >= track.carry.from && t < track.carry.to;
  return out;
}

export function createSample(): BotSample {
  return { x: 0, z: 0, yaw: 0, speed: 0, state: "idle", carrying: false };
}

/** States a track passes through, in order, without repeats. Handy for tests and debugging. */
export function stateSequence(track: Track): BotState[] {
  const out: BotState[] = [];
  for (const s of track.segments) if (out[out.length - 1] !== s.state) out.push(s.state);
  return out;
}
