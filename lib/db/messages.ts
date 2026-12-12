import { messageSchema, type Message, type MessageInsert, type MessageUpdate } from "../types/database";
import { createTableHelper } from "./table-helper";

export const messages = createTableHelper<Message, MessageInsert, MessageUpdate>("messages", messageSchema);
