import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import {
  commitCommand,
  correctCommand,
  getSummary,
  listEvents,
  type CommandBody,
  type CorrectionBody,
} from "../../data/ledger";
import { requireLedgerAccess } from "../access";
import { HttpError, parseBody } from "../errors";
import { requireAuth, requireIdempotencyKey } from "../middleware";
import { serializeEvent, serializeResult } from "../serialize";
import type { AppDeps, AppEnv } from "../types";

const paiseSchema = z
  .union([z.string().regex(/^\d{1,15}$/), z.number().int().nonnegative()])
  .transform((value) => BigInt(value));

const lineSchema = z.object({
  description: z.string().min(1).max(200),
  quantity: z.string().min(1).max(30),
  unit: z.string().min(1).max(30),
  unitPricePaise: paiseSchema,
});

const purchaseSchema = z.object({
  type: z.literal("purchase"),
  effectiveAt: z.string().min(10).max(40),
  lines: z.array(lineSchema).min(1).max(50),
});

const paymentSchema = z.object({
  type: z.literal("payment"),
  effectiveAt: z.string().min(10).max(40),
  amountPaise: paiseSchema,
  method: z.enum(["cash", "phonepe", "bank_transfer", "other"]),
  reference: z.string().max(200).optional(),
});

const settleSchema = z.object({
  type: z.literal("settle_all"),
  effectiveAt: z.string().min(10).max(40),
  method: z.enum(["cash", "phonepe", "bank_transfer", "other"]),
  assertedAmountPaise: paiseSchema.optional(),
  reference: z.string().max(200).optional(),
});

const commandSchema = z.discriminatedUnion("type", [purchaseSchema, paymentSchema, settleSchema]);

const correctionSchema = z.object({
  targetEventId: z.string().uuid(),
  reason: z.string().min(3).max(500),
  effectiveAt: z.string().min(10).max(40),
  replacement: z.discriminatedUnion("type", [purchaseSchema, paymentSchema]),
});

const eventsQuerySchema = z.object({
  after_sequence: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export function ledgerRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;
  app.use("*", requireAuth(deps.config, db));

  app.get("/:id/summary", async (c) => {
    const ledgerId = c.req.param("id");
    await requireLedgerAccess(db, ledgerId, c.get("userId"), "read");
    const summary = await getSummary(db, ledgerId);
    if (!summary) return c.json({ error: "NOT_FOUND" }, 404);
    return c.json({ summary });
  });

  app.get("/:id/events", async (c) => {
    const ledgerId = c.req.param("id");
    await requireLedgerAccess(db, ledgerId, c.get("userId"), "read");
    const query = parseBody(eventsQuerySchema, {
      after_sequence: c.req.query("after_sequence") ?? 0,
      limit: c.req.query("limit") ?? 50,
    });
    const events = await listEvents(db, ledgerId, query.after_sequence, query.limit);
    const nextSequence =
      events.length > 0 ? (events[events.length - 1] as { sequence: number }).sequence : null;
    return c.json({
      events: events.map(serializeEvent),
      nextSequence,
      hasMore: events.length === query.limit,
    });
  });

  app.get("/:id/stream", async (c) => {
    const ledgerId = c.req.param("id");
    if (!z.string().uuid().safeParse(ledgerId).success) {
      throw new HttpError(404, "NOT_FOUND", "Ledger not found.");
    }
    await requireLedgerAccess(db, ledgerId, c.get("userId"), "read");
    const summary = await getSummary(db, ledgerId);
    if (!summary) return c.json({ error: "NOT_FOUND" }, 404);

    const afterRaw = c.req.query("after_sequence") ?? c.req.header("last-event-id");
    const afterSequence = afterRaw !== undefined ? Number(afterRaw) : undefined;

    return streamSSE(c, async (stream) => {
      await stream.writeSSE({
        event: "snapshot",
        id: String(summary.version),
        data: JSON.stringify({
          ledgerId,
          version: summary.version,
          balancePaise: summary.balancePaise,
        }),
      });

      if (
        afterSequence !== undefined &&
        Number.isInteger(afterSequence) &&
        afterSequence >= 0 &&
        afterSequence < summary.version
      ) {
        await stream.writeSSE({
          event: "invalidate",
          id: String(summary.version),
          data: JSON.stringify({ ledgerId, sequence: summary.version, eventIds: [] }),
        });
      }

      let closed = false;
      const unsubscribe = deps.outboxHub?.subscribe(ledgerId, (evt) => {
        if (closed) return;
        void stream.writeSSE({
          event: "invalidate",
          id: String(evt.sequence),
          data: JSON.stringify(evt),
        });
      });

      const heartbeat = setInterval(() => {
        if (closed) return;
        void stream.writeSSE({ event: "ping", data: "" });
      }, 25_000);

      await new Promise<void>((resolve) => {
        stream.onAbort(() => {
          closed = true;
          clearInterval(heartbeat);
          unsubscribe?.();
          resolve();
        });
      });
    });
  });

  app.post("/:id/commands", async (c) => {
    const ledgerId = c.req.param("id");
    const userId = c.get("userId");
    await requireLedgerAccess(db, ledgerId, userId, "write");
    const idempotencyKey = requireIdempotencyKey(c);

    const parsed = parseBody(commandSchema, await c.req.json());
    const body = { ...parsed, actorId: userId, currency: "INR" } as CommandBody;

    const result = await commitCommand(db, { ledgerId, actorUserId: userId, idempotencyKey, body });
    if (!result.replayed) await deps.outboxHub?.publishPending(db);
    return c.json(serializeResult(result), result.replayed ? 200 : 201);
  });

  app.post("/:id/corrections", async (c) => {
    const ledgerId = c.req.param("id");
    const userId = c.get("userId");
    await requireLedgerAccess(db, ledgerId, userId, "write");
    const idempotencyKey = requireIdempotencyKey(c);

    const parsed = parseBody(correctionSchema, await c.req.json());
    const body: CorrectionBody = {
      targetEventId: parsed.targetEventId,
      reason: parsed.reason,
      effectiveAt: parsed.effectiveAt,
      replacement: { ...parsed.replacement, actorId: userId, currency: "INR" } as CorrectionBody["replacement"],
    };

    const result = await correctCommand(db, { ledgerId, actorUserId: userId, idempotencyKey, body });
    if (!result.replayed) await deps.outboxHub?.publishPending(db);
    return c.json(serializeResult(result), result.replayed ? 200 : 201);
  });

  return app;
}
