import type { DatabaseClient } from "../../db/client";
import { recordWorkshopEvent } from "../../workshop/record";

export async function announceDraw(gameId: string, pairCount: number, client?: DatabaseClient): Promise<void> {
  if (pairCount < 1) return;
  await recordWorkshopEvent({
    gameId,
    agent: "matchmaker",
    kind: "draw",
    count: pairCount,
    client
  });
}
