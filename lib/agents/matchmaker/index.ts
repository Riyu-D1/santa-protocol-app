import { NotImplementedError, type DrawExclusion, type DrawResult } from "../../types";

export function draw(players: string[], exclusions: DrawExclusion[], seed?: string): DrawResult {
  void players;
  void exclusions;
  void seed;
  throw new NotImplementedError("lib/agents/matchmaker", "draw");
}
