import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { loadConfig } from "../src/config";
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
const app = createApp({ db, config });

async function api(
  method: string,
  path: string,
  options: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; headers: Headers; body: any }> {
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
  return {
    status: response.status,
    headers: response.headers,
    body: text ? JSON.parse(text) : null,
  };
}

async function signup(email: string): Promise<{ token: string; refreshToken: string; userId: string }> {
  const res = await api("POST", "/auth/dev/login", {
    body: { email, name: email.split("@")[0] },
  });
  expect(res.status).toBe(200);
  return {
    token: res.body.accessToken,
    refreshToken: res.body.refreshToken,
    userId: res.body.user.id,
  };
}

async function setupConnectedLedger() {
  const owner = await signup("owner-p1@example.com");
  const customer = await signup("cust-p1@example.com");

  const bizRes = await api("POST", "/businesses", {
    token: owner.token,
    body: { displayName: "Sri Lakshmi Rice Mill" },
  });
  const businessId = bizRes.body.business.id as string;

  const invRes = await api("POST", `/businesses/${businessId}/invitations`, {
    token: owner.token,
    body: {},
  });
  const accRes = await api("POST", "/invitations/accept", {
    token: customer.token,
    body: { token: invRes.body.invitation.token },
  });

  return {
    owner,
    customer,
    businessId,
    ledgerId: accRes.body.relationship.ledgerId as string,
    relationshipId: accRes.body.relationship.id as string,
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

describe("Phase 1 — Server-scoped drafts", () => {
  test("create, edit (revision bump), confirm atomically, and hide from customer", async () => {
    const { owner, customer, ledgerId } = await setupConnectedLedger();

    // 1. Create draft: 10 bags x ₹200 = ₹2,000
    const created = await api("POST", `/ledgers/${ledgerId}/drafts`, {
      token: owner.token,
      body: {
        transcript: "Ravi purchased 10 bags at 200",
        payload: {
          kind: "purchase",
          effectiveAt: "2026-11-29T10:00:00+05:30",
          lines: [
            { description: "Rice bags", quantity: "10", unit: "bag", unitPricePaise: "20000" },
          ],
        },
      },
    });
    expect(created.status).toBe(201);
    expect(created.body.draft.revision).toBe(1);
    expect(created.body.draft.calculatedTotalPaise).toBe("200000");
    const draftId = created.body.draft.id as string;

    // Customer cannot list or view owner's drafts
    const custList = await api("GET", `/ledgers/${ledgerId}/drafts`, { token: customer.token });
    expect(custList.status).toBe(403);
    const custGet = await api("GET", `/drafts/${draftId}`, { token: customer.token });
    expect(custGet.status).toBe(404);

    // 2. Edit draft rate to ₹250 -> revision 2, total ₹2,500
    const edited = await api("PATCH", `/drafts/${draftId}`, {
      token: owner.token,
      body: {
        payload: {
          kind: "purchase",
          effectiveAt: "2026-11-29T10:00:00+05:30",
          lines: [
            { description: "Rice bags", quantity: "10", unit: "bag", unitPricePaise: "25000" },
          ],
        },
      },
    });
    expect(edited.status).toBe(200);
    expect(edited.body.draft.revision).toBe(2);
    expect(edited.body.draft.calculatedTotalPaise).toBe("250000");

    // 3. Stale revision (1) is refused
    const staleConfirm = await api("POST", `/drafts/${draftId}/confirm`, {
      token: owner.token,
      headers: { "idempotency-key": "draft-confirm-stale-1" },
      body: { revision: 1, expectedVersion: 0 },
    });
    expect(staleConfirm.status).toBe(409);
    expect(staleConfirm.body.error).toBe("STALE_DRAFT_REVISION");

    // 4. Confirm with revision 2 -> commits ₹2,500
    const confirmed = await api("POST", `/drafts/${draftId}/confirm`, {
      token: owner.token,
      headers: { "idempotency-key": "draft-confirm-ok-1" },
      body: { revision: 2, expectedVersion: 0 },
    });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.balancePaise).toBe("250000");

    // Idempotent retry of the same confirm returns 200 replayed
    const replayed = await api("POST", `/drafts/${draftId}/confirm`, {
      token: owner.token,
      headers: { "idempotency-key": "draft-confirm-ok-1" },
      body: { revision: 2, expectedVersion: 0 },
    });
    expect(replayed.status).toBe(200);
    expect(replayed.body.replayed).toBe(true);
    expect(replayed.body.eventIds).toEqual(confirmed.body.eventIds);

    // Draft is no longer open
    const openList = await api("GET", `/ledgers/${ledgerId}/drafts`, { token: owner.token });
    expect(openList.status).toBe(200);
    expect(openList.body.drafts.length).toBe(0);
  });

  test("blocks confirm when uncertainties remain or ledger version changed", async () => {
    const { owner, ledgerId } = await setupConnectedLedger();

    const created = await api("POST", `/ledgers/${ledgerId}/drafts`, {
      token: owner.token,
      body: {
        payload: {
          kind: "purchase",
          effectiveAt: "2026-11-29T10:00:00+05:30",
          lines: [
            { description: "Rice bags", quantity: "10", unit: "bag", unitPricePaise: "20000" },
          ],
        },
        uncertainties: [{ field: "unitPricePaise", reason: "Unclear 200 vs 250" }],
      },
    });
    const draftId = created.body.draft.id as string;

    const blocked = await api("POST", `/drafts/${draftId}/confirm`, {
      token: owner.token,
      headers: { "idempotency-key": "draft-unclear-1" },
      body: { revision: 1, expectedVersion: 0 },
    });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error).toBe("DRAFT_NEEDS_CLARIFICATION");

    // Clear uncertainty
    const cleared = await api("PATCH", `/drafts/${draftId}`, {
      token: owner.token,
      body: { uncertainties: [] },
    });
    expect(cleared.body.draft.revision).toBe(2);

    // Advance ledger independently
    await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: { "idempotency-key": "independent-cmd-1" },
      body: {
        type: "purchase",
        effectiveAt: "2026-11-29T10:05:00+05:30",
        lines: [{ description: "Wheat", quantity: "1", unit: "bag", unitPricePaise: "50000" }],
      },
    });

    // Confirming with old expectedVersion 0 fails with 409 STALE_REVISION
    const staleVer = await api("POST", `/drafts/${draftId}/confirm`, {
      token: owner.token,
      headers: { "idempotency-key": "draft-stale-ver-1" },
      body: { revision: 2, expectedVersion: 0 },
    });
    expect(staleVer.status).toBe(409);
    expect(staleVer.body.error).toBe("STALE_REVISION");

    // Cancel discards draft
    const cancelled = await api("DELETE", `/drafts/${draftId}`, { token: owner.token });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.cancelled).toBe(true);
  });
});

