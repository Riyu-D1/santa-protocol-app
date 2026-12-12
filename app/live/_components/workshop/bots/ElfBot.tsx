"use client";

import type { ThreeElements } from "@react-three/fiber";
import type { WorkshopAgentId } from "../../../_lib/workshop";
import type { BotState } from "../scene/layout";

// OWNER: bots worker. Stub until replaced.
export interface ElfBotProps extends Omit<ThreeElements["group"], "ref"> {
  agent: WorkshopAgentId;
  /** Read every frame through a ref by the bot itself; parent updates it. */
  stateRef: { current: BotState };
  /** Whether the bot holds a glowing gift box. */
  carryingRef?: { current: boolean };
}

export function ElfBot({ agent, stateRef, carryingRef, ...group }: ElfBotProps) {
  void agent;
  void stateRef;
  void carryingRef;
  return (
    <group {...group}>
      <mesh position={[0, 0.6, 0]}>
        <capsuleGeometry args={[0.3, 0.6, 4, 12]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
    </group>
  );
}
