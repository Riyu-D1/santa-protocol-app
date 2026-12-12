import { NotImplementedError, type InternalEvent } from "../../types";

export function shouldAnswerGroupMessage(text: string): boolean {
  void text;
  return false;
}

export async function handleEvent(event: InternalEvent, deps?: unknown): Promise<void> {
  void event;
  void deps;
  throw new NotImplementedError("lib/agents/conductor", "handleEvent");
}
