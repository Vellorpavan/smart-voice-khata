import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { AuthIdentity, AuthProvider } from "../src/auth/provider";
import { pkceChallenge } from "../src/auth/tokens";
import { loadConfig } from "../src/config";
import { createDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { createApp } from "../src/http/app";

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/khata_test";
const APP_ORIGIN = "http://localhost:3000";

const config = loadConfig({
  NODE_ENV: "test",
  DATABASE_URL,
  AUTH_PROVIDER: "google",
  GOOGLE_CLIENT_ID: "test-client-id.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "test-client-secret",
  GOOGLE_REDIRECT_URI: "http://localhost:8787/auth/google/callback",
  JWT_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
  APP_ORIGIN,
});

/**
 * Deterministic stand-in for Google. It records what our code sent and returns
 * a fixed identity, so the whole flow — state, PKCE, single-use codes, session
 * issuance — is exercised without network access to Google.
 */
class FakeGoogle implements AuthProvider {
  readonly id = "google" as const;

  calls: {
    authorize: { state: string; codeChallenge: string }[];
    exchange: { code: string; codeVerifier: string }[];
  } = { authorize: [], exchange: [] };

  failNext = false;

  identity: AuthIdentity = {
    provider: "google",
    subject: "google-sub-123",
    email: "ravi@gmail.com",
    emailVerified: true,
    name: "Ravi Kumar",
  };

  reset(): void {
    this.calls = { authorize: [], exchange: [] };
    this.failNext = false;
    this.identity = {
      provider: "google",
      subject: "google-sub-123",
      email: "ravi@gmail.com",
      emailVerified: true,
      name: "Ravi Kumar",
    };
  }

  buildAuthorizationUrl(input: { state: string; codeChallenge: string }): string {
    this.calls.authorize.push(input);
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("state", input.state);
    url.searchParams.set("code_challenge", input.codeChallenge);
    return url.toString();
  }

  async exchange(input: { code: string; codeVerifier: string }): Promise<AuthIdentity> {
    this.calls.exchange.push(input);
    if (this.failNext) throw new Error("Google rejected the authorization code");
    return this.identity;
  }
}

const fake = new FakeGoogle();
const db = createDb(DATABASE_URL, { max: 5 });
const app = createApp({ db, config, providers: { google: fake } });

interface ApiResponse {
  status: number;
  body: any;
  location: string | null;
}

async function api(
  method: string,
  path: string,
  options: { token?: string; body?: unknown } = {},
): Promise<ApiResponse> {
  const response = await app.request(path, {
    method,
    redirect: "manual",
    headers: {
      "content-type": "application/json",
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    location: response.headers.get("location"),
  };
}

/** Runs start → callback and returns the handoff code from the redirect. */
async function signInWithGoogle(): Promise<{ code: string; state: string; verifierChallenge: string }> {
  const start = await api("GET", "/auth/google/start?mode=json");
  expect(start.status).toBe(200);
  const authorizationUrl = new URL(start.body.authorizationUrl as string);
  const state = authorizationUrl.searchParams.get("state") as string;
  const verifierChallenge = authorizationUrl.searchParams.get("code_challenge") as string;

  const callback = await api("GET", `/auth/google/callback?code=google-auth-code&state=${state}`);
  expect(callback.status).toBe(302);
  const redirect = new URL(callback.location as string);
  const code = redirect.searchParams.get("code") as string;
  return { code, state, verifierChallenge };
}

beforeAll(async () => {
  await migrate(db, new URL("../migrations", import.meta.url).pathname);
});

beforeEach(async () => {
  fake.reset();
  await db`
    TRUNCATE users, sessions, oauth_states, login_codes, businesses, memberships,
             relationships, invitations, ledgers, ledger_events, purchase_lines,
             commands, outbox
    RESTART IDENTITY CASCADE
  `;
});

afterAll(async () => {
  await db.end({ timeout: 5 });
});

describe("google start", () => {
  test("returns a URL with state and a PKCE S256 challenge", async () => {
    const response = await api("GET", "/auth/google/start?mode=json");
    expect(response.status).toBe(200);

    const url = new URL(response.body.authorizationUrl as string);
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(url.searchParams.get("code_challenge")).toBeTruthy();
    expect(fake.calls.authorize).toHaveLength(1);
    expect(fake.calls.authorize[0]?.codeChallenge).toBe(
      url.searchParams.get("code_challenge") as string,
    );
  });

  test("redirects the browser by default", async () => {
    const response = await api("GET", "/auth/google/start");
    expect(response.status).toBe(302);
    expect(response.location).toContain("accounts.google.com");
  });

  test("issues a fresh state per attempt", async () => {
    const first = await api("GET", "/auth/google/start?mode=json");
    const second = await api("GET", "/auth/google/start?mode=json");
    const a = new URL(first.body.authorizationUrl as string).searchParams.get("state");
    const b = new URL(second.body.authorizationUrl as string).searchParams.get("state");
    expect(a).not.toBe(b);
  });
});

describe("google callback", () => {
  test("redirects to the app with a one-time code, never tokens", async () => {
    const start = await api("GET", "/auth/google/start?mode=json");
    const state = new URL(start.body.authorizationUrl as string).searchParams.get("state");

    const callback = await api("GET", `/auth/google/callback?code=abc&state=${state}`);
    expect(callback.status).toBe(302);

    const redirect = new URL(callback.location as string);
    expect(redirect.origin).toBe(APP_ORIGIN);
    expect(redirect.pathname).toBe("/auth/callback");
    expect(redirect.searchParams.get("code")).toBeTruthy();
    expect(callback.location).not.toContain("accessToken");
    expect(callback.location).not.toContain("refreshToken");
  });

  test("sends the stored PKCE verifier to the provider", async () => {
    const { verifierChallenge } = await signInWithGoogle();
    const sent = fake.calls.exchange[0]?.codeVerifier as string;
    expect(sent).toBeTruthy();
    expect(pkceChallenge(sent)).toBe(verifierChallenge);
  });

  test("a state can only be used once", async () => {
    const start = await api("GET", "/auth/google/start?mode=json");
    const state = new URL(start.body.authorizationUrl as string).searchParams.get("state");

    const first = await api("GET", `/auth/google/callback?code=abc&state=${state}`);
    expect(first.status).toBe(302);

    const replay = await api("GET", `/auth/google/callback?code=abc&state=${state}`);
    expect(replay.status).toBe(400);
    expect(replay.body.error).toBe("INVALID_STATE");
    expect(fake.calls.exchange).toHaveLength(1);
  });

  test("an unknown state is refused", async () => {
    const response = await api("GET", "/auth/google/callback?code=abc&state=not-a-real-state");
    expect(response.status).toBe(400);
    expect(response.body.error).toBe("INVALID_STATE");
    expect(fake.calls.exchange).toHaveLength(0);
  });

  test("an expired state is refused", async () => {
    await db`
      INSERT INTO oauth_states (state, code_verifier, expires_at)
      VALUES ('stale-state', 'verifier', now() - interval '1 minute')
    `;
    const response = await api("GET", "/auth/google/callback?code=abc&state=stale-state");
    expect(response.status).toBe(400);
    expect(response.body.error).toBe("INVALID_STATE");
    expect(fake.calls.exchange).toHaveLength(0);
  });

  test("a denied consent surfaces as a clear error", async () => {
    const response = await api(
      "GET",
      "/auth/google/callback?error=access_denied&error_description=User+denied",
    );
    expect(response.status).toBe(400);
    expect(response.body.error).toBe("GOOGLE_CONSENT_FAILED");
  });

  test("a failed exchange creates no user and no session", async () => {
    const start = await api("GET", "/auth/google/start?mode=json");
    const state = new URL(start.body.authorizationUrl as string).searchParams.get("state");
    fake.failNext = true;

    const callback = await api("GET", `/auth/google/callback?code=abc&state=${state}`);
    expect(callback.status).toBe(500);

    const users = await db`SELECT count(*)::int AS n FROM users`;
    const sessions = await db`SELECT count(*)::int AS n FROM sessions`;
    const codes = await db`SELECT count(*)::int AS n FROM login_codes`;
    expect(users[0]?.n).toBe(0);
    expect(sessions[0]?.n).toBe(0);
    expect(codes[0]?.n).toBe(0);
  });

  test("an unverified Google email is refused", async () => {
    const start = await api("GET", "/auth/google/start?mode=json");
    const state = new URL(start.body.authorizationUrl as string).searchParams.get("state");
    fake.identity = { ...fake.identity, emailVerified: false };

    const callback = await api("GET", `/auth/google/callback?code=abc&state=${state}`);
    expect(callback.status).toBe(403);
    expect(callback.body.error).toBe("EMAIL_NOT_VERIFIED");

    const users = await db`SELECT count(*)::int AS n FROM users`;
    expect(users[0]?.n).toBe(0);
  });
});

describe("dev callback page", () => {
  test("is served outside production", async () => {
    const response = await app.request("/auth/callback?code=anything", { redirect: "manual" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain("/auth/exchange");
    // The code must be read in the browser, never interpolated into markup.
    expect(html).not.toContain("code=anything");
  });
});

describe("code exchange", () => {
  test("exchanges a handoff code for working tokens", async () => {
    const { code } = await signInWithGoogle();

    const exchanged = await api("POST", "/auth/exchange", { body: { code } });
    expect(exchanged.status).toBe(200);
    expect(exchanged.body.accessToken).toBeTruthy();
    expect(exchanged.body.refreshToken).toBeTruthy();

    const me = await api("GET", "/me", { token: exchanged.body.accessToken });
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("ravi@gmail.com");
    expect(me.body.user.displayName).toBe("Ravi Kumar");
  });

  test("a handoff code cannot be redeemed twice", async () => {
    const { code } = await signInWithGoogle();

    const first = await api("POST", "/auth/exchange", { body: { code } });
    expect(first.status).toBe(200);

    const second = await api("POST", "/auth/exchange", { body: { code } });
    expect(second.status).toBe(410);
    expect(second.body.error).toBe("LOGIN_CODE_INVALID");
  });

  test("an unknown handoff code is refused", async () => {
    const response = await api("POST", "/auth/exchange", { body: { code: "x".repeat(32) } });
    expect(response.status).toBe(410);
  });

  test("an expired handoff code is refused", async () => {
    const { code } = await signInWithGoogle();
    const { hashToken } = await import("../src/auth/tokens");
    await db`
      UPDATE login_codes SET expires_at = now() - interval '1 minute'
      WHERE code_hash = ${hashToken(code)}
    `;
    const response = await api("POST", "/auth/exchange", { body: { code } });
    expect(response.status).toBe(410);
  });

  test("only the hash of the handoff code is stored", async () => {
    const { code } = await signInWithGoogle();
    const rows = await db<{ code_hash: string }[]>`SELECT code_hash FROM login_codes`;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.code_hash).not.toBe(code);
    expect(rows[0]?.code_hash).toHaveLength(64);
  });

  test("the issued refresh token rotates normally", async () => {
    const { code } = await signInWithGoogle();
    const exchanged = await api("POST", "/auth/exchange", { body: { code } });

    const refreshed = await api("POST", "/auth/refresh", {
      body: { refreshToken: exchanged.body.refreshToken },
    });
    expect(refreshed.status).toBe(200);

    const reused = await api("POST", "/auth/refresh", {
      body: { refreshToken: exchanged.body.refreshToken },
    });
    expect(reused.status).toBe(401);
  });
});

describe("identity mapping", () => {
  test("returning the same Google subject reuses one user row", async () => {
    const first = await signInWithGoogle();
    await api("POST", "/auth/exchange", { body: { code: first.code } });
    const second = await signInWithGoogle();
    await api("POST", "/auth/exchange", { body: { code: second.code } });

    const users = await db`SELECT count(*)::int AS n FROM users`;
    expect(users[0]?.n).toBe(1);
  });

  test("the same email with a different Google subject is a different user", async () => {
    const first = await signInWithGoogle();
    await api("POST", "/auth/exchange", { body: { code: first.code } });

    fake.identity = { ...fake.identity, subject: "google-sub-999" };
    const second = await signInWithGoogle();
    await api("POST", "/auth/exchange", { body: { code: second.code } });

    const users = await db`SELECT count(*)::int AS n FROM users`;
    expect(users[0]?.n).toBe(2);
  });
});
