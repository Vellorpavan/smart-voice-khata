import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { loadConfig } from "../src/config";
import { OutboxHub } from "../src/data/outbox";
import { createDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { createApp } from "../src/http/app";

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/khata_test";
const config = loadConfig({
  NODE_ENV: "test",
  DATABASE_URL,
  AUTH_PROVIDER: "dev",
  JWT_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
  APP_ORIGIN: "http://localhost:8787",
});

const db = createDb(DATABASE_URL, { max: 5 });
const outboxHub = new OutboxHub();
const app = createApp({ db, config, outboxHub });

async function api(
  method: string,
  path: string,
  options: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; body: any }> {
  const response = await app.request(path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...options.headers,
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function signup(email: string) {
  const res = await api("POST", "/auth/dev/login", {
    body: { email, name: email.split("@")[0] },
  });
  return { token: res.body.accessToken as string, userId: res.body.user.id as string };
}

async function setupConnectedLedger() {
  const owner = await signup("owner-p2@example.com");
  const customer = await signup("cust-p2@example.com");
  const biz = await api("POST", "/businesses", {
    token: owner.token,
    body: { displayName: "Phase 2 Mill" },
  });
  const inv = await api("POST", `/businesses/${biz.body.business.id}/invitations`, {
    token: owner.token,
    body: {},
  });
  const acc = await api("POST", "/invitations/accept", {
    token: customer.token,
    body: { token: inv.body.invitation.token },
  });
  return {
    owner,
    customer,
    ledgerId: acc.body.relationship.ledgerId as string,
  };
}

beforeAll(async () => {
  await migrate(db);
});

beforeEach(async () => {
  await db.unsafe(
    `TRUNCATE drafts, outbox, commands, purchase_lines, ledger_events, ledgers,
              invitations, relationships, memberships, businesses,
              sessions, oauth_states, login_codes, users CASCADE`,
  );
});

afterAll(async () => {
  await db.end();
});

describe("Phase 2 — Realtime SSE & Outbox delivery", () => {
  test("T06: stranger and malformed UUID are rejected with 404 on /stream", async () => {
    const { ledgerId } = await setupConnectedLedger();
    const stranger = await signup("stranger-p2@example.com");

    const resStranger = await app.request(`/ledgers/${ledgerId}/stream`, {
      headers: { authorization: `Bearer ${stranger.token}` },
    });
    expect(resStranger.status).toBe(404);

    const resBadUuid = await app.request("/ledgers/not-a-uuid/stream", {
      headers: { authorization: `Bearer ${stranger.token}` },
    });
    expect(resBadUuid.status).toBe(404);
  });

  test("T07: subscriber receives snapshot and live invalidation when owner commits", async () => {
    const { owner, customer, ledgerId } = await setupConnectedLedger();
    const abort = new AbortController();

    const response = await app.request(`/ledgers/${ledgerId}/stream`, {
      headers: { authorization: `Bearer ${customer.token}` },
      signal: abort.signal,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();

    // Read initial snapshot
    const firstChunk = await reader.read();
    const firstText = decoder.decode(firstChunk.value);
    expect(firstText).toContain("event: snapshot");
    expect(firstText).toContain('"version":0');

    // Owner commits a purchase -> triggers outboxHub.publishPending
    const cmdRes = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: { "idempotency-key": "sse-purchase-1" },
      body: {
        type: "purchase",
        effectiveAt: "2026-11-29T12:00:00+05:30",
        lines: [{ description: "Rice", quantity: "2", unit: "bag", unitPricePaise: "50000" }],
      },
    });
    expect(cmdRes.status).toBe(201);

    // Read live invalidation event
    const secondChunk = await reader.read();
    const secondText = decoder.decode(secondChunk.value);
    expect(secondText).toContain("event: invalidate");
    expect(secondText).toContain('"sequence":1');

    // Outbox row is marked delivered in Postgres
    const undelivered = await db`
      SELECT id FROM outbox WHERE ledger_id = ${ledgerId} AND delivered_at IS NULL
    `;
    expect(undelivered.length).toBe(0);

    abort.abort();
    await reader.cancel();
  });

  test("T07: reconnect with after_sequence catches up immediately and outbox retries undelivered rows", async () => {
    const { owner, customer, ledgerId } = await setupConnectedLedger();

    await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: { "idempotency-key": "sse-catchup-1" },
      body: {
        type: "purchase",
        effectiveAt: "2026-11-29T12:00:00+05:30",
        lines: [{ description: "Rice", quantity: "1", unit: "bag", unitPricePaise: "10000" }],
      },
    });

    const abort = new AbortController();
    const response = await app.request(`/ledgers/${ledgerId}/stream?after_sequence=0`, {
      headers: { authorization: `Bearer ${customer.token}` },
      signal: abort.signal,
    });
    expect(response.status).toBe(200);

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let combined = "";
    // Read until both snapshot and invalidate arrive
    for (let i = 0; i < 3; i += 1) {
      const chunk = await reader.read();
      if (chunk.done) break;
      combined += decoder.decode(chunk.value);
      if (combined.includes("event: invalidate")) break;
    }
    expect(combined).toContain("event: snapshot");
    expect(combined).toContain('"version":1');
    expect(combined).toContain("event: invalidate");

    abort.abort();
    await reader.cancel();

    // Simulate an undelivered outbox row left behind after a crash
    await db`
      UPDATE outbox SET delivered_at = NULL WHERE ledger_id = ${ledgerId}
    `;
    const retried = await outboxHub.publishPending(db);
    expect(retried.length).toBe(1);
    expect(retried[0]!.sequence).toBe(1);

    const remaining = await db`
      SELECT id FROM outbox WHERE ledger_id = ${ledgerId} AND delivered_at IS NULL
    `;
    expect(remaining.length).toBe(0);
  });
});
