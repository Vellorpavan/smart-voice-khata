import { Hono } from "hono";
import { z } from "zod";
import { GoogleAuthProvider } from "../../auth/google";
import {
  createOpaqueToken,
  createRefreshToken,
  hashToken,
  issueAccessToken,
  pkceChallenge,
} from "../../auth/tokens";
import {
  createSession,
  findSessionByHash,
  revokeSession,
  rotateSession,
} from "../../data/sessions";
import { toPublicUser, upsertIdentity } from "../../data/users";
import { HttpError, parseBody } from "../errors";
import type { AppDeps, AppEnv } from "../types";

const devLoginSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(120).optional(),
});

const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });

export function authRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db, config } = deps;

  function googleProvider(): GoogleAuthProvider {
    if (config.authProvider !== "google" || !config.google.clientId || !config.google.clientSecret) {
      throw new HttpError(503, "GOOGLE_NOT_CONFIGURED", "Google sign-in is not configured.");
    }
    return new GoogleAuthProvider({
      clientId: config.google.clientId,
      clientSecret: config.google.clientSecret,
      redirectUri: config.google.redirectUri,
    });
  }

  async function issueSession(userId: string): Promise<{
    accessToken: string;
    refreshToken: string;
  }> {
    const refresh = createRefreshToken();
    await createSession(db, userId, refresh.hash, refresh.expiresAt);
    return {
      accessToken: await issueAccessToken(userId, config.jwtSecret),
      refreshToken: refresh.token,
    };
  }

  /**
   * Development-only login stub. Never registered in production (config refuses
   * to start with AUTH_PROVIDER=dev when NODE_ENV=production).
   */
  app.post("/dev/login", async (c) => {
    if (config.authProvider !== "dev") throw new HttpError(404, "NOT_FOUND");
    const body = parseBody(devLoginSchema, await c.req.json());
    const email = body.email.toLowerCase();
    const user = await upsertIdentity(db, {
      provider: "dev",
      subject: email,
      email,
      emailVerified: true,
      ...(body.name ? { name: body.name } : {}),
    });
    const tokens = await issueSession(user.id);
    return c.json({ ...tokens, user: toPublicUser(user) });
  });

  app.get("/google/start", async (c) => {
    const provider = googleProvider();
    const state = createOpaqueToken();
    const verifier = createOpaqueToken();
    await db`
      INSERT INTO oauth_states (state, code_verifier, expires_at)
      VALUES (${state}, ${verifier}, now() + interval '10 minutes')
    `;
    return c.json({
      authorizationUrl: provider.buildAuthorizationUrl({
        state,
        codeChallenge: pkceChallenge(verifier),
      }),
    });
  });

  app.get("/google/callback", async (c) => {
    const provider = googleProvider();
    const code = c.req.query("code");
    const state = c.req.query("state");
    if (!code || !state) throw new HttpError(422, "INVALID_CALLBACK", "code and state are required.");

    const rows = await db<{ code_verifier: string; expires_at: Date }[]>`
      SELECT code_verifier, expires_at FROM oauth_states WHERE state = ${state}
    `;
    const stored = rows[0];
    if (!stored || new Date(stored.expires_at).getTime() < Date.now()) {
      throw new HttpError(400, "INVALID_STATE", "This sign-in attempt has expired. Start again.");
    }
    await db`DELETE FROM oauth_states WHERE state = ${state}`;

    const identity = await provider.exchange({ code, codeVerifier: stored.code_verifier });
    const user = await upsertIdentity(db, identity);
    const tokens = await issueSession(user.id);
    return c.json({ ...tokens, user: toPublicUser(user) });
  });

  app.post("/refresh", async (c) => {
    const { refreshToken } = parseBody(refreshSchema, await c.req.json());
    const session = await findSessionByHash(db, hashToken(refreshToken));
    if (!session || session.revoked_at || new Date(session.expires_at).getTime() < Date.now()) {
      throw new HttpError(401, "INVALID_REFRESH", "This session is expired or revoked.");
    }
    const next = createRefreshToken();
    await rotateSession(db, session.id, session.user_id, next.hash, next.expiresAt);
    return c.json({
      accessToken: await issueAccessToken(session.user_id, config.jwtSecret),
      refreshToken: next.token,
    });
  });

  app.post("/logout", async (c) => {
    const { refreshToken } = parseBody(refreshSchema, await c.req.json());
    const session = await findSessionByHash(db, hashToken(refreshToken));
    if (session) await revokeSession(db, session.id);
    return c.json({ ok: true });
  });

  return app;
}
