import { agentRunSchema, type AgentRun, type AgentRunInsert, type AgentRunUpdate } from "../types/database";
import { createTableHelper } from "./table-helper";

export const agentRuns = createTableHelper<AgentRun, AgentRunInsert, AgentRunUpdate>(
  "agent_runs",
  agentRunSchema
);
