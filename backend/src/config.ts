import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8787),
  DATABASE_URL: z.string().default("postgres://localhost:5432/khata_dev"),
  JWT_SECRET: z.string().min(32).default("dev-only-secret-change-me-0123456789abcdef"),
  AUTH_PROVIDER: z.enum(["dev", "google"]).default("dev"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().default("http://localhost:8787/auth/google/callback"),
  APP_ORIGIN: z.string().default("http://localhost:8787"),
});

export type AppConfig = {
  env: "development" | "test" | "production";
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  authProvider: "dev" | "google";
  google: { clientId?: string; clientSecret?: string; redirectUri: string };
  appOrigin: string;
};

const DEV_SECRET = "dev-only-secret-change-me-0123456789abcdef";

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = envSchema.parse(env);

  // rules.md #9: a production build must not run on the dev auth stub.
  if (parsed.NODE_ENV === "production" && parsed.AUTH_PROVIDER === "dev") {
    throw new Error("Refusing to start: AUTH_PROVIDER=dev is not allowed in production.");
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
    appOrigin: parsed.APP_ORIGIN,
  };
}
