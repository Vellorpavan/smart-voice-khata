export type LedgerId = string;
export type EventId = string;
export type ActorId = string;
export type CommandId = string;

export type PaymentMethod = "cash" | "phonepe" | "bank_transfer" | "other";

export const PAYMENT_METHODS: readonly PaymentMethod[] = [
  "cash",
  "phonepe",
  "bank_transfer",
  "other",
];

/** Units accepted for a purchase line. Unknown units are rejected, not coerced. */
export const UNITS: readonly string[] = [
  "bag",
  "kg",
  "quintal",
  "tonne",
  "litre",
  "piece",
  "box",
  "packet",
  "dozen",
  "sack",
  "bundle",
];

export type EventKind = "purchase" | "payment" | "reversal";

export interface PurchaseLine {
  description: string;
  quantityMilli: bigint;
  unit: string;
  unitPricePaise: bigint;
  lineTotalPaise: bigint;
}

/**
 * A committed, immutable ledger event. `sequence` is gap-free and monotonic per
 * ledger. `signedDeltaPaise` is positive for debt-increasing events (purchases)
 * and negative for debt-reducing events (payments, reversals of purchases).
 */
export interface LedgerEvent {
  id: EventId;
  ledgerId: LedgerId;
  sequence: number;
  kind: EventKind;
  signedDeltaPaise: bigint;
  /** User-supplied effective instant (ISO-8601 with offset). */
  effectiveAt: string;
  /** Server-authoritative recorded instant (ISO-8601 UTC). */
  recordedAt: string;
  actorId: ActorId;
  commandId: CommandId;
  /** Hash of the originating command, retained so replay can rebuild idempotency. */
  commandHash: string;
  /** For kind "reversal": the event being reversed. */
  reversesEventId?: EventId;
  /** Human-readable reason, required for reversals. */
  reason?: string;
  /** Purchase detail. */
  purchaseLines?: PurchaseLine[];
  /** Payment detail. */
  paymentMethod?: PaymentMethod;
  /** Optional payment reference (e.g. UPI txn id), never provider-verified. */
  paymentReference?: string;
}

export interface PurchaseLineInput {
  description: string;
  quantity: string;
  unit: string;
  unitPricePaise: bigint;
}

export interface PurchaseCommand {
  type: "purchase";
  commandId: CommandId;
  actorId: ActorId;
  currency: "INR";
  effectiveAt: string;
  lines: PurchaseLineInput[];
}

export interface PaymentCommand {
  type: "payment";
  commandId: CommandId;
  actorId: ActorId;
  currency: "INR";
  effectiveAt: string;
  amountPaise: bigint;
  method: PaymentMethod;
  reference?: string;
}

/**
 * "Clear all" intent. The caller may pass the amount the user actually said;
 * if it does not equal the real outstanding balance the commit is refused.
 */
export interface SettleAllCommand {
  type: "settle_all";
  commandId: CommandId;
  actorId: ActorId;
  currency: "INR";
  effectiveAt: string;
  method: PaymentMethod;
  /** Optional asserted amount, used to detect "paid 3000, clear everything" contradictions. */
  assertedAmountPaise?: bigint;
  reference?: string;
}

export type Command = PurchaseCommand | PaymentCommand | SettleAllCommand;

export interface CommitResult {
  commandId: CommandId;
  eventIds: EventId[];
  events: LedgerEvent[];
  balancePaise: bigint;
  /** Last sequence after the commit. */
  sequence: number;
  /** True when an identical command was replayed rather than re-applied. */
  replayed: boolean;
}

export interface CorrectionInput {
  commandId: CommandId;
  actorId: ActorId;
  /** Event being corrected. */
  targetEventId: EventId;
  /** Required explanation, stored on the reversal event. */
  reason: string;
  effectiveAt: string;
  /** Replacement event to post in the same atomic transaction. */
  replacement: PurchaseCommand | PaymentCommand;
}
