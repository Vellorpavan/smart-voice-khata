import type { Context } from "hono";

/**
 * Resolves the public browser origin from forwarded/host headers (e.g. Vercel
 * previews or production domains), falling back to `configuredOrigin`.
 */
export function resolvePublicOrigin(c: Context, configuredOrigin: string): string {
  const fwdHost = c.req.header("x-forwarded-host");
  if (fwdHost) {
    const proto = c.req.header("x-forwarded-proto") || "https";
    return `${proto}://${fwdHost.split(",")[0]!.trim()}`;
  }
  const host = c.req.header("host");
  if (host && !host.startsWith("localhost") && !host.startsWith("127.0.0.1")) {
    const proto = c.req.header("x-forwarded-proto") || "https";
    return `${proto}://${host}`;
  }
  return configuredOrigin.replace(/\/$/, "");
}
