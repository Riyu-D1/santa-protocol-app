import "server-only";

import type { DatabaseClient } from "../db/client";
import { agentEvents } from "../db/agent-events";
import type { AgentName } from "../types";
import { isPublicWorkshopSummary, workshopSummary, type WorkshopKind } from "./summary";

const oncePerGame = new Set<WorkshopKind>(["group_created", "draw", "budget"]);

export async function recordWorkshopEvent(input: {
  gameId: string;
  agent: AgentName;
  kind: WorkshopKind;
  count?: number | null;
  client?: DatabaseClient;
}): Promise<void> {
  try {
    const summary = workshopSummary(input.kind, input.count ?? null);
    if (!isPublicWorkshopSummary(summary)) return;
    const existing = await agentEvents.listByGame(input.gameId, input.client);
    const duplicate = existing.some((row) => {
      if (row.kind !== input.kind) return false;
      if (oncePerGame.has(input.kind)) return true;
      return row.summary === summary;
    });
    if (duplicate) return;
    await agentEvents.create(
      {
        game_id: input.gameId,
        agent: input.agent,
        kind: input.kind,
        summary
      },
      input.client
    );
  } catch {
    // A missing table or a rejected row must not stop the game.
  }
}
