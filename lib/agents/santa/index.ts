import { NotImplementedError } from "../../types";

export async function reveal(gameId: string): Promise<void> {
  void gameId;
  throw new NotImplementedError("lib/agents/santa", "reveal");
}