describe("Phase 1 — Analytics, Customer Summary, Rate Limiting & User Deletion", () => {
  test("business analytics and customer summary match ledger events net of reversals", async () => {
    const { owner, customer, businessId, ledgerId } = await setupConnectedLedger();

    // Purchase ₹2,500
    const p1 = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: { "idempotency-key": "ana-purchase-1" },
      body: {
        type: "purchase",
        effectiveAt: "2026-11-29T10:00:00+05:30",
        lines: [{ description: "Rice", quantity: "10", unit: "bag", unitPricePaise: "25000" }],
      },
    });
    expect(p1.status).toBe(201);
    const p1EventId = p1.body.events[0].id as string;

    // Correct purchase ₹2,500 -> ₹2,000
    const corr = await api("POST", `/ledgers/${ledgerId}/corrections`, {
      token: owner.token,
      headers: { "idempotency-key": "ana-correction-1" },
      body: {
        targetEventId: p1EventId,
        reason: "Price agreed ₹200",
        effectiveAt: "2026-11-29T10:05:00+05:30",
        replacement: {
          type: "purchase",
          effectiveAt: "2026-11-29T10:00:00+05:30",
          lines: [{ description: "Rice", quantity: "10", unit: "bag", unitPricePaise: "20000" }],
        },
      },
    });
    expect(corr.status).toBe(201);

    // Payment ₹1,200
    const pay = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: { "idempotency-key": "ana-payment-1" },
      body: {
        type: "payment",
        effectiveAt: "2026-11-29T11:00:00+05:30",
        amountPaise: "120000",
        method: "phonepe",
      },
    });
    expect(pay.status).toBe(201);

    // Owner analytics: sales = ₹2,000, received = ₹1,200, outstanding = ₹800
    const ana = await api("GET", `/businesses/${businessId}/analytics?period=all_time`, {
      token: owner.token,
    });
    expect(ana.status).toBe(200);
    expect(ana.body.analytics.salesPaise).toBe("200000");
    expect(ana.body.analytics.receivedPaise).toBe("120000");
    expect(ana.body.analytics.totalOutstandingPaise).toBe("80000");
    expect(ana.body.analytics.connectedCustomersCount).toBe(1);
    expect(ana.body.analytics.dailySeries.length).toBe(1);

    // Customer cannot view owner analytics
    const custAna = await api("GET", `/businesses/${businessId}/analytics`, {
      token: customer.token,
    });
    expect(custAna.status).toBe(404);

    // Customer summary shows ₹800 due
    const custSum = await api("GET", "/me/customer-summary", { token: customer.token });
    expect(custSum.status).toBe(200);
    expect(custSum.body.summary.totalDuePaise).toBe("80000");
    expect(custSum.body.summary.businesses.length).toBe(1);
    expect(custSum.body.summary.businesses[0].businessName).toBe("Sri Lakshmi Rice Mill");
  });

  test("DELETE /me anonymizes PII, revokes refresh sessions, and keeps ledger history intact", async () => {
    const { owner, customer, ledgerId } = await setupConnectedLedger();

    await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: { "idempotency-key": "del-purchase-1" },
      body: {
        type: "purchase",
        effectiveAt: "2026-11-29T10:00:00+05:30",
        lines: [{ description: "Rice", quantity: "1", unit: "bag", unitPricePaise: "10000" }],
      },
    });

    const del = await api("DELETE", "/me", { token: customer.token });
    expect(del.status).toBe(200);
    expect(del.body.deleted).toBe(true);

    // Existing JWT is immediately rejected on /me
    const meAfterDelete = await api("GET", "/me", { token: customer.token });
    expect(meAfterDelete.status).toBe(401);

    // Malformed UUIDs return 404 rather than 500
    const badDraft = await api("GET", "/drafts/not-a-uuid", { token: owner.token });
    expect(badDraft.status).toBe(404);
    const badBiz = await api("GET", "/businesses/not-a-uuid/analytics", { token: owner.token });
    expect(badBiz.status).toBe(404);

    // Refresh token is revoked
    const refresh = await api("POST", "/auth/refresh", {
      body: { refreshToken: customer.refreshToken },
    });
    expect(refresh.status).toBe(401);

    // Owner still sees canonical ledger event
    const events = await api("GET", `/ledgers/${ledgerId}/events`, { token: owner.token });
    expect(events.status).toBe(200);
    expect(events.body.events.length).toBe(1);
  });

  test("rate limiter enforces 429 with Retry-After when enabled", async () => {
    for (let i = 0; i < 30; i += 1) {
      const ok = await api("POST", "/auth/refresh", {
        headers: { "x-test-ratelimit": "1", "x-forwarded-for": "198.51.100.7" },
        body: { refreshToken: "not-a-real-token-0123456789" },
      });
      expect(ok.status).toBe(401);
    }
    const limited = await api("POST", "/auth/refresh", {
      headers: { "x-test-ratelimit": "1", "x-forwarded-for": "198.51.100.7" },
      body: { refreshToken: "not-a-real-token-0123456789" },
    });
    expect(limited.status).toBe(429);
    expect(limited.body.error).toBe("RATE_LIMITED");
    expect(limited.headers.get("retry-after")).toBeTruthy();
  });
});
