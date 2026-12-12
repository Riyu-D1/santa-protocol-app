"use client";

import type { SceneBeat, SceneSnapshot } from "../../../_lib/beats";

// OWNER: beats worker. Stub until replaced.
// Station effects driven by the current beat and snapshot: player snow globes, the giant phone and
// group chat, wish cards, scan beam, hat draw, poll board, payment stamps, reveal confetti.
export interface BeatsProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
}

export function Beats({ beat, snapshot }: BeatsProps) {
  void beat;
  void snapshot;
  return null;
}
