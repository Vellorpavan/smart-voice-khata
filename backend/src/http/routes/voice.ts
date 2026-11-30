import { Hono, type Context } from "hono";
import { z } from "zod";
import { createDraft, getDraftRow, updateDraft } from "../../data/drafts";
import { getSummary } from "../../data/ledger";
import { requireLedgerAccess } from "../access";
import { HttpError, parseBody } from "../errors";
import { requireAuth } from "../middleware";
import type { AppDeps, AppEnv } from "../types";
import { resolveVoiceProviders, TestRuleVoiceProvider } from "../../voice/providers";
import { extractionToDraftInput, validateVoiceExtraction } from "../../voice/schema";
import {
  ALLOWED_AUDIO_MIME_TYPES,
  MAX_VOICE_AUDIO_BYTES,
  MAX_VOICE_DURATION_SECONDS,
} from "../../voice/types";

const interpretSchema = z.object({
  ledgerId: z.string().uuid(),
  transcript: z.string().min(1).max(2000),
  effectiveAt: z.string().min(10).max(40).optional(),
  draftId: z.string().uuid().optional(),
});

export function voiceRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;
  app.use("*", requireAuth(deps.config, db));

  app.post("/transcribe", async (c) => {
    const providers = resolveVoiceProviders(deps.config, deps.voice);
    if (!providers) {
      throw new HttpError(
        503,
        "VOICE_NOT_CONFIGURED",
        "Voice transcription provider is not configured. Use manual entry.",
      );
    }

    const contentLen = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(contentLen) && contentLen > MAX_VOICE_AUDIO_BYTES + 1024 * 1024) {
      throw new HttpError(
        422,
        "INVALID_AUDIO_SIZE",
        `Upload exceeds maximum allowed size (${MAX_VOICE_AUDIO_BYTES} bytes).`,
      );
    }

    const form = await c.req.formData();
    const consentHeader = c.req.header("x-voice-consent");
    const consentField = form.get("consent");
    if (consentHeader !== "true" && consentField !== "true") {
      throw new HttpError(422, "CONSENT_REQUIRED", "Explicit recording/processing consent is required.");
    }

    const file = form.get("audio");
    if (!(file instanceof File)) {
      throw new HttpError(422, "MISSING_AUDIO", "Multipart 'audio' file is required.");
    }
    if (file.size === 0 || file.size > MAX_VOICE_AUDIO_BYTES) {
      throw new HttpError(
        422,
        "INVALID_AUDIO_SIZE",
        `Audio must be between 1 byte and ${MAX_VOICE_AUDIO_BYTES} bytes.`,
      );
    }
    const baseMime = (file.type || "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (!ALLOWED_AUDIO_MIME_TYPES.has(baseMime)) {
      throw new HttpError(422, "UNSUPPORTED_AUDIO_TYPE", `Unsupported audio MIME type '${baseMime}'.`);
    }

    const durationRaw = form.get("durationSeconds");
    let durationSeconds: number | undefined;
    if (durationRaw !== null) {
      durationSeconds = Number(durationRaw);
      if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > MAX_VOICE_DURATION_SECONDS) {
        throw new HttpError(
          422,
          "INVALID_AUDIO_DURATION",
          `Audio duration must be between 0 and ${MAX_VOICE_DURATION_SECONDS} seconds.`,
        );
      }
    }

    const langRaw = form.get("languageHint");
    const languageHint =
      langRaw === "en" || langRaw === "te" || langRaw === "mixed" ? langRaw : undefined;

    // Audio stays in-memory only and is never written to disk or logged.
    const audio = new Uint8Array(await file.arrayBuffer());
    const result = await providers.stt.transcribe({
      audio,
      mimeType: baseMime,
      languageHint,
      durationSeconds,
    });
    if (
      result.durationSeconds !== undefined &&
      result.durationSeconds > MAX_VOICE_DURATION_SECONDS
    ) {
      throw new HttpError(
        422,
        "INVALID_AUDIO_DURATION",
        `Audio duration exceeds ${MAX_VOICE_DURATION_SECONDS} seconds.`,
      );
    }

    return c.json({
      transcript: result.transcript,
      languageDetected: result.languageDetected,
      ...(result.confidence !== undefined ? { confidence: result.confidence } : {}),
    });
  });

  return app;
}

