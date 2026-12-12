import { agentcardSchema, type Agentcard, type AgentcardInsert, type AgentcardUpdate } from "../types/database";
import { createTableHelper } from "./table-helper";

export const agentcards = createTableHelper<Agentcard, AgentcardInsert, AgentcardUpdate>(
  "agentcards",
  agentcardSchema
);
