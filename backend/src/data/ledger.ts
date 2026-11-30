import {
  Ledger,
  LedgerError,
  hashPayload,
  type Command,
  type CommitResult,
  type CorrectionInput,
  type LedgerEvent,
  type PaymentCommand,
  type PurchaseCommand,
  type PurchaseLine,
  type SettleAllCommand,
} from "../ledger/index";
import type { Db } from "../db/client";

export type CommandBody =
  | Omit<PurchaseCommand, "commandId">
  | Omit<PaymentCommand, "commandId">
  | Omit<SettleAllCommand, "commandId">;

export interface CorrectionBody {
  targetEventId: string;
  reason: string;
  effectiveAt: string;
  replacement: Omit<PurchaseCommand, "commandId"> | Omit<PaymentCommand, "commandId">;
}

export interface LedgerContextRow {
  ledgerId: string;
  relationshipId: string;
  relationshipStatus: "active" | "revoked";
  businessId: string;
  businessOwnerUserId: string;
  customerUserId: string;
  membershipRole: "owner" | "staff" | null;
}

interface EventRow {
  id: string;
  ledger_id: string;
  sequence: number;
  kind: "purchase" | "payment" | "reversal";
  signed_delta_paise: string;
  effective_at: Date | string;
  recorded_at: Date | string;
  actor_id: string;
  command_id: string;
  command_hash: string;
  reverses_event_id: string | null;
  reason: string | null;
  payment_method: string | null;
  payment_reference: string | null;
}

