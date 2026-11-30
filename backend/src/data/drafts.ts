import type { Db } from "../db/client";
import { HttpError } from "../http/errors";
import {
  LedgerError,
  MAX_AMOUNT_PAISE,
  MAX_UNIT_PRICE_PAISE,
  PAYMENT_METHODS,
  PurchaseDraft,
  UNITS,
  assertEffectiveAt,
  type CommitResult,
  type PaymentMethod,
} from "../ledger/index";
import { commitCommandInTx, getSummary, type CommandBody } from "./ledger";

export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export interface DraftLineInput {
  description: string;
  quantity: string;
  unit: string;
  unitPricePaise: string;
}

export type DraftPayload =
  | {
      kind: "purchase";
      effectiveAt: string;
      lines: DraftLineInput[];
    }
  | {
      kind: "payment";
      effectiveAt: string;
      amountPaise: string;
      method: PaymentMethod;
      reference?: string;
    }
  | {
      kind: "settle_all";
      effectiveAt: string;
      method: PaymentMethod;
      assertedAmountPaise?: string;
      reference?: string;
    };

export interface DraftUncertainty {
  field: string;
  reason: string;
}

export interface DraftRow {
  id: string;
  ledger_id: string;
  actor_id: string;
  kind: "purchase" | "payment" | "settle_all";
  revision: number;
  base_ledger_version: number;
  transcript: string | null;
  payload: DraftPayload;
  uncertainties: DraftUncertainty[];
  status: "open" | "committed" | "cancelled";
  committed_command_id: string | null;
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
}

