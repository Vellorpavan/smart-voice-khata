/**
 * Google sign-in readiness check.
 *
 *   bun run scripts/google-doctor.ts
 *
 * Verifies everything that can be verified without a human at a browser:
 * config shape, credential format, redirect URI, and reachability of Google's
 * discovery + JWKS endpoints. Exits non-zero if sign-in cannot work.
 */

export {};

const RESET = "\u001b[0m";
const RED = "\u001b[31m";
const GREEN = "\u001b[32m";
const YELLOW = "\u001b[33m";
const DIM = "\u001b[2m";
const BOLD = "\u001b[1m";

let failures = 0;
let warnings = 0;

function pass(label: string, detail = ""): void {
  console.log(`  ${GREEN}✓${RESET} ${label}${detail ? ` ${DIM}${detail}${RESET}` : ""}`);
}
function fail(label: string, detail = ""): void {
  failures += 1;
  console.log(`  ${RED}✗${RESET} ${label}${detail ? ` ${DIM}${detail}${RESET}` : ""}`);
}
function warn(label: string, detail = ""): void {
  warnings += 1;
  console.log(`  ${YELLOW}!${RESET} ${label}${detail ? ` ${DIM}${detail}${RESET}` : ""}`);
}
function section(title: string): void {
  console.log(`\n${BOLD}${title}${RESET}`);
}

function redact(value: string): string {
  if (value.length <= 12) return "•".repeat(value.length);
  return `${value.slice(0, 8)}…${value.slice(-4)} (${value.length} chars)`;
}

const env = process.env;

section("1. Environment");

const authProvider = env.AUTH_PROVIDER ?? "dev";
if (authProvider === "google") {
  pass("AUTH_PROVIDER", "google");
} else {
  warn("AUTH_PROVIDER is not 'google'", `currently "${authProvider}" — the dev stub is active`);
}

const clientId = env.GOOGLE_CLIENT_ID ?? "";
const clientSecret = env.GOOGLE_CLIENT_SECRET ?? "";
const redirectUri = env.GOOGLE_REDIRECT_URI ?? "http://localhost:8787/auth/google/callback";
const appOrigin = env.APP_ORIGIN ?? "http://localhost:3000";

if (!clientId) {
  fail("GOOGLE_CLIENT_ID is missing");
} else if (!clientId.endsWith(".apps.googleusercontent.com")) {
  fail(
    "GOOGLE_CLIENT_ID does not look like an OAuth client id",
    "expected it to end with .apps.googleusercontent.com",
  );
} else {
  pass("GOOGLE_CLIENT_ID", redact(clientId));
}

if (!clientSecret) {
  fail("GOOGLE_CLIENT_SECRET is missing");
} else if (!clientSecret.startsWith("GOCSPX-")) {
  warn(
    "GOOGLE_CLIENT_SECRET does not start with GOCSPX-",
    "newer clients may differ; continuing",
  );
} else {
  pass("GOOGLE_CLIENT_SECRET", redact(clientSecret));
}

section("2. Redirect wiring");

if (!env.GOOGLE_REDIRECT_URI) {
  warn("GOOGLE_REDIRECT_URI not set", `defaulting to ${redirectUri}`);
}
pass("Redirect URI to register in Google Cloud", redirectUri);

let parsedRedirect: URL | null = null;
try {
  parsedRedirect = new URL(redirectUri);
  if (parsedRedirect.protocol !== "http:" && parsedRedirect.protocol !== "https:") {
    fail("Redirect URI must be http or https");
  } else {
    pass("Redirect URI is a valid URL");
  }
  if (parsedRedirect.protocol === "http:" && parsedRedirect.hostname !== "localhost") {
    warn(
      "Plain http on a non-localhost host",
      "Google only allows http for localhost; use https elsewhere",
    );
  }
  if (redirectUri.endsWith("/")) {
    warn(
      "Redirect URI ends with a slash",
      "Google matches it exactly; drop the trailing slash",
    );
  }
  if (parsedRedirect.hostname === "127.0.0.1") {
    warn(
      "Redirect URI uses 127.0.0.1",
      "it must match Google Cloud exactly; localhost and 127.0.0.1 are different entries",
    );
  }
} catch {
  fail("GOOGLE_REDIRECT_URI is not a valid URL");
}

pass("App origin after sign-in", appOrigin);

section("3. JWT secret");

const secret = env.JWT_SECRET ?? "";
const DEV_DEFAULT = "dev-only-secret-change-me-0123456789abcdef";
if (!secret) {
  fail("JWT_SECRET is not set", "generate one with: openssl rand -base64 48");
} else if (secret === DEV_DEFAULT) {
  warn(
    "JWT_SECRET is still the development default",
    "fine locally; the server refuses this in production",
  );
} else if (secret.length < 32) {
  fail("JWT_SECRET is shorter than 32 characters");
} else {
  pass("JWT_SECRET", `${secret.length} chars`);
}

section("4. Google endpoints reachable");

async function reachable(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    return response.ok;
  } catch {
    return false;
  }
}

const discoveryOk = await reachable("https://accounts.google.com/.well-known/openid-configuration");
if (discoveryOk) {
  pass("OpenID discovery document");
} else {
  fail("Cannot reach accounts.google.com", "check your network or a proxy");
}

const jwksOk = await reachable("https://www.googleapis.com/oauth2/v3/certs");
if (jwksOk) {
  pass("Google JWKS (ID token signature keys)");
} else {
  fail("Cannot reach the Google JWKS endpoint", "ID tokens could not be verified");
}

if (discoveryOk) {
  try {
    const response = await fetch("https://accounts.google.com/.well-known/openid-configuration");
    const doc = (await response.json()) as { issuer?: string; authorization_endpoint?: string };
    const expectedIssuer = "https://accounts.google.com";
    if (doc.issuer === expectedIssuer) {
      pass("Issuer matches what the provider validates", doc.issuer);
    } else {
      warn("Google reports an unexpected issuer", String(doc.issuer));
    }
  } catch {
    warn("Could not parse the discovery document");
  }
}

section("Result");

if (failures > 0) {
  console.log(`  ${RED}${failures} blocking problem(s)${RESET}, ${warnings} warning(s).`);
  console.log(`\n  ${DIM}See backend/docs/google-signin.md for the console steps.${RESET}\n`);
  process.exit(1);
}

if (warnings > 0) {
  console.log(`  ${YELLOW}Ready with ${warnings} warning(s).${RESET}`);
} else {
  console.log(`  ${GREEN}All checks passed.${RESET}`);
}

let apiOrigin = "http://localhost:8787";
if (parsedRedirect) apiOrigin = parsedRedirect.origin;

console.log(`
  ${BOLD}Next:${RESET} start the server and open

    ${BOLD}${apiOrigin}/auth/google/start${RESET}

  Sign in with a Google account. Google will redirect to
    ${redirectUri}
  and our server will then send the browser to
    ${appOrigin}/auth/callback?code=…
  A "code" in that URL means the whole flow completed.
`);
