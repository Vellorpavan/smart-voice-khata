import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8787),
  DATABASE_URL: z.string().default("postgres://localhost:5432/khata_dev"),
  JWT_SECRET: z.string().min(32).default("dev-only-secret-change-me-0123456789abcdef"),
  AUTH_PROVIDER: z.enum(["dev", "google", "supabase"]).default("dev"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().default("http://localhost:8787/auth/google/callback"),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_ANON_KEY: z.string().optional(),
  APP_ORIGIN: z.string().default("http://localhost:8787"),
  VOICE_PROVIDER: z.enum(["none", "test_rule", "http", "sarvam", "gnani"]).default("none"),
  VOICE_STT_URL: z.string().optional(),
  VOICE_EXTRACT_URL: z.string().optional(),
  VOICE_API_KEY: z.string().optional(),
  SARVAM_API_KEY: z.string().optional(),
  GNANI_API_KEY: z.string().optional(),
});

export type AppConfig = {
  env: "development" | "test" | "production";
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  authProvider: "dev" | "google" | "supabase";
  google: { clientId?: string; clientSecret?: string; redirectUri: string };
  supabase: { url?: string; anonKey?: string };
  appOrigin: string;
  voiceProvider: "none" | "test_rule" | "http" | "sarvam" | "gnani";
  voice: { sttUrl?: string; extractUrl?: string; apiKey?: string; sarvamApiKey?: string; gnaniApiKey?: string };
};

const DEV_SECRET = "dev-only-secret-change-me-0123456789abcdef";

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = envSchema.parse(env);

  // rules.md #9: a production build must not run on the dev auth or test voice stub.
  if (parsed.NODE_ENV === "production" && parsed.AUTH_PROVIDER === "dev") {
    throw new Error("Refusing to start: AUTH_PROVIDER=dev is not allowed in production.");
  }
  if (parsed.NODE_ENV === "production" && parsed.VOICE_PROVIDER === "test_rule") {
    throw new Error("Refusing to start: VOICE_PROVIDER=test_rule is not allowed in production.");
  }
  if (parsed.NODE_ENV === "production" && parsed.JWT_SECRET === DEV_SECRET) {
    throw new Error("Refusing to start: the default JWT secret is not allowed in production.");
  }
  if (parsed.AUTH_PROVIDER === "google") {
    if (!parsed.GOOGLE_CLIENT_ID || !parsed.GOOGLE_CLIENT_SECRET) {
      throw new Error(
        "AUTH_PROVIDER=google requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
      );
    }
  }
  if (parsed.AUTH_PROVIDER === "supabase") {
    if (!parsed.SUPABASE_URL || !parsed.SUPABASE_ANON_KEY) {
      throw new Error(
        "AUTH_PROVIDER=supabase requires SUPABASE_URL and SUPABASE_ANON_KEY.",
      );
    }
  }
  if (parsed.VOICE_PROVIDER === "http") {
    if (!parsed.VOICE_STT_URL || !parsed.VOICE_EXTRACT_URL) {
      throw new Error(
        "VOICE_PROVIDER=http requires VOICE_STT_URL and VOICE_EXTRACT_URL.",
      );
    }
  }
  if (parsed.VOICE_PROVIDER === "sarvam" && !parsed.SARVAM_API_KEY) {
    throw new Error("VOICE_PROVIDER=sarvam requires SARVAM_API_KEY.");
  }
  if (parsed.VOICE_PROVIDER === "gnani" && !parsed.GNANI_API_KEY) {
    throw new Error("VOICE_PROVIDER=gnani requires GNANI_API_KEY.");
  }

  return {
    env: parsed.NODE_ENV,
    port: parsed.PORT,
    databaseUrl: parsed.DATABASE_URL,
    jwtSecret: parsed.JWT_SECRET,
    authProvider: parsed.AUTH_PROVIDER,
    google: {
      ...(parsed.GOOGLE_CLIENT_ID ? { clientId: parsed.GOOGLE_CLIENT_ID } : {}),
      ...(parsed.GOOGLE_CLIENT_SECRET ? { clientSecret: parsed.GOOGLE_CLIENT_SECRET } : {}),
      redirectUri: parsed.GOOGLE_REDIRECT_URI,
    },
    supabase: {
      ...(parsed.SUPABASE_URL ? { url: parsed.SUPABASE_URL.replace(/\/$/, "") } : {}),
      ...(parsed.SUPABASE_ANON_KEY ? { anonKey: parsed.SUPABASE_ANON_KEY } : {}),
    },
    appOrigin: parsed.APP_ORIGIN,
    voiceProvider: parsed.VOICE_PROVIDER,
    voice: {
      ...(parsed.VOICE_STT_URL ? { sttUrl: parsed.VOICE_STT_URL } : {}),
      ...(parsed.VOICE_EXTRACT_URL ? { extractUrl: parsed.VOICE_EXTRACT_URL } : {}),
      ...(parsed.VOICE_API_KEY ? { apiKey: parsed.VOICE_API_KEY } : {}),
      ...(parsed.SARVAM_API_KEY ? { sarvamApiKey: parsed.SARVAM_API_KEY } : {}),
      ...(parsed.GNANI_API_KEY ? { gnaniApiKey: parsed.GNANI_API_KEY } : {}),
    },
  };
}
