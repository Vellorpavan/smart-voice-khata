import { z } from "zod";
import type { DraftPayload, DraftUncertainty } from "../data/drafts";
import { HttpError } from "../http/errors";
import { UNITS, assertEffectiveAt, type PaymentMethod } from "../ledger/index";

const paiseStringSchema = z.string().regex(/^\d{1,15}$/);

const extractedItemSchema = z
  .object({
    description: z.string().min(1).max(200),
    quantityDecimal: z.string().min(1).max(30),
    unit: z.string().min(1).max(30),
    unitPricePaise: paiseStringSchema,
  })
  .strict();

const extractedPaymentSchema = z
  .object({
    amountPaise: paiseStringSchema,
    method: z.enum(["cash", "phonepe", "bank_transfer", "other", "unknown"]),
    reference: z.string().max(200).nullable().optional(),
  })
  .strict();

const extractedCorrectionSchema = z
  .object({
    targetDraftId: z.string().uuid().nullable().optional(),
    targetRevision: z.number().int().min(1).nullable().optional(),
    field: z.enum(["unitPricePaise", "quantityDecimal", "description", "unit", "amountPaise", "method"]),
    newValue: z.string().min(1).max(200),
  })
  .strict();

const uncertaintySchema = z
  .object({
    field: z.string().min(1).max(80),
    reason: z.string().min(1).max(300),
    span: z.string().max(200).nullable().optional(),
  })
  .strict();

/**
 * Strict extraction schema per voice-ai.md.
 * Rejects unexpected fields (such as model-computed totals, tool calls, or SQL).
 */
export const voiceExtractionSchema = z
  .object({
    intent: z.enum(["purchase", "payment", "settle_all", "correction", "ambiguous"]),
    customerRef: z.string().min(1).max(120).nullable().optional(),
    items: z.array(extractedItemSchema).max(50).nullable().optional(),
    payment: extractedPaymentSchema.nullable().optional(),
    effectiveAt: z.string().min(10).max(40).nullable().optional(),
    correction: extractedCorrectionSchema.nullable().optional(),
    uncertainties: z.array(uncertaintySchema).max(20).default([]),
  })
  .strict();

export type VoiceExtraction = z.infer<typeof voiceExtractionSchema>;

export function validateVoiceExtraction(raw: unknown): VoiceExtraction {
  const parsed = voiceExtractionSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new HttpError(422, "INVALID_EXTRACTION", `Untrusted extraction rejected: ${detail}`);
  }
  return parsed.data;
}

const UNIT_PLURAL_ALIASES: Record<string, string> = {
  bags: "bag",
  kgs: "kg",
  quintals: "quintal",
  tonnes: "tonne",
  litres: "litre",
  pieces: "piece",
  boxes: "box",
  packets: "packet",
  dozens: "dozen",
  sacks: "sack",
  bundles: "bundle",
};

function normalizeUnit(raw: string): string {
  const lower = raw.trim().toLowerCase();
  return UNIT_PLURAL_ALIASES[lower] ?? lower;
}

