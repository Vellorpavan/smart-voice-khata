import { Hono } from "hono";
import { cors } from "hono/cors";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OutboxHub } from "../data/outbox";
import { errorBody } from "./errors";
import { authRoutes } from "./routes/auth";
import { businessRoutes, invitationRoutes } from "./routes/businesses";
import { draftRoutes, ledgerDraftRoutes } from "./routes/drafts";
import { ledgerRoutes } from "./routes/ledgers";
import { meRoutes } from "./routes/me";
import { relationshipRoutes } from "./routes/relationships";
import { interpretDraftRoutes, voiceRoutes } from "./routes/voice";
import { rateLimit } from "./rateLimit";
import type { AppDeps, AppEnv } from "./types";

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const resolvedDeps: AppDeps = {
    ...deps,
    outboxHub: deps.outboxHub ?? new OutboxHub(),
  };

  app.use(
    "*",
    cors({
      origin: deps.config.appOrigin,
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["content-type", "authorization", "idempotency-key"],
      maxAge: 600,
    }),
  );

  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'",
    );
  });

  app.get("/health", (c) => c.json({ ok: true, env: deps.config.env }));

  const rlEnabled = deps.config.env !== "test";
  app.use("/auth/google/start", rateLimit({ windowMs: 60_000, max: 30, keyPrefix: "auth-start", enabled: rlEnabled }));
  app.use("/auth/supabase/start", rateLimit({ windowMs: 60_000, max: 30, keyPrefix: "supa-start", enabled: rlEnabled }));
  app.use("/auth/supabase/exchange", rateLimit({ windowMs: 60_000, max: 30, keyPrefix: "supa-exchange", enabled: rlEnabled }));
  app.use("/auth/exchange", rateLimit({ windowMs: 60_000, max: 30, keyPrefix: "auth-exchange", enabled: rlEnabled }));
  app.use("/auth/refresh", rateLimit({ windowMs: 60_000, max: 30, keyPrefix: "auth-refresh", enabled: rlEnabled }));
  app.use("/businesses/*/invitations", rateLimit({ windowMs: 60_000, max: 20, keyPrefix: "invite-create", enabled: rlEnabled }));
  app.use("/invitations/accept", rateLimit({ windowMs: 60_000, max: 20, keyPrefix: "invite-accept", enabled: rlEnabled }));
  app.use("/voice/transcribe", rateLimit({ windowMs: 60_000, max: 20, keyPrefix: "voice-transcribe", enabled: rlEnabled }));
  app.use("/drafts/interpret", rateLimit({ windowMs: 60_000, max: 20, keyPrefix: "drafts-interpret", enabled: rlEnabled }));
  app.use("/drafts/parse-text", rateLimit({ windowMs: 60_000, max: 30, keyPrefix: "drafts-parse-text", enabled: rlEnabled }));

  app.route("/auth", authRoutes(resolvedDeps));
  app.route("/me", meRoutes(resolvedDeps));
  app.route("/businesses", businessRoutes(resolvedDeps));
  app.route("/invitations", invitationRoutes(resolvedDeps));
  app.route("/relationships", relationshipRoutes(resolvedDeps));
  app.route("/ledgers", ledgerRoutes(resolvedDeps));
  app.route("/ledgers", ledgerDraftRoutes(resolvedDeps));
  app.route("/drafts", interpretDraftRoutes(resolvedDeps));
  app.route("/drafts", draftRoutes(resolvedDeps));
  app.route("/voice", voiceRoutes(resolvedDeps));

  const webDirs = [
    new URL("../../web", import.meta.url).pathname,
    join(process.cwd(), "backend", "web"),
    join(process.cwd(), "web"),
  ];
  const serveWeb = (file: string, contentType: string) => {
    for (const dir of webDirs) {
      const full = join(dir, file);
      if (existsSync(full)) {
        return { content: readFileSync(full, "utf8"), contentType };
      }
    }
    return null;
  };
  app.get("/", (c) => {
    const asset = serveWeb("index.html", "text/html; charset=utf-8");
    return asset ? c.html(asset.content) : c.json({ ok: true, service: "smart-voice-khata" });
  });
  app.get("/app.js", (c) => {
    const asset = serveWeb("app.js", "application/javascript; charset=utf-8");
    return asset
      ? c.body(asset.content, 200, { "content-type": asset.contentType, "cache-control": "public, max-age=300" })
      : c.notFound();
  });
  app.get("/styles.css", (c) => {
    const asset = serveWeb("styles.css", "text/css; charset=utf-8");
    return asset
      ? c.body(asset.content, 200, { "content-type": asset.contentType, "cache-control": "public, max-age=300" })
      : c.notFound();
  });

  app.onError((error, c) => {
    const { status, body } = errorBody(error);
    // Log the error class and message only. Never request bodies, audio or PII.
    // Tests deliberately provoke failures; silence the log there.
    if (status >= 500 && deps.config.env !== "test") {
      const name = error instanceof Error ? error.name : "Error";
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[${status}] ${name}: ${message}`);
    }
    return c.json(body, status as 400);
  });

  app.notFound((c) => c.json({ error: "NOT_FOUND" }, 404));

  return app;
}
