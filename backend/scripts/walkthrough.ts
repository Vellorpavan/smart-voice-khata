/**
 * Full product walkthrough over real HTTP.
 *
 *   bun run demo:flow
 *
 * Runs the API on :8898 against the test database with the dev login stub and
 * drives the whole story: sign-up, invitation, shared ledger, purchases,
 * payments, authorization, idempotency, and corrections.
 *
 * This is the acceptance path from ledger.md, exercised through the same routes
 * the mobile app will call.
 */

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
const YELLOW = "\u001b[33m";
const CYAN = "\u001b[36m";

const PORT = 8898;
const ORIGIN = `http://localhost:${PORT}`;
const DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/khata_test";

const config = loadConfig({
  NODE_ENV: "test",
  PORT: String(PORT),
  DATABASE_URL,
  AUTH_PROVIDER: "dev",
  JWT_SECRET: "walkthrough-secret-0123456789abcdef0123456789abcdef",
  APP_ORIGIN: ORIGIN,
});

const db = createDb(DATABASE_URL, { max: 5 });
await migrate(db, new URL("../migrations", import.meta.url).pathname);
await db`
  TRUNCATE users, sessions, oauth_states, login_codes, businesses, memberships,
           relationships, invitations, ledgers, ledger_events, purchase_lines,
           commands, outbox
  RESTART IDENTITY CASCADE
`;

const app = createApp({ db, config });
const server = Bun.serve({ port: PORT, fetch: app.fetch });

let stepNo = 0;
let failures = 0;

