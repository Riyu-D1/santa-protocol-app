"use client";

import type { SceneBeat, SceneSnapshot } from "../../../_lib/beats";

// OWNER: bots worker. Stub until replaced.
// Renders the 5 ElfBots, runs their state machine from the current beat, carries gift boxes on
// handoff, shows the speech bubble over the acting bot, writes runtime.bots/botStates/focus, and
// includes the CameraRig that eases the camera toward runtime.focus.
export interface CastProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
  /** Called when any bot enters or leaves the handoff state (true while a handoff is in progress). */
  onHandoff?: (active: boolean) => void;
}

export function Cast({ beat, snapshot, onHandoff }: CastProps) {
  void beat;
  void snapshot;
  void onHandoff;
  return null;
}
