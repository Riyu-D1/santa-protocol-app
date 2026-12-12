import { NotImplementedError, type GiftIdea } from "../../types";

export async function suggest(gameId: string, giverId: string): Promise<GiftIdea[]> {
  void gameId;
  void giverId;
  throw new NotImplementedError("lib/agents/giftscout", "suggest");
}
