export type AiOperation = "describeImage" | "transcribe" | "structured" | "reply";

export class AiRequestError extends Error {
  readonly op: AiOperation;

  constructor(op: AiOperation, message: string) {
    super(message);
    this.name = "AiRequestError";
    this.op = op;
  }
}

export function assertServer(op: AiOperation): void {
  if (typeof window !== "undefined") {
    throw new AiRequestError(op, "lib/ai can only run on the server");
  }
}