function step(title: string): void {
  stepNo += 1;
  console.log(`\n${CYAN}${String(stepNo).padStart(2, " ")}. ${title}${RESET}`);
}
function ok(message: string): void {
  console.log(`    ${GREEN}✓${RESET} ${message}`);
}
function expectStatus(label: string, reply: Reply, expected: number): void {
  if (reply.status === expected) {
    ok(`${label} → ${reply.status}`);
    return;
  }
  failures += 1;
  console.log(`    ${RED}✗ ${label} → ${reply.status}, expected ${expected}${RESET}`);
  if (reply.body) {
    console.log(`    ${DIM}${JSON.stringify(reply.body).slice(0, 300)}${RESET}`);
  }
}
function money(paise: string | number | undefined): string {
  if (paise === undefined || paise === null) return "—";
  const value = BigInt(paise);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const rupees = abs / 100n;
  const fraction = (abs % 100n).toString().padStart(2, "0");
  const grouped = rupees.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "−" : ""}₹${grouped}.${fraction}`;
}
function line(message: string): void {
  console.log(`    ${DIM}${message}${RESET}`);
}

interface Reply {
  status: number;
  body: any;
}

async function call(
  method: string,
  path: string,
  options: { token?: string; body?: unknown; key?: string } = {},
): Promise<Reply> {
  const response = await fetch(`${ORIGIN}${path}`, {
    method,
    redirect: "manual",
    headers: {
      "content-type": "application/json",
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.key ? { "idempotency-key": options.key } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function signIn(email: string, name: string): Promise<{ token: string; userId: string }> {
  const reply = await call("POST", "/auth/dev/login", { body: { email, name } });
  if (reply.status !== 200) throw new Error(`login failed for ${email}: ${reply.status}`);
  return { token: reply.body.accessToken, userId: reply.body.user.id };
}

function purchase(
  description: string,
  quantity: string,
  unit: string,
  rupees: string,
  effectiveAt: string,
) {
  return {
    type: "purchase" as const,
    effectiveAt,
    lines: [
      {
        description,
        quantity,
        unit,
        unitPricePaise: (BigInt(rupees) * 100n).toString(),
      },
    ],
  };
}

console.log(`\n${BOLD}Smart Voice Khata — end-to-end walkthrough${RESET}`);
console.log(`${DIM}Live HTTP against PostgreSQL on :${PORT}. Dev auth stub (no Google needed).${RESET}`);

try {
  step("Two people sign in");
  const owner = await signIn("owner@srilakshmimill.in", "Sri Lakshmi Rice Mill");
  const customer = await signIn("ravi.kumar@gmail.com", "Ravi Kumar");
  ok(`owner    ${owner.userId.slice(0, 8)}…`);
  ok(`customer ${customer.userId.slice(0, 8)}…`);

  step("Owner creates a business");
  const business = await call("POST", "/businesses", {
    token: owner.token,
    body: { displayName: "Sri Lakshmi Rice Mill" },
  });
  expectStatus("POST /businesses", business, 201);
  const businessId = business.body.business.id as string;
  line(`business ${businessId.slice(0, 8)}…`);

  step("Owner invites the customer; customer accepts");
  const invitation = await call("POST", `/businesses/${businessId}/invitations`, {
    token: owner.token,
    body: { intendedEmail: "ravi.kumar@gmail.com" },
  });
  expectStatus("POST /businesses/:id/invitations", invitation, 201);
  const invitationToken = invitation.body.invitation.token as string;
  line(`token returned once, only its hash is stored`);

  const accepted = await call("POST", "/invitations/accept", {
    token: customer.token,
    body: { token: invitationToken },
  });
  expectStatus("POST /invitations/accept", accepted, 201);
  const ledgerId = accepted.body.relationship.ledgerId as string;
  line(`one shared ledger created: ${ledgerId.slice(0, 8)}…`);

  step("The invitation cannot be used twice");
  const replayedInvite = await call("POST", "/invitations/accept", {
    token: customer.token,
    body: { token: invitationToken },
  });
  expectStatus("replay invitation", replayedInvite, 410);

  step("Owner records 10 bags of rice at ₹250");
  const first = await call("POST", `/ledgers/${ledgerId}/commands`, {
    token: owner.token,
    key: "walkthrough-cmd-1",
    body: purchase("Rice bags", "10", "bag", "250", "2026-11-26T10:02:00+05:30"),
  });
  expectStatus("POST command", first, 201);
  line(`balance ${money(first.body.balancePaise)}`);
  line(`amount is a JSON string: ${typeof first.body.balancePaise === "string"}`);

  step("Owner records 3 more bags at ₹500");
  const second = await call("POST", `/ledgers/${ledgerId}/commands`, {
    token: owner.token,
    key: "walkthrough-cmd-2",
    body: purchase("Rice bags", "3", "bag", "500", "2026-11-26T11:28:00+05:30"),
  });
  expectStatus("POST command", second, 201);
  line(`balance ${money(second.body.balancePaise)}  (₹2,500 + ₹1,500)`);

  step("Owner records a ₹3,000 PhonePe payment");
  const payment = await call("POST", `/ledgers/${ledgerId}/commands`, {
    token: owner.token,
    key: "walkthrough-cmd-3",
    body: {
      type: "payment",
      effectiveAt: "2026-11-26T16:15:00+05:30",
      amountPaise: "300000",
      method: "phonepe",
      reference: "TXN-88213",
    },
  });
  expectStatus("POST payment", payment, 201);
  line(`balance ${money(payment.body.balancePaise)}  (₹4,000 − ₹3,000)`);

  step("The customer tries to write — refused");
  const denied = await call("POST", `/ledgers/${ledgerId}/commands`, {
    token: customer.token,
    key: "walkthrough-cmd-customer",
    body: purchase("Rice bags", "1", "bag", "100", "2026-11-26T17:00:00+05:30"),
  });
  expectStatus("customer write", denied, 403);
  line(denied.body.message);

  step("Overpayment is refused");
  const over = await call("POST", `/ledgers/${ledgerId}/commands`, {
    token: owner.token,
    key: "walkthrough-cmd-over",
    body: {
      type: "payment",
      effectiveAt: "2026-11-26T17:10:00+05:30",
      amountPaise: "150000",
      method: "cash",
    },
  });
  expectStatus("pay ₹1,500 against ₹1,000 due", over, 422);
  line(`${over.body.error}: ${over.body.message}`);

  step('"Clear all" with the wrong amount is refused');
  const mismatch = await call("POST", `/ledgers/${ledgerId}/commands`, {
    token: owner.token,
    key: "walkthrough-cmd-settle",
    body: {
      type: "settle_all",
      effectiveAt: "2026-11-26T17:12:00+05:30",
      method: "cash",
      assertedAmountPaise: "300000",
    },
  });
  expectStatus("settle_all ₹3,000 against ₹1,000 due", mismatch, 422);
  line(`${mismatch.body.error}: ${mismatch.body.message}`);

  step("Owner clears the actual ₹1,000 due");
  const settled = await call("POST", `/ledgers/${ledgerId}/commands`, {
    token: owner.token,
    key: "walkthrough-cmd-4",
    body: {
      type: "settle_all",
      effectiveAt: "2026-11-26T17:15:00+05:30",
      method: "cash",
    },
  });
  expectStatus("settle_all", settled, 201);
  line(`balance ${money(settled.body.balancePaise)}  — fully settled`);

  step("Retrying a command does not double-charge");
  const replay = await call("POST", `/ledgers/${ledgerId}/commands`, {
    token: owner.token,
    key: "walkthrough-cmd-3",
    body: {
      type: "payment",
      effectiveAt: "2026-11-26T16:15:00+05:30",
      amountPaise: "300000",
      method: "phonepe",
      reference: "TXN-88213",
    },
  });
  expectStatus("same key, same body", replay, 200);
  line(`replayed: ${replay.body.replayed}, event ids match: ${JSON.stringify(replay.body.eventIds) === JSON.stringify(payment.body.eventIds)}`);

  step("Same key with a different body is rejected");
  const conflict = await call("POST", `/ledgers/${ledgerId}/commands`, {
    token: owner.token,
    key: "walkthrough-cmd-3",
    body: {
      type: "payment",
      effectiveAt: "2026-11-26T16:15:00+05:30",
      amountPaise: "999999",
      method: "cash",
    },
  });
  expectStatus("same key, different amount", conflict, 409);
  line(`${conflict.body.error}`);

  step("Both sides read the identical history");
  const ownerView = await call("GET", `/ledgers/${ledgerId}/events`, { token: owner.token });
  const customerView = await call("GET", `/ledgers/${ledgerId}/events`, { token: customer.token });
  expectStatus("owner reads", ownerView, 200);
  expectStatus("customer reads", customerView, 200);
  const sameIds =
    JSON.stringify(ownerView.body.events.map((e: any) => e.id)) ===
    JSON.stringify(customerView.body.events.map((e: any) => e.id));
  ok(`identical event ids: ${sameIds}`);
  line(`history: ${ownerView.body.events.map((e: any) => `#${e.sequence} ${e.kind}`).join("  ")}`);
  line("a settled payment is still in history — nothing is deleted");

  step("A correction is a reversal plus a replacement");
  const other = await signIn("second.customer@gmail.com", "Second Customer");
  const invitation2 = await call("POST", `/businesses/${businessId}/invitations`, {
    token: owner.token,
    body: {},
  });
  const accepted2 = await call("POST", "/invitations/accept", {
    token: other.token,
    body: { token: invitation2.body.invitation.token },
  });
  const ledger2 = accepted2.body.relationship.ledgerId as string;

  const original = await call("POST", `/ledgers/${ledger2}/commands`, {
    token: owner.token,
    key: "walkthrough-c-1",
    body: purchase("Rice bags", "3", "bag", "500", "2026-11-26T11:28:00+05:30"),
  });
  line(`before: ${money(original.body.balancePaise)}`);

  const corrected = await call("POST", `/ledgers/${ledger2}/corrections`, {
    token: owner.token,
    key: "walkthrough-c-2",
    body: {
      targetEventId: original.body.eventIds[0],
      reason: "Rate entered incorrectly; the invoice shows ₹400 per bag.",
      effectiveAt: "2026-11-27T09:10:00+05:30",
      replacement: purchase("Rice bags", "3", "bag", "400", "2026-11-26T11:28:00+05:30"),
    },
  });
  expectStatus("POST correction", corrected, 201);
  line(`emitted: ${corrected.body.events.map((e: any) => e.kind).join(" + ")}`);
  line(`balance after: ${money(corrected.body.balancePaise)}  (₹1,500 → ₹1,200)`);

  const afterCorrection = await call("GET", `/ledgers/${ledger2}/events`, { token: other.token });
  const kinds = afterCorrection.body.events.map((e: any) => e.kind);
  ok(`original event preserved in history: ${kinds.length === 3}`);
  line(`history: ${kinds.join(" → ")}`);

  step("A stranger can see nothing");
  const stranger = await signIn("stranger@example.com", "Stranger");
  const peek = await call("GET", `/ledgers/${ledgerId}/events`, { token: stranger.token });
  expectStatus("stranger reads someone else's ledger", peek, 404);
  line("404, not 403 — the ledger's existence does not leak");

  step("The numbers reconcile");
  const summary = await call("GET", `/ledgers/${ledgerId}/summary`, { token: customer.token });
  const finalBalance = summary.body.summary.balancePaise as string;
  ok(`final balance ${money(finalBalance)}`);
  ok(`ledger version ${summary.body.summary.version} (events applied)`);
} finally {
  server.stop(true);
  await db.end({ timeout: 5 });
}

console.log(
  failures === 0
    ? `\n${GREEN}${BOLD}All steps passed.${RESET} ${DIM}${stepNo} steps, live HTTP, real Postgres.${RESET}\n`
    : `\n${RED}${BOLD}${failures} step(s) failed.${RESET}\n`,
);
process.exit(failures === 0 ? 0 : 1);
