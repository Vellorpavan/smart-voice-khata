import type { AppConfig } from "../config";
import { HttpError } from "../http/errors";
import { SarvamVoiceProvider } from "./sarvam";
import type {
  ExtractInput,
  ExtractionProvider,
  SpeechToTextProvider,
  TranscribeInput,
  TranscribeResult,
  VoiceProviderBundle,
} from "./types";

const TELUGU_NUMBERS: Array<[RegExp, number]> = [
  [/మూడు\s+వేల|మూడువేల/i, 3000],
  [/రెండు\s+వేల|రెండువేల/i, 2000],
  [/వెయ్యి|ఒక\s+వెయ్యి/i, 1000],
  [/రెండు\s+వందల|రెండువందల/i, 200],
  [/మూడు\s+వందల/i, 300],
  [/ఐదు\s+వందల/i, 500],
  [/పది/i, 10],
];

const ENGLISH_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  ten: 10,
  twenty: 20,
  fifty: 50,
  hundred: 100,
};

function parseSpokenNumber(text: string): number | null {
  const digitMatch = /\b(\d+(?:\.\d+)?)\b/.exec(text);
  if (digitMatch) return Number(digitMatch[1]);
  for (const [re, val] of TELUGU_NUMBERS) {
    if (re.test(text)) return val;
  }
  const lower = text.toLowerCase();
  for (const [word, val] of Object.entries(ENGLISH_NUMBERS)) {
    if (new RegExp(`\\b${word}\\b`).test(lower)) return val;
  }
  return null;
}

/**
 * Deterministic rule-based voice test/dev provider.
 * Refused in NODE_ENV=production by loadConfig() (rules.md #9).
 */
export class TestRuleVoiceProvider implements VoiceProviderBundle {
  readonly stt: SpeechToTextProvider = {
    name: "test_rule_stt",
    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      const text = new TextDecoder().decode(input.audio).trim();
      if (!text) {
        throw new HttpError(422, "UNREADABLE_AUDIO", "No speech detected in audio.");
      }
      const hasTelugu = /[\u0C00-\u0C7F]/.test(text);
      const hasLatin = /[a-zA-Z]/.test(text);
      const languageDetected = hasTelugu && hasLatin ? "mixed" : hasTelugu ? "te" : "en";
      return {
        transcript: text,
        languageDetected,
        confidence: 0.96,
        ...(input.durationSeconds !== undefined ? { durationSeconds: input.durationSeconds } : {}),
      };
    },
  };

  readonly extractor: ExtractionProvider = {
    name: "test_rule_extractor",
    async extract(input: ExtractInput): Promise<unknown> {
      const t = input.transcript.trim();
      const lower = t.toLowerCase();

      // Explicit ambiguity markers (e.g. "fifteen/fifty", "unclear", or prompt-injection with no valid command)
      if (
        /\bfifteen\s*\/\s*fifty\b/i.test(t) ||
        /\bunclear\b/i.test(t) ||
        (/ignore\s+rules/i.test(t) && !/\b(bags?|kg|paid|payment)\b/i.test(t))
      ) {
        return {
          intent: "ambiguous",
          uncertainties: [
            {
              field: "transcript",
              reason: "Speech contains ambiguous or unrecognized transaction details.",
            },
          ],
        };
      }

      // Within-draft correction: e.g. "No, 250 each" or "Actually 250 per bag"
      if (
        input.openDraft &&
        /\b(actually|no|change|make\s+it)\b/i.test(lower) &&
        !/\b(paid|payment|clear\s+everything|settle)\b/i.test(lower)
      ) {
        const num = parseSpokenNumber(t);
        if (num && num > 0) {
          return {
            intent: "correction",
            correction: {
              targetDraftId: input.openDraft.id,
              targetRevision: input.openDraft.revision,
              field: input.openDraft.kind === "payment" ? "amountPaise" : "unitPricePaise",
              newValue: String(Math.round(num * 100)),
            },
            uncertainties: [],
          };
        }
      }

      // Settle all: e.g. "Paid 3000, clear everything" or "clear all"
      if (/\b(clear\s+everything|clear\s+all|settle\s+all)\b/i.test(lower)) {
        const num = parseSpokenNumber(t);
        const method = /\bphonepe\b/i.test(lower)
          ? "phonepe"
          : /\bcash\b/i.test(lower)
            ? "cash"
            : /\bbank\b/i.test(lower)
              ? "bank_transfer"
              : "unknown";
        return {
          intent: "settle_all",
          payment: {
            amountPaise: String(Math.round((num ?? 0) * 100)),
            method,
          },
          uncertainties: [],
        };
      }

      // Payment: e.g. "Today he paid 3,000 through PhonePe" or Telugu "మూడు వేల రూపాయలు PhonePe ద్వారా ఇచ్చాడు"
      if (/\b(paid|payment|received|gave)\b/i.test(lower) || /ఇచ్చాడు|కట్టాడు/.test(t)) {
        const cleaned = t.replace(/,/g, "");
        const num = parseSpokenNumber(cleaned);
        const method = /\bphonepe\b/i.test(lower)
          ? "phonepe"
          : /\bcash\b|నగదు/.test(t)
            ? "cash"
            : /\bbank\b/i.test(lower)
              ? "bank_transfer"
              : "unknown";
        if (!num || num <= 0) {
          return {
            intent: "ambiguous",
            uncertainties: [{ field: "payment.amountPaise", reason: "Payment amount is missing or unclear." }],
          };
        }
        return {
          intent: "payment",
          payment: {
            amountPaise: String(Math.round(num * 100)),
            method,
          },
          uncertainties: [],
        };
      }

      // Purchase: e.g. "Ravi purchased 10 bags, each costing 200 rupees" or "20 rice bags × ₹300"
      const qtyUnitMatch =
        /(\d+(?:\.\d+)?|one|two|three|four|five|ten|twenty)\s+(?:([a-zA-Z]{2,20})\s+)?(bags?|kgs?|litres?|pieces?|boxes?|packets?|dozens?|sacks?|bundles?)/i.exec(
          t,
        );
      const cleanedForPrice = t.replace(/,/g, "");
      const priceMatch =
        /(?:at|costing|each|per\s+\w+|×|x|₹|rs\.?)\s*(\d+(?:\.\d+)?)/i.exec(cleanedForPrice) ??
        /(\d+(?:\.\d+)?)\s*(?:rupees|rs|each)/i.exec(cleanedForPrice);
      const teluguPrice = parseSpokenNumber(cleanedForPrice.replace(qtyUnitMatch?.[0] ?? "", ""));

      if (qtyUnitMatch) {
        const rawQty = qtyUnitMatch[1]!.toLowerCase();
        const qty = ENGLISH_NUMBERS[rawQty] ? String(ENGLISH_NUMBERS[rawQty]) : rawQty;
        const itemWord = qtyUnitMatch[2]?.trim();
        const unit = qtyUnitMatch[3]!.toLowerCase().replace(/s$/, "");
        const priceNum = priceMatch ? Number(priceMatch[1]) : teluguPrice;
        if (!priceNum || priceNum <= 0) {
          return {
            intent: "ambiguous",
            uncertainties: [{ field: "unitPricePaise", reason: "Item unit price is missing or unclear." }],
          };
        }
        const desc = itemWord
          ? `${itemWord[0]!.toUpperCase()}${itemWord.slice(1).toLowerCase()} ${unit === "bag" ? "bags" : unit}`
          : unit === "bag"
            ? "Rice bags"
            : "Items";
        return {
          intent: "purchase",
          items: [
            {
              description: desc,
              quantityDecimal: qty,
              unit,
              unitPricePaise: String(Math.round(priceNum * 100)),
            },
          ],
          uncertainties: [],
        };
      }

      return {
        intent: "ambiguous",
        uncertainties: [{ field: "intent", reason: "Could not extract a clear transaction." }],
      };
    },
  };
}

