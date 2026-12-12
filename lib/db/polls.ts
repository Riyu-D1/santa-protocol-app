import { pollSchema, type Poll, type PollInsert, type PollUpdate } from "../types/database";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { createTableHelper } from "./table-helper";

const base = createTableHelper<Poll, PollInsert, PollUpdate>("polls", pollSchema);

export const polls = {
  ...base,
  async getByLinqMessageId(linqMessageId: string, client?: DatabaseClient): Promise<Poll | null> {
    const row = await (client ?? getDatabaseClient()).selectOneBy("polls", "linq_message_id", linqMessageId);
    return row === null ? null : pollSchema.parse(row);
  }
};
