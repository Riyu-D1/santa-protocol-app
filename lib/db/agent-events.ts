import { agentEventSchema, type AgentEvent, type AgentEventInsert } from "../types/database";
import { createTableHelper } from "./table-helper";

export const agentEvents = createTableHelper<AgentEvent, AgentEventInsert, Partial<AgentEventInsert>>(
  "agent_events",
  agentEventSchema
);
