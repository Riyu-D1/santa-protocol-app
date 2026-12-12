import {
  guardianEventSchema,
  type GuardianEvent,
  type GuardianEventInsert,
  type GuardianEventUpdate
} from "../types/database";
import { createTableHelper } from "./table-helper";

export const guardianEvents = createTableHelper<GuardianEvent, GuardianEventInsert, GuardianEventUpdate>(
  "guardian_events",
  guardianEventSchema
);
