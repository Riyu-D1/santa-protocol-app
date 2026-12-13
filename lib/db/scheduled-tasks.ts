import {
  scheduledTaskSchema,
  type ScheduledTask,
  type ScheduledTaskInsert,
  type ScheduledTaskUpdate
} from "../types/database";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { isUniqueViolation } from "./errors";
import { createTableHelper } from "./table-helper";
import { casUpdate } from "./cas";

const base = createTableHelper<ScheduledTask, ScheduledTaskInsert, ScheduledTaskUpdate>("scheduled_tasks", scheduledTaskSchema);

/**
 * Scheduled wake-up tasks. Anything that must happen in the future exists as
 * a row (draw at join deadline, auto-finish, retention), so a cold or crashed
 * serverless instance never loses the future. Cancellation is a conditional
 * update from queued, so a firing task and a cancelling writer cannot both win.
 */

async function schedule(input: ScheduledTaskInsert, client?: DatabaseClient): Promise<ScheduledTask> {
  const db = client ?? getDatabaseClient();
  const values: ScheduledTaskInsert = {
    game_id: null,
    status: "queued",
    attempts: 0,
    dedupe_key: null,
    last_error: null,
    ...input
  };
  try {
    return await base.create(values, db);
  } catch (error) {
    if (!isUniqueViolation(error) || !values.dedupe_key) throw error;
    const existing = await db.selectOneBy("scheduled_tasks", "dedupe_key", values.dedupe_key);
    if (!existing) throw error;
    return scheduledTaskSchema.parse(existing);
  }
}

async function claim(id: string, client?: DatabaseClient): Promise<ScheduledTask | null> {
  const db = client ?? getDatabaseClient();
  const updated = await casUpdate(
    "scheduled_tasks",
    { status: "claimed" },
    [
      { column: "id", operator: "eq", value: id },
      { column: "status", operator: "eq", value: "queued" }
    ],
    db
  );
  if (updated === 0) return null;
  const row = await db.selectById("scheduled_tasks", id);
  return row ? scheduledTaskSchema.parse(row) : null;
}

async function cancel(id: string, client?: DatabaseClient): Promise<boolean> {
  const db = client ?? getDatabaseClient();
  const updated = await casUpdate(
    "scheduled_tasks",
    { status: "cancelled" },
    [
      { column: "id", operator: "eq", value: id },
      { column: "status", operator: "eq", value: "queued" }
    ],
    db
  );
  return updated > 0;
}

async function cancelByGame(gameId: string, kind: string, client?: DatabaseClient): Promise<number> {
  const db = client ?? getDatabaseClient();
  return casUpdate(
    "scheduled_tasks",
    { status: "cancelled" },
    [
      { column: "game_id", operator: "eq", value: gameId },
      { column: "kind", operator: "eq", value: kind },
      { column: "status", operator: "eq", value: "queued" }
    ],
    db
  );
}

async function listDue(nowIso: string, limit = 25, client?: DatabaseClient): Promise<ScheduledTask[]> {
  const db = client ?? getDatabaseClient();
  const rows = await db.selectMany("scheduled_tasks", {
    filters: [
      { column: "status", operator: "eq", value: "queued" },
      { column: "run_at", operator: "lte", value: nowIso }
    ],
    orderBy: { column: "run_at", ascending: true },
    limit
  });
  return rows.map((row) => scheduledTaskSchema.parse(row));
}

export const scheduledTasks = { ...base, schedule, claim, cancel, cancelByGame, listDue };
