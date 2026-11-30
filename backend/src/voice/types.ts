export const MAX_VOICE_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB (Gate 0)
export const MAX_VOICE_DURATION_SECONDS = 60; // 60 seconds (Gate 0)

export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/ogg",
  "audio/webm",
  "video/webm",
  "audio/flac",
]);

export interface TranscribeInput {
  audio: Uint8Array;
  mimeType: string;
  languageHint?: "en" | "te" | "mixed";
  durationSeconds?: number;
}

export interface TranscribeResult {
  transcript: string;
  languageDetected: string;
  confidence?: number;
  durationSeconds?: number;
}

export interface SpeechToTextProvider {
  readonly name: string;
  transcribe(input: TranscribeInput): Promise<TranscribeResult>;
}

export interface ExtractInput {
  transcript: string;
  selectedCustomerName?: string;
  currentBalancePaise: string;
  openDraft?: {
    id: string;
    revision: number;
    kind: "purchase" | "payment" | "settle_all";
  };
}

export interface ExtractionProvider {
  readonly name: string;
  /** Returns raw untrusted JSON that MUST be validated by validateVoiceExtraction. */
  extract(input: ExtractInput): Promise<unknown>;
}

export interface VoiceProviderBundle {
  stt: SpeechToTextProvider;
  extractor: ExtractionProvider;
}
