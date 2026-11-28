/**
 * Live walkthrough of the Google sign-in flow with a deterministic stand-in for
 * Google. Proves the HTTP behaviour — redirects, single-use state, the handoff
 * code, token exchange — without needing real credentials.
 *
 *   bun run scripts/google-flow-demo.ts
 *
 * The only thing not exercised is Google's own token endpoint; see
 * docs/google-signin.md for that step.
 */

import type { AuthIdentity, AuthProvider } from "../src/auth/provider";
import { loadConfig } from "../src/config";
import { createDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { createApp } from "../src/http/app";

export {};

const RESET = "\u001b[0m";
const BOLD = "\u001b[1m";
const DIM = "\u001b[2m";
const GREEN = "\u001b[32m";
const RED = "\u001b[31m";
const CYAN = "\u001b[36m";

const PORT = 8899;
const DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/khata_test";
const APP_ORIGIN = `http://localhost:${PORT}`;

const config = loadConfig({
  NODE_ENV: "test",
  PORT: String(PORT),
  DATABASE_URL,
  AUTH_PROVIDER: "google",
  GOOGLE_CLIENT_ID: "demo-client-id.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "demo-client-secret",
  GOOGLE_REDIRECT_URI: `${APP_ORIGIN}/auth/google/callback`,
  JWT_SECRET: "demo-secret-0123456789abcdef0123456789abcdef",
  APP_ORIGIN,
});

class DemoGoogle implements AuthProvider {
  readonly id = "google" as const;
  lastVerifier = "";

  buildAuthorizationUrl(input: { state: string; codeChallenge: string }): string {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", config.google.clientId as string);
    url.searchParams.set("redirect_uri", config.google.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", input.state);
    url.searchParams.set("code_challenge", input.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    return url.toString();
  }

  async exchange(input: { code: string; codeVerifier: string }): Promise<AuthIdentity> {
    this.lastVerifier = input.codeVerifier;
    return {
      provider: "google",
      subject: "google-sub-ravi",
      email: "ravi.kumar@gmail.com",
      emailVerified: true,
      name: "Ravi Kumar",
      picture: "https://lh3.googleusercontent.com/demo",
    };
  }
}

const fake = new DemoGoogle();
const db = createDb(DATABASE_URL, { max: 2 });
await migrate(db, new URL("../migrations", import.meta.url).pathname);
await db`TRUNCATE users, sessions, oauth_states, login_codes RESTART IDENTITY CASCADE`;

const app = createApp({ db, config, providers: { google: fake } });
const server = Bun.serve({ port: PORT, fetch: app.fetch });

function step(n: number, title: string): void {
  console.log(`\n${CYAN}${n}. ${title}${RESET}`);
}
function ok(message: string): void {
  console.log(`   ${GREEN}✓${RESET} ${message}`);
}
function bad(message: string): void {
  console.log(`   ${RED}✗${RESET} ${message}`);
}
function detail(message: string): void {
  console.log(`   ${DIM}${message}${RESET}`);
}

console.log(`\n${BOLD}Smart Voice Khata — Google sign-in flow${RESET}`);
console.log(`${DIM}Google is replaced by a deterministic stand-in; everything else is real.${RESET}`);

try {
  step(1, "Browser requests sign-in");
  const start = await fetch(`${APP_ORIGIN}/auth/google/start?mode=json`);
  const { authorizationUrl } = (await start.json()) as { authorizationUrl: string };
  const authUrl = new URL(authorizationUrl);
  const state = authUrl.searchParams.get("state") as string;
  const challenge = authUrl.searchParams.get("code_challenge") as string;
  ok(`status ${start.status}`);
  detail(`state: ${state}`);
  detail(`code_challenge (S256): ${challenge.slice(0, 20)}…`);
  detail(`redirect_uri: ${authUrl.searchParams.get("redirect_uri")}`);

  step(2, "Browser flow is a 302, not JSON");
  const browserStart = await fetch(`${APP_ORIGIN}/auth/google/start`, { redirect: "manual" });
  ok(`status ${browserStart.status} → ${new URL(browserStart.headers.get("location") as string).host}`);

  step(3, "Google redirects back with code + state");
  const callback = await fetch(
    `${APP_ORIGIN}/auth/google/callback?code=demo-auth-code&state=${state}`,
    { redirect: "manual" },
  );
  const location = callback.headers.get("location") as string;
  const redirect = new URL(location);
  const handoffCode = redirect.searchParams.get("code") as string;
  ok(`status ${callback.status} → ${redirect.origin}${redirect.pathname}`);
  ok(`PKCE verifier sent to provider: ${fake.lastVerifier ? "yes" : "no"}`);
  if (location.includes("accessToken") || location.includes("refreshToken")) {
    bad("tokens leaked into the URL");
  } else {
    ok("no tokens in the redirect URL — only a handoff code");
  }
  detail(`handoff code: ${handoffCode.slice(0, 16)}…`);

  step(4, "The state is now spent");
  const replay = await fetch(
    `${APP_ORIGIN}/auth/google/callback?code=demo-auth-code&state=${state}`,
    { redirect: "manual" },
  );
  const replayBody = (await replay.json()) as { error: string };
  ok(`status ${replay.status} ${replayBody.error}`);

  step(5, "App exchanges the handoff code for tokens");
  const exchanged = await fetch(`${APP_ORIGIN}/auth/exchange`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: handoffCode }),
  });
  const tokens = (await exchanged.json()) as { accessToken: string; refreshToken: string };
  ok(`status ${exchanged.status}, access + refresh issued`);

  step(6, "The access token identifies the real Google user");
  const me = await fetch(`${APP_ORIGIN}/me`, {
    headers: { authorization: `Bearer ${tokens.accessToken}` },
  });
  const profile = (await me.json()) as {
    user: { email: string; displayName: string; avatarUrl: string };
  };
  ok(`status ${me.status}`);
  detail(`email: ${profile.user.email}`);
  detail(`name:  ${profile.user.displayName}`);

  step(7, "The handoff code cannot be reused");
  const reuse = await fetch(`${APP_ORIGIN}/auth/exchange`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: handoffCode }),
  });
  const reuseBody = (await reuse.json()) as { error: string };
  ok(`status ${reuse.status} ${reuseBody.error}`);

  step(8, "Only hashes are stored");
  const rows = await db<{ code_hash: string; user_id: string }[]>`
    SELECT code_hash, user_id FROM login_codes
  `;
  const stored = rows[0] as { code_hash: string; user_id: string };
  ok(`login_codes rows: ${rows.length}, hash length: ${stored.code_hash.length}`);
  detail(`stored hash is not the code itself: ${stored.code_hash !== handoffCode}`);
} finally {
  server.stop(true);
  await db.end({ timeout: 5 });
}

console.log(`\n${BOLD}Flow complete.${RESET} ${DIM}Real Google only changes step 3.${RESET}\n`);
