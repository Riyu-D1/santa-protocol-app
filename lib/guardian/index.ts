import { NotImplementedError, type GuardianContext, type GuardianInput, type GuardianResult } from "../types";

export function checkOutbound(input: GuardianInput, context: GuardianContext): GuardianResult {
  void input;
  void context;
  throw new NotImplementedError("lib/guardian", "checkOutbound");
}