export function interpretDraftRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;
  app.use("*", requireAuth(deps.config, db));

  async function runInterpret(
    c: Context<AppEnv>,
    extractor: { name: string; extract: (input: Parameters<TestRuleVoiceProvider["extractor"]["extract"]>[0]) => Promise<unknown> },
    parserMode: string,
  ) {
    const userId = c.get("userId");
    const body = parseBody(interpretSchema, await c.req.json());
    await requireLedgerAccess(db, body.ledgerId, userId, "write");

    const summary = await getSummary(db, body.ledgerId);
    if (!summary) throw new HttpError(404, "NOT_FOUND", "Ledger not found.");

    // Look up ONLY the selected ledger's customer display name (never unrelated histories).
    const customerRows = await db<{ display_name: string | null }[]>`
      SELECT u.display_name
      FROM ledgers l
      JOIN relationships r ON r.id = l.relationship_id
      JOIN users u ON u.id = r.customer_user_id
      WHERE l.id = ${body.ledgerId}
    `;
    const selectedCustomerName = customerRows[0]?.display_name ?? null;

    let existingDraft = null;
    if (body.draftId) {
      existingDraft = await getDraftRow(db, body.draftId);
      if (!existingDraft || existingDraft.actor_id !== userId || existingDraft.ledger_id !== body.ledgerId) {
        throw new HttpError(404, "NOT_FOUND", "Draft not found.");
      }
    }

    const rawExtraction = await extractor.extract({
      transcript: body.transcript,
      ...(selectedCustomerName ? { selectedCustomerName } : {}),
      currentBalancePaise: summary.balancePaise,
      ...(existingDraft
        ? {
            openDraft: {
              id: existingDraft.id,
              revision: existingDraft.revision,
              kind: existingDraft.kind,
            },
          }
        : {}),
    });

    const extraction = validateVoiceExtraction(rawExtraction);
    const defaultEffectiveAt = body.effectiveAt ?? new Date().toISOString();
    const existingPayload = existingDraft
      ? typeof existingDraft.payload === "string"
        ? JSON.parse(existingDraft.payload)
        : existingDraft.payload
      : undefined;

    const normalized = extractionToDraftInput(extraction, {
      selectedCustomerName,
      currentBalancePaise: summary.balancePaise,
      defaultEffectiveAt,
      existingPayload,
    });

    if (existingDraft) {
      const updated = await updateDraft(db, existingDraft, {
        transcript: body.transcript,
        payload: normalized.payload,
        uncertainties: normalized.uncertainties,
      });
      return c.json({ draft: updated, extraction, parser: parserMode }, 200);
    }

    const created = await createDraft(db, {
      ledgerId: body.ledgerId,
      actorUserId: userId,
      transcript: body.transcript,
      payload: normalized.payload,
      uncertainties: normalized.uncertainties,
    });
    return c.json({ draft: created, extraction, parser: parserMode }, 201);
  }

  app.post("/interpret", async (c) => {
    const providers = resolveVoiceProviders(deps.config, deps.voice);
    if (!providers) {
      throw new HttpError(
        503,
        "VOICE_NOT_CONFIGURED",
        "Voice interpretation provider is not configured. Use Wispr Flow / text entry or manual entry.",
      );
    }
    return runInterpret(c, providers.extractor, providers.extractor.name);
  });

  app.post("/parse-text", async (c) => {
    const providers = resolveVoiceProviders(deps.config, deps.voice);
    const extractor = providers ? providers.extractor : new TestRuleVoiceProvider().extractor;
    const parserMode = providers ? providers.extractor.name : "local_rule";
    return runInterpret(c, extractor, parserMode);
  });

  return app;
}
