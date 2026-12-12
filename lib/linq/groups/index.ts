import { NotImplementedError } from "../../types";

export async function createGameChat(gameId: string, playerIds: string[], openingText: string): Promise<string> {
  void gameId;
  void playerIds;
  void openingText;
  throw new NotImplementedError("lib/linq/groups", "createGameChat");
}
