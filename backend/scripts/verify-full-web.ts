/**
 * Full end-to-end verification of the Smart Voice Khata Web App + API + SSE + Voice + Ledger.
 * Boots an isolated HTTP server on :8897 against khata_test and exercises all user journeys.
 */
import assert from "node:assert/strict";
import { loadConfig } from "../src/config";
import { OutboxHub } from "../src/data/outbox";
import { createDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { createApp } from "../src/http/app";

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/khata_test";
const config = loadConfig({
  NODE_ENV: "test",
  PORT: "8897",
  DATABASE_URL,
  AUTH_PROVIDER: "dev",
  JWT_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
  APP_ORIGIN: "http://localhost:8897",
  VOICE_PROVIDER: "test_rule",
});

const db = createDb(DATABASE_URL, { max: 5 });
await migrate(db);
await db.unsafe(
  `TRUNCATE drafts, outbox, commands, purchase_lines, ledger_events, ledgers,
            invitations, relationships, memberships, businesses,
            sessions, oauth_states, login_codes, users CASCADE`,
);

const outboxHub = new OutboxHub();
const app = createApp({ db, config, outboxHub });
const server = Bun.serve({ port: 8897, fetch: app.fetch });
const BASE = "http://localhost:8897";

async function req(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...opts.headers,
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

try {
  // 1. Web UI assets & security headers
  const htmlRes = await fetch(`${BASE}/`);
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.headers.get("x-frame-options"), "DENY");
  assert.equal(htmlRes.headers.get("x-content-type-options"), "nosniff");
  assert.ok(htmlRes.headers.get("content-security-policy")?.includes("default-src 'self'"));
  const cssRes = await fetch(`${BASE}/styles.css`);
  assert.equal(cssRes.status, 200);
  const jsRes = await fetch(`${BASE}/app.js`);
  assert.equal(jsRes.status, 200);
  console.log("✓ 1. Web UI assets (/, /styles.css, /app.js) & CSP/security headers");

  // 2. Auth mode & signup
  const mode = await req("GET", "/auth/mode");
  assert.equal(mode.status, 200);
  const owner = (await req("POST", "/auth/dev/login", { body: { email: "owner-e2e@example.com", name: "Sri Lakshmi Owner" } })).body;
  const customer = (await req("POST", "/auth/dev/login", { body: { email: "ravi-e2e@example.com", name: "Ravi Kumar" } })).body;
  console.log("✓ 2. Owner & Customer signed in");

  // 3. Business & QR Invitation
  const biz = (await req("POST", "/businesses", { token: owner.accessToken, body: { displayName: "Sri Lakshmi Rice Mill" } })).body.business;
  const inv = await req("POST", `/businesses/${biz.id}/invitations`, { token: owner.accessToken, body: {} });
  assert.equal(inv.status, 201);
  assert.ok(inv.body.invitation.qrSvg.includes("<svg"));
  assert.ok(inv.body.invitation.inviteUrl.includes("?invite="));
  const acc = await req("POST", "/invitations/accept", { token: customer.accessToken, body: { token: inv.body.invitation.token } });
  assert.equal(acc.status, 201);
  const ledgerId = acc.body.relationship.ledgerId as string;
  const relId = acc.body.relationship.id as string;
  console.log("✓ 3. Business created, QR SVG invitation generated & accepted");

  // 4. Verify myRole & canWrite on GET /relationships
  const ownerRels = await req("GET", "/relationships", { token: owner.accessToken });
  assert.equal(ownerRels.body.relationships[0].myRole, "owner");
  assert.equal(ownerRels.body.relationships[0].canWrite, true);
  const custRels = await req("GET", "/relationships", { token: customer.accessToken });
  assert.equal(custRels.body.relationships[0].myRole, null);
  assert.equal(custRels.body.relationships[0].canWrite, false);
  console.log("✓ 4. Owner vs Customer role & write permissions verified");

  // 5. SSE stream + Voice transcribe (video/webm) + interpret + edit + confirm
  const abort = new AbortController();
  const sseRes = await fetch(`${BASE}/ledgers/${ledgerId}/stream`, {
    headers: { authorization: `Bearer ${customer.accessToken}` },
    signal: abort.signal,
  });
  assert.equal(sseRes.status, 200);
  const reader = sseRes.body!.getReader();
  const decoder = new TextDecoder();
  const snapChunk = decoder.decode((await reader.read()).value);
  assert.ok(snapChunk.includes("event: snapshot"));

  const form = new FormData();
  form.append("consent", "true");
  form.append("durationSeconds", "3");
  form.append("audio", new File([new TextEncoder().encode("Ravi purchased 10 bags, each costing 200 rupees")], "rec.webm", { type: "video/webm" }));
  const trRes = await fetch(`${BASE}/voice/transcribe`, {
    method: "POST",
    headers: { authorization: `Bearer ${owner.accessToken}` },
    body: form,
  });
  assert.equal(trRes.status, 200);
  const trJson = (await trRes.json()) as { transcript: string };

  const draft1 = await req("POST", "/drafts/interpret", {
    token: owner.accessToken,
    body: { ledgerId, transcript: trJson.transcript, effectiveAt: "2026-11-29T10:00:00+05:30" },
  });
  assert.equal(draft1.status, 201);
  assert.equal(draft1.body.draft.calculatedTotalPaise, "200000");

  const draft2 = await req("POST", "/drafts/interpret", {
    token: owner.accessToken,
    body: { ledgerId, draftId: draft1.body.draft.id, transcript: "Actually 250 each" },
  });
  assert.equal(draft2.status, 200);
  assert.equal(draft2.body.draft.calculatedTotalPaise, "250000");

  const confirmed = await req("POST", `/drafts/${draft1.body.draft.id}/confirm`, {
    token: owner.accessToken,
    headers: { "idempotency-key": "e2e-voice-confirm-1" },
    body: { revision: 2, expectedVersion: 0 },
  });
  assert.equal(confirmed.status, 201);
  assert.equal(confirmed.body.balancePaise, "250000");

  const invChunk = decoder.decode((await reader.read()).value);
  assert.ok(invChunk.includes("event: invalidate"));
  await reader.cancel().catch(() => {});
  try { abort.abort(); } catch {}
  console.log("✓ 5. Voice (video/webm) -> draft -> correction -> confirm -> live SSE invalidate");

  // 6. Analytics & Customer Summary
  const ana = await req("GET", `/businesses/${biz.id}/analytics?period=all_time`, { token: owner.accessToken });
  assert.equal(ana.body.analytics.salesPaise, "250000");
  const custSum = await req("GET", "/me/customer-summary", { token: customer.accessToken });
  assert.equal(custSum.body.summary.totalDuePaise, "250000");
  console.log("✓ 6. Owner analytics & Customer summary match ₹2,500");

  // 7. Disconnect & Delete account
  const disc = await req("POST", `/relationships/${relId}/disconnect`, { token: owner.accessToken });
  assert.equal(disc.status, 200);
  const blockedWrite = await req("POST", `/ledgers/${ledgerId}/commands`, {
    token: owner.accessToken,
    headers: { "idempotency-key": "e2e-after-disconnect" },
    body: { type: "payment", effectiveAt: "2026-11-29T12:00:00+05:30", amountPaise: "10000", method: "cash" },
  });
  assert.equal(blockedWrite.status, 403);

  const del = await req("DELETE", "/me", { token: customer.accessToken });
  assert.equal(del.status, 200);
  const staleMe = await req("GET", "/me", { token: customer.accessToken });
  assert.equal(staleMe.status, 401);
  console.log("✓ 7. Disconnect blocks writes; DELETE /me anonymizes & invalidates JWT");
  console.log("\nALL FULL-PROJECT E2E CHECKS PASSED (7/7).");
} finally {
  await server.stop();
  await db.end();
}
