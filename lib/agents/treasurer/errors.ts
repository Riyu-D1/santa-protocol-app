export type TreasurerErrorCode =
  | "GAME_NOT_FOUND"
  | "GAME_CLOSED"
  | "CURRENCY_INVALID"
  | "CURRENCY_NOT_USD"
  | "AMOUNT_INVALID"
  | "AMOUNT_BELOW_LINQ_MINIMUM"
  | "AMOUNT_MISMATCH"
  | "CAP_INVALID"
  | "PAYMENT_NOT_FOUND"
  | "PAYMENT_MISMATCH"
  | "PAYMENT_NOT_REQUESTED"
  | "DEMO_MODE_REQUIRED"
  | "REFUSING_REAL_PAYMENT"
  | "RECONCILE_TARGET_REQUIRED"
  | "LINQ_CHARGES_DISABLED"
  | "LINQ_PAYMENT_REQUEST_FAILED"
  | "LINQ_RESPONSE_INVALID"
  | "LINQ_ID_MISMATCH";

export class TreasurerError extends Error {
  readonly code: TreasurerErrorCode;

  constructor(code: TreasurerErrorCode, message: string) {
    super(message);
    this.name = "TreasurerError";
    this.code = code;
  }
}
