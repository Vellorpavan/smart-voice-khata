/**
 * Typed domain errors. Every rejection path in the ledger raises a LedgerError
 * with a stable machine code so API/UI layers can map them without string matching.
 */
export type LedgerErrorCode =
  | "INVALID_LINE"
  | "INVALID_QUANTITY"
  | "INVALID_RATE"
  | "INVALID_AMOUNT"
  | "INVALID_UNIT"
  | "INVALID_METHOD"
  | "INVALID_DATE"
  | "EMPTY_LINES"
  | "AMOUNT_OVERFLOW"
  | "UNSUPPORTED_CURRENCY"
  | "OVERPAYMENT"
  | "ZERO_SETTLEMENT"
  | "SETTLEMENT_MISMATCH"
  | "NEGATIVE_BALANCE"
  | "STALE_REVISION"
  | "DUPLICATE_KEY_MISMATCH"
  | "EVENT_NOT_FOUND"
  | "ALREADY_REVERSED"
  | "CANNOT_REVERSE_REVERSAL"
  | "SEQUENCE_GAP"
  | "INVALID_REVERSAL";

export class LedgerError extends Error {
  readonly code: LedgerErrorCode;
  readonly details: Record<string, unknown>;

  constructor(code: LedgerErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "LedgerError";
    this.code = code;
    this.details = details;
  }
}

export function isLedgerError(value: unknown, code?: LedgerErrorCode): value is LedgerError {
  return value instanceof LedgerError && (code === undefined || value.code === code);
}
