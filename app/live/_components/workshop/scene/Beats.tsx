"use client";

import type { SceneBeat, SceneSnapshot } from "../../../_lib/beats";
import { HatDraw } from "./beats/HatDraw";
import { Payments } from "./beats/Payments";
import { Players } from "./beats/Players";
import { PollBoard } from "./beats/PollBoard";
import { Reveal } from "./beats/Reveal";
import { ScanBeam } from "./beats/ScanBeam";
import { WishCards } from "./beats/WishCards";

// Station effects driven by the current beat and the snapshot so far: player snow globes, the giant
// phone and group chat, wish cards, scan beam, hat draw, poll board, payment stamps and host-controlled pair cards.
// Each part reads only counts and labels from the snapshot; pairs appear only after the host reveals them.
export interface BeatsProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
}

export function Beats({ beat, snapshot }: BeatsProps) {
  return (
    <group name="beats">
      <Players beat={beat} snapshot={snapshot} />
      <WishCards beat={beat} snapshot={snapshot} />
      <ScanBeam beat={beat} snapshot={snapshot} />
      <HatDraw beat={beat} snapshot={snapshot} />
      <PollBoard beat={beat} snapshot={snapshot} />
      <Payments beat={beat} snapshot={snapshot} />
      <Reveal beat={beat} snapshot={snapshot} />
    </group>
  );
}
