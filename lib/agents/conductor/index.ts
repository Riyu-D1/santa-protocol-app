import { NotImplementedError, type InternalEvent } from "../../types";

export async function handleEvent(event: InternalEvent): Promise<void> {
  void event;
  throw new NotImplementedError("lib/agents/conductor", "handleEvent");
}
