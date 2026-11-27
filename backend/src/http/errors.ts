import { z } from "zod";
import { LedgerError } from "../ledger/index";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "HttpError";
  }
}

export function parseBody<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new HttpError(422, "INVALID_BODY", detail);
  }
  return result.data;
}

/** Map a domain error code to an HTTP status. */
export function statusForLedgerError(code: string): number {
  switch (code) {
    case "EVENT_NOT_FOUND":
      return 404;
    case "DUPLICATE_KEY_MISMATCH":
    case "STALE_REVISION":
    case "ALREADY_REVERSED":
    case "SEQUENCE_GAP":
      return 409;
    case "INVALID_LINE":
    case "INVALID_QUANTITY":
    case "INVALID_RATE":
    case "INVALID_AMOUNT":
    case "INVALID_UNIT":
    case "INVALID_METHOD":
    case "INVALID_DATE":
    case "EMPTY_LINES":
    case "AMOUNT_OVERFLOW":
    case "UNSUPPORTED_CURRENCY":
    case "OVERPAYMENT":
    case "ZERO_SETTLEMENT":
    case "SETTLEMENT_MISMATCH":
    case "NEGATIVE_BALANCE":
    case "CANNOT_REVERSE_REVERSAL":
    case "INVALID_REVERSAL":
      return 422;
    default:
      return 400;
  }
}

export function errorBody(error: unknown): { status: number; body: Record<string, unknown> } {
  if (error instanceof HttpError) {
    return { status: error.status, body: { error: error.code, message: error.message } };
  }
  if (error instanceof LedgerError) {
    return {
      status: statusForLedgerError(error.code),
      body: { error: error.code, message: error.message, details: error.details },
    };
  }
  return { status: 500, body: { error: "INTERNAL", message: "Unexpected server error." } };
}
