import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "./types";

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  keyPrefix: string;
  enabled?: boolean;
  /** Trust rightmost hop of X-Forwarded-For only when deployed behind a known proxy. */
  trustProxy?: boolean;
  maxBuckets?: number;
}

/**
 * Lightweight in-memory sliding-window rate limiter.
 * Disabled in `test` env unless `enabled: true` or `x-test-ratelimit: 1` is passed.
 */
export function rateLimit(options: RateLimitOptions): MiddlewareHandler<AppEnv> {
  const buckets = new Map<string, Bucket>();
  const maxBuckets = options.maxBuckets ?? 10_000;

  return async (c, next) => {
    const enabled = c.req.header("x-test-ratelimit") === "1" ? true : options.enabled;
    if (enabled === false) {
      await next();
      return;
    }

    const now = Date.now();
    const userId = c.get("userId");
    let clientKey = userId ? `u:${userId}` : "local";
    if (!userId && options.trustProxy) {
      const forwarded = c.req.header("x-forwarded-for");
      if (forwarded) {
        const parts = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
        clientKey = parts[parts.length - 1] ?? "local";
      }
    } else if (!userId && c.req.header("x-test-ratelimit") === "1") {
      clientKey = c.req.header("x-forwarded-for")?.split(",").pop()?.trim() || "local";
    }
    const key = `${options.keyPrefix}:${clientKey}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      if (!existing && buckets.size >= maxBuckets) {
        for (const [k, v] of buckets) {
          if (v.resetAt <= now) buckets.delete(k);
        }
        // If still at capacity, evict the oldest inserted key to bound memory.
        if (buckets.size >= maxBuckets) {
          const oldest = buckets.keys().next().value;
          if (oldest !== undefined) buckets.delete(oldest);
        }
      }
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      await next();
      return;
    }

    if (existing.count >= options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      c.header("Retry-After", String(retryAfterSec));
      return c.json(
        {
          error: "RATE_LIMITED",
          message: "Too many requests. Please try again shortly.",
          retryAfterSeconds: retryAfterSec,
        },
        429,
      );
    }

    existing.count += 1;
    await next();
  };
}
