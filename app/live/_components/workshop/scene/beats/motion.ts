import { LOBBY_CENTER, LOBBY_SPACING, type Vec3 } from "../layout";

/**
 * Pure motion helpers for the beat visuals. No three.js or React here so they stay unit-testable.
 * Every tween takes a normalised t and returns exactly its rest value at t >= 1 (snap to rest).
 */

/** Largest frame delta any beat animation integrates, in seconds. Stops jumps after a tab switch. */
export const MAX_DELTA = 1 / 20;

export function clampDelta(delta: number): number {
  if (!Number.isFinite(delta) || delta < 0) return 0;
  return Math.min(delta, MAX_DELTA);
}

export function clamp01(t: number): number {
  if (!Number.isFinite(t)) return 1;
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Back ease-out: overshoots past 1 then settles. Used for pops. */
export function easeOutBack(t: number, overshoot = 1.70158): number {
  const x = clamp01(t);
  if (x >= 1) return 1;
  const c3 = overshoot + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + overshoot * Math.pow(x - 1, 2);
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeInCubic(t: number): number {
  const x = clamp01(t);
  return x * x * x;
}

/**
 * Frame-rate independent exponential approach. lambda ~ 1/time-constant.
 * Snaps to target once within epsilon so values come fully to rest.
 */
export function damp(current: number, target: number, lambda: number, delta: number, epsilon = 1e-3): number {
  const next = lerp(current, target, 1 - Math.exp(-lambda * clampDelta(delta)));
  return Math.abs(next - target) < epsilon ? target : next;
}

/** Point on a parabolic arc from a to b peaking `height` above the straight line. Writes into out. */
export function arcPoint(a: Vec3, b: Vec3, height: number, t: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const x = clamp01(t);
  out[0] = lerp(a[0], b[0], x);
  out[1] = lerp(a[1], b[1], x) + 4 * height * x * (1 - x);
  out[2] = lerp(a[2], b[2], x);
  return out;
}

/**
 * Stamp press curve (game-feel medium tier): quick drop, short hold, lift.
 * Returns 0 at rest (up) and 1 when pressed down.
 */
export const STAMP_DOWN_S = 0.09;
export const STAMP_HOLD_S = 0.06;
export const STAMP_UP_S = 0.22;
export const STAMP_TOTAL_S = STAMP_DOWN_S + STAMP_HOLD_S + STAMP_UP_S;

export function stampPress(elapsed: number): number {
  if (!(elapsed > 0)) return 0;
  if (elapsed < STAMP_DOWN_S) return easeInCubic(elapsed / STAMP_DOWN_S);
  if (elapsed < STAMP_DOWN_S + STAMP_HOLD_S) return 1;
  if (elapsed < STAMP_TOTAL_S) return 1 - easeOutCubic((elapsed - STAMP_DOWN_S - STAMP_HOLD_S) / STAMP_UP_S);
  return 0;
}

/** Squash on impact: [xz scale, y scale], volume-ish preserving, rest is [1, 1]. */
export function squash(press: number, amount = 0.28): [number, number] {
  const p = clamp01(press);
  return [1 + amount * 0.5 * p, 1 - amount * p];
}

/** Integer count clamped to [0, cap]. Non-finite or negative input gives 0. */
export function capCount(value: number, cap: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(Math.floor(value), cap);
}

/** Lobby slot for player index i of count, centred on LOBBY_CENTER along X. y is the float height. */
export const LOBBY_FLOAT_Y = 1.0;
export const MAX_LOBBY = 10;

export function lobbySlot(index: number, count: number): Vec3 {
  const n = Math.max(1, Math.min(count, MAX_LOBBY));
  const offset = (index - (n - 1) / 2) * LOBBY_SPACING;
  return [LOBBY_CENTER[0] + offset, LOBBY_FLOAT_Y, LOBBY_CENTER[2]];
}

/** Stack position for item i in a neat pile: rises by `step`, with a tiny deterministic jitter. */
export function stackOffset(index: number, step: number): Vec3 {
  const jitter = Math.sin(index * 12.9898) * 0.012;
  return [jitter, index * step, -jitter];
}

/** Deterministic 0..1 hash so per-item variety never needs Math.random in render. */
export function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