interface LineRow {
  event_id: string;
  line_no: number;
  description: string;
  quantity_milli: string;
  unit: string;
  unit_price_paise: string;
  line_total_paise: string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function hydrateLines(rows: LineRow[]): Map<string, PurchaseLine[]> {
  const byEvent = new Map<string, PurchaseLine[]>();
  for (const row of rows) {
    const list = byEvent.get(row.event_id) ?? [];
    list.push({
      description: row.description,
      quantityMilli: BigInt(row.quantity_milli),
      unit: row.unit,
      unitPricePaise: BigInt(row.unit_price_paise),
      lineTotalPaise: BigInt(row.line_total_paise),
    });
    byEvent.set(row.event_id, list);
  }
  return byEvent;
}

function hydrate(rows: EventRow[], lines: Map<string, PurchaseLine[]>): LedgerEvent[] {
  return rows.map((row) => {
    const event: LedgerEvent = {
      id: row.id,
      ledgerId: row.ledger_id,
      sequence: row.sequence,
      kind: row.kind,
      signedDeltaPaise: BigInt(row.signed_delta_paise),
      effectiveAt: toIso(row.effective_at),
      recordedAt: toIso(row.recorded_at),
      actorId: row.actor_id,
      commandId: row.command_id,
      commandHash: row.command_hash,
      ...(row.reverses_event_id ? { reversesEventId: row.reverses_event_id } : {}),
      ...(row.reason ? { reason: row.reason } : {}),
      ...(row.payment_method
        ? { paymentMethod: row.payment_method as LedgerEvent["paymentMethod"] }
        : {}),
      ...(row.payment_reference ? { paymentReference: row.payment_reference } : {}),
    };
    const eventLines = lines.get(row.id);
    if (eventLines && eventLines.length > 0) event.purchaseLines = eventLines;
    return event;
  });
}

const EVENT_COLUMNS = `
  id, ledger_id, sequence, kind, signed_delta_paise::text AS signed_delta_paise,
  effective_at, recorded_at, actor_id, command_id, command_hash,
  reverses_event_id, reason, payment_method, payment_reference
`;

export async function getLedgerContext(
  db: Db,
  ledgerId: string,
  userId: string,
): Promise<LedgerContextRow | null> {
  const rows = await db<LedgerContextRow[]>`
    SELECT
      l.id                   AS "ledgerId",
      r.id                   AS "relationshipId",
      r.status               AS "relationshipStatus",
      b.id                   AS "businessId",
      b.owner_user_id        AS "businessOwnerUserId",
      r.customer_user_id     AS "customerUserId",
      m.role                 AS "membershipRole"
    FROM ledgers l
    JOIN relationships r ON r.id = l.relationship_id
    JOIN businesses b ON b.id = r.business_id
    LEFT JOIN memberships m ON m.business_id = b.id AND m.user_id = ${userId}
    WHERE l.id = ${ledgerId}
  `;
  return rows[0] ?? null;
}

export async function loadEvents(db: Db, ledgerId: string): Promise<LedgerEvent[]> {
  const rows = await db.unsafe<EventRow[]>(
    `SELECT ${EVENT_COLUMNS} FROM ledger_events WHERE ledger_id = $1 ORDER BY sequence`,
    [ledgerId],
  );
  if (rows.length === 0) return [];
  const lineRows = await db<LineRow[]>`
    SELECT pl.event_id, pl.line_no, pl.description, pl.quantity_milli::text AS quantity_milli,
           pl.unit, pl.unit_price_paise::text AS unit_price_paise,
           pl.line_total_paise::text AS line_total_paise
    FROM purchase_lines pl
    JOIN ledger_events e ON e.id = pl.event_id
    WHERE e.ledger_id = ${ledgerId}
    ORDER BY pl.event_id, pl.line_no
  `;
  return hydrate(rows, hydrateLines(lineRows));
}

export async function listEvents(
  db: Db,
  ledgerId: string,
  afterSequence: number,
  limit: number,
): Promise<LedgerEvent[]> {
  const rows = await db.unsafe<EventRow[]>(
    `SELECT ${EVENT_COLUMNS} FROM ledger_events
     WHERE ledger_id = $1 AND sequence > $2
     ORDER BY sequence
     LIMIT $3`,
    [ledgerId, afterSequence, limit],
  );
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const lineRows = await db<LineRow[]>`
    SELECT event_id, line_no, description, quantity_milli::text AS quantity_milli,
           unit, unit_price_paise::text AS unit_price_paise,
           line_total_paise::text AS line_total_paise
    FROM purchase_lines
    WHERE event_id = ANY(${ids})
    ORDER BY event_id, line_no
  `;
  return hydrate(rows, hydrateLines(lineRows));
}

export async function getSummary(
  db: Db,
  ledgerId: string,
): Promise<{ version: number; balancePaise: string; currency: string } | null> {
  const rows = await db<{ version: number; balance_paise: string; currency: string }[]>`
    SELECT version, balance_paise::text AS balance_paise, currency
    FROM ledgers
    WHERE id = ${ledgerId}
  `;
  const row = rows[0];
  if (!row) return null;
  return { version: row.version, balancePaise: row.balance_paise, currency: row.currency };
}

async function persistEvents(
  db: Db,
  ledgerId: string,
  events: readonly LedgerEvent[],
): Promise<void> {
  for (const event of events) {
    await db`
      INSERT INTO ledger_events (
        id, ledger_id, sequence, kind, signed_delta_paise, effective_at, recorded_at,
        actor_id, command_id, command_hash, reverses_event_id, reason,
        payment_method, payment_reference
      ) VALUES (
        ${event.id}, ${ledgerId}, ${event.sequence}, ${event.kind},
        ${event.signedDeltaPaise.toString()}, ${event.effectiveAt}, ${event.recordedAt},
        ${event.actorId}, ${event.commandId}, ${event.commandHash},
        ${event.reversesEventId ?? null}, ${event.reason ?? null},
        ${event.paymentMethod ?? null}, ${event.paymentReference ?? null}
      )
    `;

    if (event.purchaseLines) {
      for (let index = 0; index < event.purchaseLines.length; index += 1) {
        const line = event.purchaseLines[index];
        if (!line) continue;
        await db`
          INSERT INTO purchase_lines (
            event_id, line_no, description, quantity_milli, unit,
            unit_price_paise, line_total_paise
          ) VALUES (
            ${event.id}, ${index}, ${line.description}, ${line.quantityMilli.toString()},
            ${line.unit}, ${line.unitPricePaise.toString()}, ${line.lineTotalPaise.toString()}
          )
        `;
      }
    }
  }
}

export async function commitCommandInTx(
  tx: Db,
  input: {
    ledgerId: string;
    actorUserId: string;
    idempotencyKey: string;
    body: CommandBody;
    expectedVersion?: number;
  },
): Promise<CommitResult> {
  const locked = await tx<{ id: string; version: number }[]>`
    SELECT id, version FROM ledgers WHERE id = ${input.ledgerId} FOR UPDATE
  `;
  const ledgerRow = locked[0];
  if (!ledgerRow) {
    throw new LedgerError("EVENT_NOT_FOUND", "Ledger not found.");
  }

  const events = await loadEvents(tx, input.ledgerId);
  const kernel = Ledger.replay(input.ledgerId, events, {
    newEventId: () => crypto.randomUUID(),
    now: () => new Date().toISOString(),
  });

  const command = { ...input.body, commandId: input.idempotencyKey } as Command;
  const result = kernel.commit(command);
  if (result.replayed) return result;

  if (input.expectedVersion !== undefined && ledgerRow.version !== input.expectedVersion) {
    throw new LedgerError(
      "STALE_REVISION",
      "Ledger has changed since this draft was reviewed.",
      { expectedVersion: input.expectedVersion, currentVersion: ledgerRow.version },
    );
  }

  await persistEvents(tx, input.ledgerId, result.events);
  await tx`
    UPDATE ledgers
    SET version = ${result.sequence}, balance_paise = ${result.balancePaise.toString()}
    WHERE id = ${input.ledgerId}
  `;
  await tx`
    INSERT INTO commands (ledger_id, actor_id, idempotency_key, payload_hash, result_event_ids, result_balance_paise)
    VALUES (
      ${input.ledgerId}, ${input.actorUserId}, ${input.idempotencyKey},
      ${hashPayload({ ledgerId: input.ledgerId, command })},
      ${result.eventIds}, ${result.balancePaise.toString()}
    )
  `;
  await tx`
    INSERT INTO outbox (ledger_id, sequence, event_ids)
    VALUES (${input.ledgerId}, ${result.sequence}, ${result.eventIds})
  `;
  return result;
}

export async function commitCommand(
  db: Db,
  input: {
    ledgerId: string;
    actorUserId: string;
    idempotencyKey: string;
    body: CommandBody;
    expectedVersion?: number;
  },
): Promise<CommitResult> {
  return db.begin((tx) => commitCommandInTx(tx as unknown as Db, input)) as Promise<CommitResult>;
}

export async function correctCommand(
  db: Db,
  input: {
    ledgerId: string;
    actorUserId: string;
    idempotencyKey: string;
    body: CorrectionBody;
  },
): Promise<CommitResult> {
  return db.begin(async (tx) => {
    const locked = await tx`SELECT id FROM ledgers WHERE id = ${input.ledgerId} FOR UPDATE`;
    if (locked.length === 0) {
      throw new LedgerError("EVENT_NOT_FOUND", "Ledger not found.");
    }

    const events = await loadEvents(tx as unknown as Db, input.ledgerId);
    const kernel = Ledger.replay(input.ledgerId, events, {
      newEventId: () => crypto.randomUUID(),
      now: () => new Date().toISOString(),
    });

    const correction: CorrectionInput = {
      commandId: input.idempotencyKey,
      actorId: input.actorUserId,
      targetEventId: input.body.targetEventId,
      reason: input.body.reason,
      effectiveAt: input.body.effectiveAt,
      replacement: { ...input.body.replacement, commandId: input.idempotencyKey } as
        | PurchaseCommand
        | PaymentCommand,
    };

    const result = kernel.commitCorrection(correction);
    if (result.replayed) return result;

    await persistEvents(tx as unknown as Db, input.ledgerId, result.events);
    await tx`
      UPDATE ledgers
      SET version = ${result.sequence}, balance_paise = ${result.balancePaise.toString()}
      WHERE id = ${input.ledgerId}
    `;
    await tx`
      INSERT INTO commands (ledger_id, actor_id, idempotency_key, payload_hash, result_event_ids, result_balance_paise)
      VALUES (
        ${input.ledgerId}, ${input.actorUserId}, ${input.idempotencyKey},
        ${hashPayload({ ledgerId: input.ledgerId, correction })},
        ${result.eventIds}, ${result.balancePaise.toString()}
      )
    `;
    await tx`
      INSERT INTO outbox (ledger_id, sequence, event_ids)
      VALUES (${input.ledgerId}, ${result.sequence}, ${result.eventIds})
    `;
    return result;
  }) as Promise<CommitResult>;
}
