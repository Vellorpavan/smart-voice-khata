import { HttpError } from "../http/errors";
import { TestRuleVoiceProvider } from "./providers";
import type {
  ExtractionProvider,
  SpeechToTextProvider,
  TranscribeInput,
  TranscribeResult,
  VoiceProviderBundle,
} from "./types";

type GnaniResponse = {
  transcript?: string;
  text?: string;
  language_code?: string;
  data?: {
    transcript?: string;
    language_code?: string;
  };
};

export class GnaniVoiceProvider implements VoiceProviderBundle {
  private readonly apiKey: string;
  readonly stt: SpeechToTextProvider;
  readonly extractor: ExtractionProvider;

  constructor(opts: { apiKey: string }) {
    this.apiKey = opts.apiKey;

    this.stt = {
      name: "gnani_vachana",
      transcribe: async (input: TranscribeInput): Promise<TranscribeResult> => {
        const copy = new Uint8Array(input.audio.byteLength);
        copy.set(input.audio);
        const normalizedMime = input.mimeType === "video/webm" ? "audio/webm" : input.mimeType;
        const ext = normalizedMime.split("/")[1]?.split(";")[0] ?? "webm";
        const file = new File([copy], `audio.${ext}`, { type: normalizedMime });

        const languageCode =
          input.languageHint === "te"
            ? "te-IN"
            : input.languageHint === "en"
              ? "en-IN"
              : "indic-auto";

        const form = new FormData();
        form.append("audio_file", file);
        form.append("model", "prisma-v3.0");
        form.append("language_code", languageCode);

        let res: Response;
        try {
          res = await fetch("https://api.vachana.ai/stt/v3", {
            method: "POST",
            headers: {
              "X-API-Key-ID": this.apiKey,
            },
            body: form,
            signal: AbortSignal.timeout(15_000),
          });
        } catch (err) {
          if (err instanceof HttpError) throw err;
          throw new HttpError(502, "VOICE_PROVIDER_ERROR", "Gnani STT request failed.");
        }

        if (!res.ok) {
          throw new HttpError(502, "VOICE_PROVIDER_ERROR", `Gnani STT failed (${res.status}).`);
        }

        const json = (await res.json()) as GnaniResponse;
        const transcript = (json.transcript ?? json.text ?? json.data?.transcript ?? "").trim();
        if (!transcript) {
          throw new HttpError(502, "VOICE_PROVIDER_ERROR", "Gnani STT returned an empty transcript.");
        }

        return {
          transcript,
          languageDetected: json.language_code ?? json.data?.language_code ?? languageCode,
          ...(input.durationSeconds !== undefined ? { durationSeconds: input.durationSeconds } : {}),
        };
      },
    };

    this.extractor = new TestRuleVoiceProvider().extractor;
  }
}
