"use client";

// OWNER: environment worker. Stub until replaced.
export interface SnowProps {
  /** Number of instanced flakes. */
  count?: number;
}

export function Snow({ count = 900 }: SnowProps) {
  void count;
  return null;
}
