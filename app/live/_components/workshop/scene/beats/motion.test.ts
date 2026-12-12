import { describe, expect, it } from "vitest";
import { LOBBY_CENTER, LOBBY_SPACING } from "../layout";
import {
  arcPoint,
  capCount,
  clamp01,
  clampDelta,
  damp,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  hash01,
  lobbySlot,
  MAX_DELTA,
  MAX_LOBBY,
  squash,
  stackOffset,
  stampPress,
  STAMP_DOWN_S,
  STAMP_TOTAL_S
} from "./motion";

describe("beat motion helpers", () => {
  it("clamps deltas and t", () => {
    expect(clampDelta(-1)).toBe(0);
    expect(clampDelta(Number.NaN)).toBe(0);
    expect(clampDelta(5)).toBe(MAX_DELTA);
    expect(clamp01(-2)).toBe(0);
    expect(clamp01(3)).toBe(1);
  });

  it("eases end exactly at rest, and back overshoots", () => {
    for (const ease of [easeOutBack, easeOutCubic, easeInOutCubic]) {
      expect(ease(0)).toBeCloseTo(0, 10);
      expect(ease(1)).toBe(1);
      expect(ease(2)).toBe(1);
    }
    const samples = Array.from({ length: 99 }, (_, i) => easeOutBack((i + 1) / 100));
    expect(Math.max(...samples)).toBeGreaterThan(1);
  });

  it("damps toward the target and snaps", () => {
    const step = damp(0, 1, 6, 1 / 60);
    expect(step).toBeGreaterThan(0);
    expect(step).toBeLessThan(1);
    expect(damp(0.9995, 1, 6, 1 / 60)).toBe(1);
    expect(damp(0.3, 1, 6, 0)).toBe(0.3);
    // Two half steps match one full step (frame-rate independent).
    expect(damp(damp(0, 1, 6, 0.01), 1, 6, 0.01)).toBeCloseTo(damp(0, 1, 6, 0.02), 6);
  });

  it("arcs from a to b with the peak at the midpoint", () => {
    const out: [number, number, number] = [0, 0, 0];
    expect(arcPoint([0, 0, 0], [2, 0, 4], 1, 0)).toEqual([0, 0, 0]);
    expect(arcPoint([0, 0, 0], [2, 0, 4], 1, 1)).toEqual([2, 0, 4]);
    const mid = arcPoint([0, 0, 0], [2, 0, 4], 1, 0.5, out);
    expect(mid).toBe(out);
    expect(mid).toEqual([1, 1, 2]);
  });

  it("presses the stamp down, holds, and returns to exactly 0", () => {
    expect(stampPress(0)).toBe(0);
    expect(stampPress(STAMP_DOWN_S * 0.3)).toBeLessThan(stampPress(STAMP_DOWN_S * 0.7));
    expect(stampPress(STAMP_DOWN_S + 0.03)).toBe(1);
    expect(stampPress(STAMP_TOTAL_S)).toBe(0);
    expect(squash(0)).toEqual([1, 1]);
  });

  it("caps counts", () => {
    expect(capCount(Number.NaN, 5)).toBe(0);
    expect(capCount(-3, 5)).toBe(0);
    expect(capCount(3.7, 5)).toBe(3);
    expect(capCount(40, 12)).toBe(12);
  });

  it("lays out the lobby row symmetrically", () => {
    expect(lobbySlot(0, 1)[0]).toBe(LOBBY_CENTER[0]);
    const a = lobbySlot(0, 4);
    const d = lobbySlot(3, 4);
    expect(a[0] + d[0]).toBeCloseTo(LOBBY_CENTER[0] * 2, 10);
    expect(lobbySlot(1, 4)[0] - a[0]).toBeCloseTo(LOBBY_SPACING, 10);
    expect(lobbySlot(0, 50)).toEqual(lobbySlot(0, MAX_LOBBY));
  });

  it("stacks and hashes deterministically", () => {
    expect(stackOffset(3, 0.02)[1]).toBeCloseTo(0.06, 10);
    const h = hash01(7);
    expect(h).toBe(hash01(7));
    expect(h).toBeGreaterThanOrEqual(0);
    expect(h).toBeLessThan(1);
  });
});
