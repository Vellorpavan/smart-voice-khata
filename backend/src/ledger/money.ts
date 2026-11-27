import { LedgerError } from "./errors";

/**
 * Money and quantity primitives.
 *
 * Rules enforced here (see ledger.md):
 *  - INR only for MVP.
 *  - Money is an integer number of paise held in a bigint. Never a float.
 *  - Quantity is a decimal string with at most 3 fractional digits, held as
 *    integer "milli-units" (quantity x 1000) so multiplication stays exact.
 *  - Bounds are explicit and adjustable; they are a policy choice, not a fact.
 */
export const CURRENCY = "INR" as const;

export const PAISE_PER_RUPEE = 100n;
export const QUANTITY_SCALE = 1000n; // 3 fractional quantity digits

/** 1,000,000.000 units. */
export const MAX_QUANTITY_MILLI = 1_000_000_000n;
/** ₹1,00,00,000 (one crore) per unit. */
export const MAX_UNIT_PRICE_PAISE = 1_000_000_000n;
/** ₹1,00,00,00,000 (one hundred crore) per event. */
export const MAX_AMOUNT_PAISE = 100_000_000_000n;

const QTY_RE = /^(\d{1,9})(?:\.(\d{1,3}))?$/;
const RUPEE_RE = /^(\d{1,12})(?:\.(\d{1,2}))?$/;
// Effective timestamps must carry an explicit offset so ordering is unambiguous.
const ISO_WITH_OFFSET_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

/** Parse a user-facing quantity string ("10", "10.5", "0.250") into milli-units. */
export function parseQuantity(input: string): bigint {
  const s = input.trim();
  if (s.length === 0) {
    throw new LedgerError("INVALID_QUANTITY", "Quantity is required.", { input });
  }
  const m = QTY_RE.exec(s);
  if (!m) {
    throw new LedgerError(
      "INVALID_QUANTITY",
      "Quantity must be a positive decimal with at most 3 fractional digits.",
      { input },
    );
  }
  const whole = BigInt(m[1] as string);
  const frac = (m[2] ?? "").padEnd(3, "0");
  const milli = whole * QUANTITY_SCALE + BigInt(frac);
  if (milli <= 0n) {
    throw new LedgerError("INVALID_QUANTITY", "Quantity must be greater than zero.", { input });
  }
  if (milli > MAX_QUANTITY_MILLI) {
    throw new LedgerError("INVALID_QUANTITY", "Quantity exceeds the supported maximum.", {
      input,
      maxMilli: MAX_QUANTITY_MILLI.toString(),
    });
  }
  return milli;
}

/** Render milli-units back to a canonical decimal string. */
export function formatQuantity(milli: bigint): string {
  const negative = milli < 0n;
  const abs = negative ? -milli : milli;
  const whole = abs / QUANTITY_SCALE;
  const frac = (abs % QUANTITY_SCALE).toString().padStart(3, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/** Parse a rupee amount typed by a human ("250", "250.50", "1,00,000") into paise. */
export function parseRupeesToPaise(input: string): bigint {
  const s = input.replace(/[,\s]/g, "").trim();
  if (s.length === 0) {
    throw new LedgerError("INVALID_AMOUNT", "Amount is required.", { input });
  }
  if (s.startsWith("-")) {
    throw new LedgerError("INVALID_AMOUNT", "Amount cannot be negative.", { input });
  }
  const m = RUPEE_RE.exec(s);
  if (!m) {
    throw new LedgerError(
      "INVALID_AMOUNT",
      "Amount must be a non-negative decimal with at most 2 fractional digits.",
      { input },
    );
  }
  const whole = BigInt(m[1] as string);
  const frac = (m[2] ?? "").padEnd(2, "0");
  const paise = whole * PAISE_PER_RUPEE + BigInt(frac);
  if (paise > MAX_AMOUNT_PAISE) {
    throw new LedgerError("AMOUNT_OVERFLOW", "Amount exceeds the supported maximum.", {
      input,
      maxPaise: MAX_AMOUNT_PAISE.toString(),
    });
  }
  return paise;
}

/** Group digits in the Indian numbering system: 1,00,000. */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  let rest = digits.slice(0, -3);
  const groups: string[] = [];
  while (rest.length > 2) {
    groups.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest.length > 0) groups.unshift(rest);
  return `${groups.join(",")},${last3}`;
}

/** Format paise as "₹1,00,000.00". */
export function formatPaise(paise: bigint): string {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const rupees = abs / PAISE_PER_RUPEE;
  const remainder = abs % PAISE_PER_RUPEE;
  return `${negative ? "-" : ""}₹${groupIndian(rupees.toString())}.${remainder
    .toString()
    .padStart(2, "0")}`;
}

/** Format paise as "₹1,00,000" when the paise part is zero, else "₹1,00,000.50". */
export function formatPaiseCompact(paise: bigint): string {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const rupees = abs / PAISE_PER_RUPEE;
  const remainder = abs % PAISE_PER_RUPEE;
  const base = `${negative ? "-" : ""}₹${groupIndian(rupees.toString())}`;
  return remainder === 0n ? base : `${base}.${remainder.toString().padStart(2, "0")}`;
}

/** Validate an effective timestamp: parseable ISO-8601 with an explicit offset. */
export function assertEffectiveAt(value: string): string {
  if (typeof value !== "string" || !ISO_WITH_OFFSET_RE.test(value.trim())) {
    throw new LedgerError(
      "INVALID_DATE",
      "Effective date/time must be ISO-8601 with an explicit timezone offset.",
      { value },
    );
  }
  const trimmed = value.trim();
  if (Number.isNaN(Date.parse(trimmed))) {
    throw new LedgerError("INVALID_DATE", "Effective date/time is not a real instant.", {
      value,
    });
  }
  return trimmed;
}
