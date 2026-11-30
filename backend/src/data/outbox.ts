import type { Db } from "../db/client";

export interface OutboxNotification {
  ledgerId: string;
  sequence: number;
  eventIds: string[];
}

export type OutboxListener = (event: OutboxNotification) => void;

interface OutboxRow {
  id: string;
  ledger_id: string;
  sequence: number;
  event_ids: string[];
}

/**
 * Transactional outbox dispatcher & in-process pub/sub hub.
 * Reads undelivered outbox rows with FOR UPDATE SKIP LOCKED, marks them
 * delivered atomically, and notifies active ledger subscribers.
 */
export class OutboxHub {
  private readonly listeners = new Map<string, Set<OutboxListener>>();

  subscribe(ledgerId: string, listener: OutboxListener): () => void {
    let set = this.listeners.get(ledgerId);
    if (!set) {
      set = new Set();
      this.listeners.set(ledgerId, set);
    }
    set.add(listener);
    return () => {
      const current = this.listeners.get(ledgerId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) this.listeners.delete(ledgerId);
    };
  }

  subscriberCount(ledgerId?: string): number {
    if (ledgerId) return this.listeners.get(ledgerId)?.size ?? 0;
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }

  async publishPending(db: Db, limit = 100): Promise<OutboxNotification[]> {
    const dispatched = (await db.begin(async (tx) => {
      const rows = await tx<OutboxRow[]>`
        SELECT id::text AS id, ledger_id, sequence, event_ids
        FROM outbox
        WHERE delivered_at IS NULL
        ORDER BY id ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      `;
      if (rows.length === 0) return [];

      const ids = rows.map((r) => r.id);
      await tx`
        UPDATE outbox
        SET delivered_at = now()
        WHERE id = ANY(${ids}::bigint[])
      `;

      return rows.map((r) => ({
        ledgerId: r.ledger_id,
        sequence: r.sequence,
        eventIds: r.event_ids,
      }));
    })) as OutboxNotification[];

    for (const item of dispatched) {
      const set = this.listeners.get(item.ledgerId);
      if (!set) continue;
      for (const listener of set) {
        try {
          listener(item);
        } catch {
          // Listener errors (e.g., closed stream) must not affect other subscribers.
        }
      }
    }

    return dispatched;
  }
}
