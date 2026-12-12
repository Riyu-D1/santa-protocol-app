"use client";

// OWNER: environment worker. Stub until replaced.
export interface EnvironmentProps {
  /** Fewer props/lights for weaker GPUs. */
  lowDetail?: boolean;
}

export function Environment({ lowDetail = false }: EnvironmentProps) {
  void lowDetail;
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[20, 14]} />
      <meshStandardMaterial color="#ffffff" />
    </mesh>
  );
}