export interface DraftPreview {
  id: string;
  ledgerId: string;
  kind: "purchase" | "payment" | "settle_all";
  revision: number;
  baseLedgerVersion: number;
  currentLedgerVersion: number;
  transcript: string | null;
  payload: DraftPayload;
  uncertainties: DraftUncertainty[];
  calculatedTotalPaise: string;
  currentBalancePaise: string;
  projectedBalancePaise: string;
  status: "open" | "committed" | "cancelled";
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

function computePreviewAmounts(
  payload: DraftPayload,
  currentBalancePaise: bigint,
): { calculatedTotalPaise: bigint; projectedBalancePaise: bigint } {
  assertEffectiveAt(payload.effectiveAt);
  if (payload.kind === "purchase") {
    for (const line of payload.lines) {
      if (line.description.trim().length === 0) {
        throw new LedgerError("INVALID_LINE", "Line description is required.");
      }
      if (!UNITS.includes(line.unit)) {
        throw new LedgerError("INVALID_UNIT", `Unsupported unit "${line.unit}".`);
      }
      const unitPrice = BigInt(line.unitPricePaise);
      if (unitPrice <= 0n || unitPrice > MAX_UNIT_PRICE_PAISE) {
        throw new LedgerError("INVALID_RATE", "Unit price is out of bounds.");
      }
    }
    const draft = new PurchaseDraft({
      lines: payload.lines.map((line) => ({
        description: line.description.trim(),
        quantity: line.quantity,
        unit: line.unit,
        unitPricePaise: BigInt(line.unitPricePaise),
      })),
    });
    const total = draft.totalPaise();
    if (total > MAX_AMOUNT_PAISE) {
      throw new LedgerError("AMOUNT_OVERFLOW", "Purchase total exceeds the supported maximum.");
    }
    return {
      calculatedTotalPaise: total,
      projectedBalancePaise: currentBalancePaise + total,
    };
  }
  if (!PAYMENT_METHODS.includes(payload.method)) {
    throw new LedgerError("INVALID_METHOD", "Unsupported payment method.");
  }
  if (payload.kind === "payment") {
    const amount = BigInt(payload.amountPaise);
    if (amount <= 0n || amount > MAX_AMOUNT_PAISE) {
      throw new LedgerError("INVALID_AMOUNT", "Payment amount is out of bounds.");
    }
    return {
      calculatedTotalPaise: amount,
      projectedBalancePaise: currentBalancePaise - amount,
    };
  }
  if (payload.assertedAmountPaise !== undefined) {
    const asserted = BigInt(payload.assertedAmountPaise);
    if (asserted <= 0n || asserted > MAX_AMOUNT_PAISE) {
      throw new LedgerError("INVALID_AMOUNT", "Asserted amount is out of bounds.");
    }
  }
  return {
    calculatedTotalPaise: currentBalancePaise,
    projectedBalancePaise: 0n,
  };
}

function parseJsonb<T>(value: T | string): T {
  return typeof value === "string" ? (JSON.parse(value) as T) : value;
}

function toPreview(
  row: DraftRow,
  summary: { version: number; balancePaise: string },
): DraftPreview {
  const payload = parseJsonb<DraftPayload>(row.payload);
  const uncertainties = parseJsonb<DraftUncertainty[]>(row.uncertainties ?? []);
  const currentBalance = BigInt(summary.balancePaise);
  const { calculatedTotalPaise, projectedBalancePaise } = computePreviewAmounts(
    payload,
    currentBalance,
  );
  return {
    id: row.id,
    ledgerId: row.ledger_id,
    kind: row.kind,
    revision: row.revision,
    baseLedgerVersion: row.base_ledger_version,
    currentLedgerVersion: summary.version,
    transcript: row.transcript,
    payload,
    uncertainties,
    calculatedTotalPaise: calculatedTotalPaise.toString(),
    currentBalancePaise: currentBalance.toString(),
    projectedBalancePaise: projectedBalancePaise.toString(),
    status: row.status,
    expiresAt: row.expires_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function createDraft(
  db: Db,
  input: {
    ledgerId: string;
    actorUserId: string;
    transcript?: string | null;
    payload: DraftPayload;
    uncertainties?: DraftUncertainty[];
  },
): Promise<DraftPreview> {
  const summary = await getSummary(db, input.ledgerId);
  if (!summary) throw new HttpError(404, "NOT_FOUND", "Ledger not found.");

  computePreviewAmounts(input.payload, BigInt(summary.balancePaise));
  const expiresAt = new Date(Date.now() + DRAFT_TTL_MS);

  const rows = await db<DraftRow[]>`
    INSERT INTO drafts (
      ledger_id, actor_id, kind, revision, base_ledger_version,
      transcript, payload, uncertainties, expires_at
    ) VALUES (
      ${input.ledgerId},
      ${input.actorUserId},
      ${input.payload.kind},
      1,
      ${summary.version},
      ${input.transcript ?? null},
      ${JSON.stringify(input.payload)}::jsonb,
      ${JSON.stringify(input.uncertainties ?? [])}::jsonb,
      ${expiresAt}
    )
    RETURNING *
  `;
  const row = rows[0];
  if (!row) throw new Error("Failed to create draft");
  return toPreview(row, summary);
}

export async function listOpenDrafts(
  db: Db,
  ledgerId: string,
  actorUserId: string,
): Promise<DraftPreview[]> {
  const summary = await getSummary(db, ledgerId);
  if (!summary) throw new HttpError(404, "NOT_FOUND", "Ledger not found.");

  const rows = await db<DraftRow[]>`
    SELECT * FROM drafts
    WHERE ledger_id = ${ledgerId}
      AND actor_id = ${actorUserId}
      AND status = 'open'
      AND expires_at > now()
    ORDER BY updated_at DESC
    LIMIT 50
  `;
  return rows.map((row) => toPreview(row, summary));
}

export async function getDraftRow(db: Db, draftId: string): Promise<DraftRow | null> {
  const rows = await db<DraftRow[]>`SELECT * FROM drafts WHERE id = ${draftId}`;
  return rows[0] ?? null;
}

export async function getDraftPreview(
  db: Db,
  draft: DraftRow,
): Promise<DraftPreview> {
  const summary = await getSummary(db, draft.ledger_id);
  if (!summary) throw new HttpError(404, "NOT_FOUND", "Ledger not found.");
  return toPreview(draft, summary);
}

export async function updateDraft(
  db: Db,
  draft: DraftRow,
  patch: {
    transcript?: string | null;
    payload?: DraftPayload;
    uncertainties?: DraftUncertainty[];
  },
): Promise<DraftPreview> {
  if (draft.status !== "open") {
    throw new HttpError(409, "DRAFT_CLOSED", "Only open drafts can be edited.");
  }
  if (draft.expires_at.getTime() <= Date.now()) {
    throw new HttpError(410, "DRAFT_EXPIRED", "This draft has expired.");
  }

  const summary = await getSummary(db, draft.ledger_id);
  if (!summary) throw new HttpError(404, "NOT_FOUND", "Ledger not found.");

  const existingPayload = parseJsonb<DraftPayload>(draft.payload);
  const existingUncertainties = parseJsonb<DraftUncertainty[]>(draft.uncertainties ?? []);
  const nextPayload = patch.payload ?? existingPayload;
  computePreviewAmounts(nextPayload, BigInt(summary.balancePaise));

  const nextTranscript =
    patch.transcript !== undefined ? patch.transcript : draft.transcript;
  const nextUncertainties =
    patch.uncertainties !== undefined ? patch.uncertainties : existingUncertainties;
  const expiresAt = new Date(Date.now() + DRAFT_TTL_MS);

  const rows = await db<DraftRow[]>`
    UPDATE drafts SET
      kind                = ${nextPayload.kind},
      revision            = revision + 1,
      base_ledger_version = ${summary.version},
      transcript          = ${nextTranscript},
      payload             = ${JSON.stringify(nextPayload)}::jsonb,
      uncertainties       = ${JSON.stringify(nextUncertainties)}::jsonb,
      expires_at          = ${expiresAt},
      updated_at          = now()
    WHERE id = ${draft.id}
      AND status = 'open'
      AND revision = ${draft.revision}
      AND expires_at > now()
    RETURNING *
  `;
  const updated = rows[0];
  if (!updated) {
    throw new HttpError(
      409,
      "STALE_DRAFT_REVISION",
      "Draft changed, closed, or expired during update.",
    );
  }
  return toPreview(updated, summary);
}

export async function cancelDraft(db: Db, draftId: string): Promise<void> {
  await db`
    UPDATE drafts SET status = 'cancelled', updated_at = now()
    WHERE id = ${draftId} AND status = 'open'
  `;
}

function toCommandBody(payload: DraftPayload, actorId: string): CommandBody {
  if (payload.kind === "purchase") {
    return {
      type: "purchase",
      actorId,
      currency: "INR",
      effectiveAt: payload.effectiveAt,
      lines: payload.lines.map((line) => ({
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        unitPricePaise: BigInt(line.unitPricePaise),
      })),
    };
  }
  if (payload.kind === "payment") {
    return {
      type: "payment",
      actorId,
      currency: "INR",
      effectiveAt: payload.effectiveAt,
      amountPaise: BigInt(payload.amountPaise),
      method: payload.method,
      ...(payload.reference ? { reference: payload.reference } : {}),
    };
  }
  return {
    type: "settle_all",
    actorId,
    currency: "INR",
    effectiveAt: payload.effectiveAt,
    method: payload.method,
    ...(payload.assertedAmountPaise
      ? { assertedAmountPaise: BigInt(payload.assertedAmountPaise) }
      : {}),
    ...(payload.reference ? { reference: payload.reference } : {}),
  };
}

export async function confirmDraft(
  db: Db,
  draft: DraftRow,
  input: {
    actorUserId: string;
    idempotencyKey: string;
    revision: number;
    expectedVersion: number;
  },
): Promise<CommitResult> {
  return db.begin(async (tx) => {
    const lockedRows = await tx<DraftRow[]>`
      SELECT * FROM drafts WHERE id = ${draft.id} FOR UPDATE
    `;
    const locked = lockedRows[0];
    if (!locked) {
      throw new HttpError(404, "NOT_FOUND", "Draft not found.");
    }

    const isSameIdempotencyReplay =
      locked.status === "committed" && locked.committed_command_id === input.idempotencyKey;

    if (!isSameIdempotencyReplay) {
      if (locked.status !== "open") {
        throw new HttpError(
          409,
          "DRAFT_CLOSED",
          "This draft has already been closed or committed.",
        );
      }
      if (locked.expires_at.getTime() <= Date.now()) {
        throw new HttpError(410, "DRAFT_EXPIRED", "This draft has expired. Please review again.");
      }
      if (locked.revision !== input.revision) {
        throw new HttpError(
          409,
          "STALE_DRAFT_REVISION",
          "Draft changed after preview. Review the latest revision before confirming.",
        );
      }
      const uncertainties = parseJsonb<DraftUncertainty[]>(locked.uncertainties ?? []);
      if (uncertainties.length > 0) {
        throw new HttpError(
          422,
          "DRAFT_NEEDS_CLARIFICATION",
          "Resolve all unclear fields before confirming this draft.",
        );
      }
    }

    const payload = parseJsonb<DraftPayload>(locked.payload);
    const result = await commitCommandInTx(tx as unknown as Db, {
      ledgerId: locked.ledger_id,
      actorUserId: input.actorUserId,
      idempotencyKey: input.idempotencyKey,
      body: toCommandBody(payload, input.actorUserId),
      expectedVersion: input.expectedVersion,
    });

    if (!isSameIdempotencyReplay) {
      await tx`
        UPDATE drafts SET
          status = 'committed',
          committed_command_id = ${input.idempotencyKey},
          updated_at = now()
        WHERE id = ${locked.id}
      `;
    }

    return result;
  }) as Promise<CommitResult>;
}
