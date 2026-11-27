import type { Context, Next } from "hono";
import type { AppConfig } from "../config";
import { verifyAccessToken } from "../auth/tokens";
import { HttpError } from "./errors";
import type { AppEnv } from "./types";

export function requireAuth(config: AppConfig) {
  return async (c: Context<AppEnv>, next: Next): Promise<void> => {
    const header = c.req.header("authorization");
    if (!header || !header.startsWith("Bearer ")) {
      throw new HttpError(401, "UNAUTHENTICATED", "A bearer access token is required.");
    }
    try {
      const { userId } = await verifyAccessToken(header.slice("Bearer ".length), config.jwtSecret);
      c.set("userId", userId);
    } catch {
      throw new HttpError(401, "UNAUTHENTICATED", "The access token is invalid or expired.");
    }
    await next();
  };
}

export function requireIdempotencyKey(c: Context): string {
  const key = c.req.header("idempotency-key");
  if (!key || key.trim().length < 8 || key.length > 200) {
    throw new HttpError(
      422,
      "MISSING_IDEMPOTENCY_KEY",
      "An Idempotency-Key header of 8–200 characters is required.",
    );
  }
  return key.trim();
}
