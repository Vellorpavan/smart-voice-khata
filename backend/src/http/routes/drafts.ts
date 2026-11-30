import { Hono } from "hono";
import { z } from "zod";
import {
  cancelDraft,
  confirmDraft,
  createDraft,
  getDraftPreview,
  getDraftRow,
  listOpenDrafts,
  updateDraft,
  type DraftPayload,
} from "../../data/drafts";
import { requireLedgerAccess } from "../access";
import { HttpError, parseBody } from "../errors";
import { requireAuth, requireIdempotencyKey } from "../middleware";
import { serializeResult } from "../serialize";
import type { AppDeps, AppEnv } from "../types";

const paiseStringSchema = z
  .union([z.string().regex(/^\d{1,15}$/), z.number().int().nonnegative()])
  .transform((value) => BigInt(value).toString());

const draftLineSchema = z.object({
  description: z.string().min(1).max(200),
  quantity: z.string().min(1).max(30),
  unit: z.string().min(1).max(30),
  unitPricePaise: paiseStringSchema,
});

const draftPayloadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("purchase"),
    effectiveAt: z.string().min(10).max(40),
    lines: z.array(draftLineSchema).min(1).max(50),
  }),
  z.object({
    kind: z.literal("payment"),
    effectiveAt: z.string().min(10).max(40),
    amountPaise: paiseStringSchema,
    method: z.enum(["cash", "phonepe", "bank_transfer", "other"]),
    reference: z.string().max(200).optional(),
  }),
  z.object({
    kind: z.literal("settle_all"),
    effectiveAt: z.string().min(10).max(40),
    method: z.enum(["cash", "phonepe", "bank_transfer", "other"]),
    assertedAmountPaise: paiseStringSchema.optional(),
    reference: z.string().max(200).optional(),
  }),
]);

const uncertaintySchema = z.object({
  field: z.string().min(1).max(80),
  reason: z.string().min(1).max(300),
});

const createDraftSchema = z.object({
  transcript: z.string().max(2000).nullable().optional(),
  payload: draftPayloadSchema,
  uncertainties: z.array(uncertaintySchema).max(20).optional(),
});

const patchDraftSchema = z
  .object({
    transcript: z.string().max(2000).nullable().optional(),
    payload: draftPayloadSchema.optional(),
    uncertainties: z.array(uncertaintySchema).max(20).optional(),
  })
  .refine(
    (v) =>
      v.transcript !== undefined ||
      v.payload !== undefined ||
      v.uncertainties !== undefined,
    { message: "Provide transcript, payload, or uncertainties to update." },
  );

const confirmDraftSchema = z.object({
  revision: z.number().int().min(1),
  expectedVersion: z.number().int().min(0),
});

const uuidSchema = z.string().uuid();

export function ledgerDraftRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;
  app.use("*", requireAuth(deps.config, db));

  app.get("/:id/drafts", async (c) => {
    const ledgerId = c.req.param("id");
    if (!uuidSchema.safeParse(ledgerId).success) throw new HttpError(404, "NOT_FOUND", "Ledger not found.");
    const userId = c.get("userId");
    await requireLedgerAccess(db, ledgerId, userId, "write");
    const drafts = await listOpenDrafts(db, ledgerId, userId);
    return c.json({ drafts });
  });

  app.post("/:id/drafts", async (c) => {
    const ledgerId = c.req.param("id");
    if (!uuidSchema.safeParse(ledgerId).success) throw new HttpError(404, "NOT_FOUND", "Ledger not found.");
    const userId = c.get("userId");
    await requireLedgerAccess(db, ledgerId, userId, "write");
    const body = parseBody(createDraftSchema, await c.req.json());
    const draft = await createDraft(db, {
      ledgerId,
      actorUserId: userId,
      transcript: body.transcript ?? null,
      payload: body.payload as DraftPayload,
      uncertainties: body.uncertainties ?? [],
    });
    return c.json({ draft }, 201);
  });

  return app;
}

export function draftRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;
  app.use("*", requireAuth(deps.config, db));

  async function loadOwnedDraft(draftId: string, userId: string) {
    if (!uuidSchema.safeParse(draftId).success) {
      throw new HttpError(404, "NOT_FOUND", "Draft not found.");
    }
    const draft = await getDraftRow(db, draftId);
    if (!draft) throw new HttpError(404, "NOT_FOUND", "Draft not found.");
    // Never leak existence of another actor's draft or a ledger without write permission.
    if (draft.actor_id !== userId) {
      throw new HttpError(404, "NOT_FOUND", "Draft not found.");
    }
    await requireLedgerAccess(db, draft.ledger_id, userId, "write");
    return draft;
  }

  app.get("/:draftId", async (c) => {
    const draft = await loadOwnedDraft(c.req.param("draftId"), c.get("userId"));
    const preview = await getDraftPreview(db, draft);
    return c.json({ draft: preview });
  });

  app.patch("/:draftId", async (c) => {
    const draft = await loadOwnedDraft(c.req.param("draftId"), c.get("userId"));
    const patch = parseBody(patchDraftSchema, await c.req.json());
    const updated = await updateDraft(db, draft, {
      transcript: patch.transcript,
      payload: patch.payload as DraftPayload | undefined,
      uncertainties: patch.uncertainties,
    });
    return c.json({ draft: updated });
  });

  app.post("/:draftId/confirm", async (c) => {
    const userId = c.get("userId");
    const draft = await loadOwnedDraft(c.req.param("draftId"), userId);
    const idempotencyKey = requireIdempotencyKey(c);
    const body = parseBody(confirmDraftSchema, await c.req.json());
    const result = await confirmDraft(db, draft, {
      actorUserId: userId,
      idempotencyKey,
      revision: body.revision,
      expectedVersion: body.expectedVersion,
    });
    if (!result.replayed) await deps.outboxHub?.publishPending(db);
    return c.json(serializeResult(result), result.replayed ? 200 : 201);
  });

  app.delete("/:draftId", async (c) => {
    const draft = await loadOwnedDraft(c.req.param("draftId"), c.get("userId"));
    await cancelDraft(db, draft.id);
    return c.json({ cancelled: true });
  });

  return app;
}
