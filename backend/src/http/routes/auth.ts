import { Hono } from "hono";
import { z } from "zod";
import { GoogleAuthProvider } from "../../auth/google";
import type { AuthProvider } from "../../auth/provider";
import {
  createOpaqueToken,
  createRefreshToken,
  hashToken,
  issueAccessToken,
  pkceChallenge,
} from "../../auth/tokens";
import {
  createLoginCode,
  consumeLoginCode,
  LOGIN_CODE_TTL_MS,
  purgeExpiredLoginCodes,
} from "../../data/loginCodes";
import {
  createSession,
  findSessionByHash,
  revokeSession,
  rotateSession,
} from "../../data/sessions";
import { toPublicUser, upsertIdentity } from "../../data/users";
import { renderDevCallbackPage } from "../devCallbackPage";
import { HttpError, parseBody } from "../errors";
import type { AppDeps, AppEnv } from "../types";

const devLoginSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(120).optional(),
});

const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });
const exchangeSchema = z.object({ code: z.string().min(16).max(200) });

export function authRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db, config } = deps;

  function googleProvider(): AuthProvider {
    const injected = deps.providers?.google;
    if (injected) return injected;

    if (config.authProvider !== "google" || !config.google.clientId || !config.google.clientSecret) {
      throw new HttpError(
        503,
        "GOOGLE_NOT_CONFIGURED",
        "Google sign-in is not configured. Set AUTH_PROVIDER=google and the GOOGLE_* credentials.",
      );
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

  /**
   * Starts the Google authorization-code + PKCE flow.
   *
   * Browser default: 302 to Google.
   * `?mode=json`: returns the URL instead, for tools and tests.
   */
  app.get("/google/start", async (c) => {
    const provider = googleProvider();
    await purgeExpiredLoginCodes(db);
    await db`DELETE FROM oauth_states WHERE expires_at < now() - interval '1 hour'`;

    const state = createOpaqueToken();
    const verifier = createOpaqueToken();
    await db`
      INSERT INTO oauth_states (state, code_verifier, expires_at)
      VALUES (${state}, ${verifier}, now() + interval '10 minutes')
    `;

    const authorizationUrl = provider.buildAuthorizationUrl({
      state,
      codeChallenge: pkceChallenge(verifier),
    });

    if (c.req.query("mode") === "json") {
      return c.json({ authorizationUrl });
    }
    return c.redirect(authorizationUrl, 302);
  });

  /**
   * Google redirects here. On success we mint a session, then hand the browser
   * a 60-second single-use code and redirect to the app. Tokens never appear in
   * a URL.
   */
  app.get("/google/callback", async (c) => {
    const provider = googleProvider();
    const code = c.req.query("code");
    const state = c.req.query("state");

    // Google reports user-side failures (consent denied) as query params.
    const oauthError = c.req.query("error");
    if (oauthError) {
      throw new HttpError(
        400,
        "GOOGLE_CONSENT_FAILED",
        c.req.query("error_description") ?? oauthError,
      );
    }

    if (!code || !state) {
      throw new HttpError(422, "INVALID_CALLBACK", "code and state are required.");
    }

    // Atomic single-use consumption: DELETE ... RETURNING cannot be replayed.
    const stateRows = await db<{ code_verifier: string; expires_at: Date }[]>`
      DELETE FROM oauth_states
      WHERE state = ${state}
        AND expires_at > now()
      RETURNING code_verifier, expires_at
    `;
    const stored = stateRows[0];
    if (!stored) {
      throw new HttpError(
        400,
        "INVALID_STATE",
        "This sign-in attempt is unknown, already used, or expired. Start again.",
      );
    }

    const identity = await provider.exchange({ code, codeVerifier: stored.code_verifier });

    // An unverified Google email cannot be trusted as an identity claim.
    if (identity.provider === "google" && !identity.emailVerified) {
      throw new HttpError(
        403,
        "EMAIL_NOT_VERIFIED",
        "Your Google account's email address is not verified.",
      );
    }

    const user = await upsertIdentity(db, identity);
    await issueSession(user.id);

    const raw = createOpaqueToken();
    await createLoginCode(
      db,
      user.id,
      hashToken(raw),
      new Date(Date.now() + LOGIN_CODE_TTL_MS),
    );

    const target = new URL("/auth/callback", config.appOrigin);
    target.searchParams.set("code", raw);
    return c.redirect(target.toString(), 302);
  });

  /**
   * Redeems the one-time handoff code from the redirect for real tokens.
   * POST body, never a URL, so the code cannot be replayed from history.
   */
  app.post("/exchange", async (c) => {
    const { code } = parseBody(exchangeSchema, await c.req.json());
    const userId = await consumeLoginCode(db, hashToken(code));
    if (!userId) {
      throw new HttpError(
        410,
        "LOGIN_CODE_INVALID",
        "This sign-in code is invalid, already used, or expired. Start again.",
      );
    }
    const tokens = await issueSession(userId);
    return c.json(tokens);
  });

  /**
   * Development-only landing page that redeems the handoff code in the browser,
   * so the flow can be verified without a mobile client. Not served in production.
   */
  app.get("/callback", (c) => {
    if (config.env === "production") throw new HttpError(404, "NOT_FOUND");
    return c.html(renderDevCallbackPage());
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
