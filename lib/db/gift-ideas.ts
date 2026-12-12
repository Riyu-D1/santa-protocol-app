import { giftIdeaSchema, type GiftIdea, type GiftIdeaInsert, type GiftIdeaUpdate } from "../types/database";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { createTableHelper } from "./table-helper";

const base = createTableHelper<GiftIdea, GiftIdeaInsert, GiftIdeaUpdate>("gift_ideas", giftIdeaSchema);

export const giftIdeas = {
  ...base,
  async listForGiver(gameId: string, giverId: string, client?: DatabaseClient): Promise<GiftIdea[]> {
    const rows = await (client ?? getDatabaseClient()).selectMany("gift_ideas", {
      filters: [
        { column: "game_id", operator: "eq", value: gameId },
        { column: "giver_id", operator: "eq", value: giverId }
      ],
      orderBy: { column: "created_at", ascending: false }
    });
    return rows.map((row) => giftIdeaSchema.parse(row));
  }
};
