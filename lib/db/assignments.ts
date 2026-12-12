import { assignmentSchema, type Assignment, type AssignmentInsert, type AssignmentUpdate } from "../types/database";
import { createTableHelper } from "./table-helper";

export const assignments = createTableHelper<Assignment, AssignmentInsert, AssignmentUpdate>(
  "assignments",
  assignmentSchema
);
