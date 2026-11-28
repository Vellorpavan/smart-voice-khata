import { Hono } from "hono";
import { cors } from "hono/cors";
import { errorBody } from "./errors";
import { authRoutes } from "./routes/auth";
import { businessRoutes, invitationRoutes } from "./routes/businesses";
import { ledgerRoutes } from "./routes/ledgers";
import { meRoutes } from "./routes/me";
import { relationshipRoutes } from "./routes/relationships";
import type { AppDeps, AppEnv } from "./types";

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use(
    "*",
    cors({
      origin: deps.config.appOrigin,
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["content-type", "authorization", "idempotency-key"],
      maxAge: 600,
    }),
  );

  app.get("/health", (c) => c.json({ ok: true, env: deps.config.env }));

  app.route("/auth", authRoutes(deps));
  app.route("/me", meRoutes(deps));
  app.route("/businesses", businessRoutes(deps));
  app.route("/invitations", invitationRoutes(deps));
  app.route("/relationships", relationshipRoutes(deps));
  app.route("/ledgers", ledgerRoutes(deps));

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
