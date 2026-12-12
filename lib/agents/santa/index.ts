import { NotImplementedError } from "../../types";

export async function reveal(gameId: string, deps?: unknown): Promise<void> {
  void gameId;
  void deps;
  throw new NotImplementedError("lib/agents/santa", "reveal");
}
