import type { Context, Next } from "hono";
import type { AppConfig } from "../config";
import type { Db } from "../db/client";
import { findUserById } from "../data/users";
import { verifyAccessToken } from "../auth/tokens";
import { HttpError } from "./errors";
import type { AppEnv } from "./types";

export function requireAuth(config: AppConfig, db?: Db) {
  return async (c: Context<AppEnv>, next: Next): Promise<void> => {
    const header = c.req.header("authorization");
    if (!header || !header.startsWith("Bearer ")) {
      throw new HttpError(401, "UNAUTHENTICATED", "A bearer access token is required.");
    }
    let userId: string;
    try {
      const verified = await verifyAccessToken(header.slice("Bearer ".length), config.jwtSecret);
      userId = verified.userId;
    } catch {
      throw new HttpError(401, "UNAUTHENTICATED", "The access token is invalid or expired.");
    }
    if (db) {
      const activeUser = await findUserById(db, userId);
      if (!activeUser) {
        throw new HttpError(401, "UNAUTHENTICATED", "The user account is no longer active.");
      }
    }
    c.set("userId", userId);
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