export function extractionToDraftInput(
  extraction: VoiceExtraction,
  ctx: {
    selectedCustomerName?: string | null;
    currentBalancePaise: string;
    defaultEffectiveAt: string;
    existingPayload?: DraftPayload;
  },
): { payload: DraftPayload; uncertainties: DraftUncertainty[] } {
  const uncertainties: DraftUncertainty[] = extraction.uncertainties.map((u) => ({
    field: u.field,
    reason: u.reason,
  }));

  if (
    extraction.customerRef &&
    ctx.selectedCustomerName &&
    !ctx.selectedCustomerName.toLowerCase().includes(extraction.customerRef.toLowerCase()) &&
    !extraction.customerRef.toLowerCase().includes(ctx.selectedCustomerName.toLowerCase())
  ) {
    uncertainties.push({
      field: "customerRef",
      reason: `Spoken name "${extraction.customerRef}" does not match selected customer "${ctx.selectedCustomerName}".`,
    });
  }

  let effectiveAt = ctx.defaultEffectiveAt;
  if (extraction.effectiveAt) {
    try {
      effectiveAt = assertEffectiveAt(extraction.effectiveAt);
    } catch {
      uncertainties.push({
        field: "effectiveAt",
        reason: "Could not parse spoken effective date/time.",
      });
    }
  }

  if (extraction.intent === "correction" && extraction.correction && ctx.existingPayload) {
    const updated = applyCorrectionToPayload(ctx.existingPayload, extraction.correction, uncertainties);
    return { payload: updated, uncertainties };
  }

  if (extraction.intent === "purchase" && extraction.items && extraction.items.length > 0) {
    const normalizedLines = extraction.items.map((item, idx) => {
      const unit = normalizeUnit(item.unit);
      if (!UNITS.includes(unit)) {
        uncertainties.push({
          field: `items[${idx}].unit`,
          reason: `Unsupported unit "${item.unit}".`,
        });
      }
      const validQty = /^\d{1,9}(?:\.\d{1,3})?$/.test(item.quantityDecimal.trim()) && Number(item.quantityDecimal) > 0;
      if (!validQty) {
        uncertainties.push({
          field: `items[${idx}].quantityDecimal`,
          reason: `Unclear quantity "${item.quantityDecimal}".`,
        });
      }
      return {
        description: item.description.trim() || "Items",
        quantity: validQty ? item.quantityDecimal.trim() : "1",
        unit: UNITS.includes(unit) ? unit : "bag",
        unitPricePaise: BigInt(item.unitPricePaise) > 0n ? item.unitPricePaise : "100",
      };
    });
    return {
      payload: {
        kind: "purchase",
        effectiveAt,
        lines: normalizedLines,
      },
      uncertainties,
    };
  }

  if (extraction.intent === "payment" && extraction.payment) {
    const method: PaymentMethod =
      extraction.payment.method === "unknown" ? "other" : extraction.payment.method;
    if (extraction.payment.method === "unknown") {
      uncertainties.push({
        field: "payment.method",
        reason: "Payment method is unclear; please select cash, PhonePe, bank transfer, or other.",
      });
    }
    if (BigInt(extraction.payment.amountPaise) > BigInt(ctx.currentBalancePaise)) {
      uncertainties.push({
        field: "payment.amountPaise",
        reason: "Payment exceeds the current outstanding balance.",
      });
    }
    return {
      payload: {
        kind: "payment",
        effectiveAt,
        amountPaise: extraction.payment.amountPaise,
        method,
        ...(extraction.payment.reference ? { reference: extraction.payment.reference } : {}),
      },
      uncertainties,
    };
  }

  if (extraction.intent === "settle_all") {
    const method: PaymentMethod =
      extraction.payment && extraction.payment.method !== "unknown"
        ? extraction.payment.method
        : "other";
    if (!extraction.payment || extraction.payment.method === "unknown") {
      uncertainties.push({
        field: "payment.method",
        reason: "Please confirm the payment method for settlement.",
      });
    }
    if (BigInt(ctx.currentBalancePaise) <= 0n) {
      uncertainties.push({
        field: "settle_all",
        reason: "Outstanding balance is already zero.",
      });
    } else if (
      extraction.payment?.amountPaise &&
      extraction.payment.amountPaise !== ctx.currentBalancePaise
    ) {
      uncertainties.push({
        field: "payment.amountPaise",
        reason: `Stated settlement amount does not match current balance (${ctx.currentBalancePaise} paise).`,
      });
    }
    return {
      payload: {
        kind: "settle_all",
        effectiveAt,
        method,
        ...(extraction.payment?.amountPaise
          ? { assertedAmountPaise: extraction.payment.amountPaise }
          : {}),
      },
      uncertainties,
    };
  }

  // Ambiguous or incomplete extraction: create/retain a clarification-blocked draft
  if (uncertainties.length === 0) {
    uncertainties.push({
      field: "intent",
      reason: "Could not determine a complete purchase, payment, or settlement from speech.",
    });
  }
  return {
    payload: ctx.existingPayload ?? {
      kind: "payment",
      effectiveAt,
      amountPaise: "100",
      method: "other",
    },
    uncertainties,
  };
}

function applyCorrectionToPayload(
  existing: DraftPayload,
  correction: NonNullable<VoiceExtraction["correction"]>,
  uncertainties: DraftUncertainty[],
): DraftPayload {
  if (existing.kind === "purchase" && existing.lines.length > 0) {
    const first = existing.lines[0]!;
    const rest = existing.lines.slice(1);
    if (correction.field === "unitPricePaise" && /^\d{1,15}$/.test(correction.newValue)) {
      return {
        ...existing,
        lines: [{ ...first, unitPricePaise: correction.newValue }, ...rest],
      };
    }
    if (correction.field === "quantityDecimal") {
      return {
        ...existing,
        lines: [{ ...first, quantity: correction.newValue }, ...rest],
      };
    }
    if (correction.field === "description") {
      return {
        ...existing,
        lines: [{ ...first, description: correction.newValue }, ...rest],
      };
    }
    if (correction.field === "unit") {
      const normalized = normalizeUnit(correction.newValue);
      if (UNITS.includes(normalized)) {
        return {
          ...existing,
          lines: [{ ...first, unit: normalized }, ...rest],
        };
      }
    }
  }
  if (existing.kind === "payment" || existing.kind === "settle_all") {
    if (existing.kind === "payment" && correction.field === "amountPaise" && /^\d{1,15}$/.test(correction.newValue)) {
      return { ...existing, amountPaise: correction.newValue };
    }
    if (
      correction.field === "method" &&
      ["cash", "phonepe", "bank_transfer", "other"].includes(correction.newValue)
    ) {
      return { ...existing, method: correction.newValue as PaymentMethod };
    }
  }
  uncertainties.push({
    field: correction.field,
    reason: `Could not apply correction to ${correction.field}.`,
  });
  return existing;
}
