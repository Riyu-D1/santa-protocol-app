export class NotImplementedError extends Error {
  constructor(module: string, functionName: string) {
    super(`NotImplemented: ${module}.${functionName}`);
    this.name = "NotImplemented";
  }
}

export class NoValidDrawError extends Error {
  readonly code = "NO_VALID_DRAW";

  constructor() {
    super("NO_VALID_DRAW");
    this.name = "NoValidDrawError";
  }
}