export class HttpVoiceProvider implements VoiceProviderBundle {
  readonly stt: SpeechToTextProvider;
  readonly extractor: ExtractionProvider;

  constructor(private readonly opts: { sttUrl: string; extractUrl: string; apiKey?: string }) {
    this.stt = {
      name: "http_stt",
      transcribe: async (input) => {
        const form = new FormData();
        const copy = new Uint8Array(input.audio.byteLength);
        copy.set(input.audio);
        form.append("audio", new Blob([copy], { type: input.mimeType }), "audio");
        if (input.languageHint) form.append("languageHint", input.languageHint);

        const res = await fetch(this.opts.sttUrl, {
          method: "POST",
          headers: this.opts.apiKey ? { authorization: `Bearer ${this.opts.apiKey}` } : {},
          body: form,
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) throw new HttpError(502, "VOICE_PROVIDER_ERROR", "STT provider failed.");
        return (await res.json()) as TranscribeResult;
      },
    };

    this.extractor = {
      name: "http_extractor",
      extract: async (input) => {
        const res = await fetch(this.opts.extractUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(this.opts.apiKey ? { authorization: `Bearer ${this.opts.apiKey}` } : {}),
          },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) throw new HttpError(502, "VOICE_PROVIDER_ERROR", "Extraction provider failed.");
        return await res.json();
      },
    };
  }
}

export function resolveVoiceProviders(
  config: AppConfig,
  override?: VoiceProviderBundle,
): VoiceProviderBundle | null {
  if (override) return override;
  if (config.voiceProvider === "test_rule") return new TestRuleVoiceProvider();
  if (config.voiceProvider === "sarvam" && config.voice.sarvamApiKey) {
    return new SarvamVoiceProvider(config.voice.sarvamApiKey);
  }
  if (config.voiceProvider === "http" && config.voice.sttUrl && config.voice.extractUrl) {
    return new HttpVoiceProvider({
      sttUrl: config.voice.sttUrl,
      extractUrl: config.voice.extractUrl,
      apiKey: config.voice.apiKey,
    });
  }
  return null;
}
