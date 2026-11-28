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

interface ApiResponse {
  status: number;
  body: any;
}

async function api(
  method: string,
  path: string,
  options: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<ApiResponse> {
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

async function signup(email: string): Promise<{ token: string; userId: string }> {
  const response = await api("POST", "/auth/dev/login", {
    body: { email, name: email.split("@")[0] },
  });
  expect(response.status).toBe(200);
  return { token: response.body.accessToken, userId: response.body.user.id };
}

async function setupPair() {
  const owner = await signup("owner@example.com");
  const customer = await signup("customer@example.com");

  const business = await api("POST", "/businesses", {
    token: owner.token,
    body: { displayName: "Sri Lakshmi Rice Mill" },
  });
  expect(business.status).toBe(201);
  const businessId = business.body.business.id as string;

  const invitation = await api("POST", `/businesses/${businessId}/invitations`, {
    token: owner.token,
    body: { intendedEmail: "customer@example.com" },
  });
  expect(invitation.status).toBe(201);
  const invitationToken = invitation.body.invitation.token as string;

  const accepted = await api("POST", "/invitations/accept", {
    token: customer.token,
    body: { token: invitationToken },
  });
  expect(accepted.status).toBe(201);

  return {
    owner,
    customer,
    businessId,
    ledgerId: accepted.body.relationship.ledgerId as string,
    invitationToken,
  };
}

const PURCHASE = {
  type: "purchase",
  effectiveAt: "2026-11-26T10:00:00+05:30",
  lines: [
    { description: "Rice bags", quantity: "10", unit: "bag", unitPricePaise: "25000" },
  ],
};

function key(label: string): Record<string, string> {
  return { "idempotency-key": `${label}-${crypto.randomUUID()}` };
}

beforeAll(async () => {
  await migrate(db, new URL("../migrations", import.meta.url).pathname);
});

beforeEach(async () => {
  await db`
    TRUNCATE users, sessions, oauth_states, login_codes, businesses, memberships, relationships,
             invitations, ledgers, ledger_events, purchase_lines, commands, outbox
    RESTART IDENTITY CASCADE
  `;
});

afterAll(async () => {
  await db.end({ timeout: 5 });
});

describe("authentication", () => {
  test("rejects requests without a token", async () => {
    const response = await api("GET", "/me");
    expect(response.status).toBe(401);
  });

  test("dev login returns a usable session and refresh token", async () => {
    const login = await api("POST", "/auth/dev/login", { body: { email: "a@example.com" } });
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe("a@example.com");

    const me = await api("GET", "/me", { token: login.body.accessToken });
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("a@example.com");

    const refreshed = await api("POST", "/auth/refresh", {
      body: { refreshToken: login.body.refreshToken },
    });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.accessToken).toBeTruthy();

    // The old refresh token is rotated and no longer valid.
    const reused = await api("POST", "/auth/refresh", {
      body: { refreshToken: login.body.refreshToken },
    });
    expect(reused.status).toBe(401);
  });

  test("logout revokes the refresh token", async () => {
    const login = await api("POST", "/auth/dev/login", { body: { email: "b@example.com" } });
    await api("POST", "/auth/logout", { body: { refreshToken: login.body.refreshToken } });
    const after = await api("POST", "/auth/refresh", {
      body: { refreshToken: login.body.refreshToken },
    });
    expect(after.status).toBe(401);
  });
});

describe("connections", () => {
  test("an invitation is single-use", async () => {
    const { customer, invitationToken } = await setupPair();
    const again = await api("POST", "/invitations/accept", {
      token: customer.token,
      body: { token: invitationToken },
    });
    expect(again.status).toBe(410);
  });

  test("a duplicate connection is rejected", async () => {
    const { owner, customer, businessId } = await setupPair();
    const invitation = await api("POST", `/businesses/${businessId}/invitations`, {
      token: owner.token,
      body: {},
    });
    const duplicate = await api("POST", "/invitations/accept", {
      token: customer.token,
      body: { token: invitation.body.invitation.token },
    });
    expect(duplicate.status).toBe(409);
  });
});

describe("T06 — authorization", () => {
  test("owner posts a purchase and both parties read the same event", async () => {
    const { owner, customer, ledgerId } = await setupPair();

    const posted = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: key("p1"),
      body: PURCHASE,
    });
    expect(posted.status).toBe(201);
    expect(posted.body.balancePaise).toBe("250000");
    expect(typeof posted.body.balancePaise).toBe("string");

    const ownerView = await api("GET", `/ledgers/${ledgerId}/events`, { token: owner.token });
    const customerView = await api("GET", `/ledgers/${ledgerId}/events`, { token: customer.token });
    expect(ownerView.status).toBe(200);
    expect(customerView.status).toBe(200);
    expect(ownerView.body.events.map((event: any) => event.id)).toEqual(
      customerView.body.events.map((event: any) => event.id),
    );

    const summary = await api("GET", `/ledgers/${ledgerId}/summary`, { token: customer.token });
    expect(summary.body.summary.balancePaise).toBe("250000");
  });

  test("the customer cannot post financial entries", async () => {
    const { customer, ledgerId } = await setupPair();
    const denied = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: customer.token,
      headers: key("c1"),
      body: PURCHASE,
    });
    expect(denied.status).toBe(403);
  });

  test("an unrelated user cannot read or write the ledger", async () => {
    const { ledgerId } = await setupPair();
    const stranger = await signup("stranger@example.com");

    const read = await api("GET", `/ledgers/${ledgerId}/events`, { token: stranger.token });
    expect(read.status).toBe(404);

    const write = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: stranger.token,
      headers: key("s1"),
      body: PURCHASE,
    });
    expect(write.status).toBe(404);
  });

  test("revocation blocks new writes but keeps history readable", async () => {
    const { owner, customer, ledgerId } = await setupPair();
    await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: key("p1"),
      body: PURCHASE,
    });

    const relationship = await api("GET", `/relationships`, { token: owner.token });
    const relationshipId = relationship.body.relationships[0].id as string;
    const disconnected = await api("POST", `/relationships/${relationshipId}/disconnect`, {
      token: owner.token,
    });
    expect(disconnected.status).toBe(200);

    const write = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: key("p2"),
      body: PURCHASE,
    });
    expect(write.status).toBe(403);

    const read = await api("GET", `/ledgers/${ledgerId}/events`, { token: customer.token });
    expect(read.status).toBe(200);
    expect(read.body.events).toHaveLength(1);
  });
});

describe("T07 — idempotency and concurrency", () => {
  test("same key and same body replay; changed body conflicts", async () => {
    const { owner, ledgerId } = await setupPair();
    const headers = { "idempotency-key": "fixed-key-12345678" };

    const first = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers,
      body: PURCHASE,
    });
    expect(first.status).toBe(201);

    const second = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers,
      body: PURCHASE,
    });
    expect(second.status).toBe(200);
    expect(second.body.replayed).toBe(true);
    expect(second.body.eventIds).toEqual(first.body.eventIds);

    const conflict = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers,
      body: {
        ...PURCHASE,
        lines: [{ description: "Rice bags", quantity: "5", unit: "bag", unitPricePaise: "25000" }],
      },
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error).toBe("DUPLICATE_KEY_MISMATCH");

    const summary = await api("GET", `/ledgers/${ledgerId}/summary`, { token: owner.token });
    expect(summary.body.summary.balancePaise).toBe("250000");
    expect(summary.body.summary.version).toBe(1);
  });

  test("two concurrent payments cannot overdraw the balance", async () => {
    const { owner, ledgerId } = await setupPair();
    await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: key("p1"),
      body: {
        type: "purchase",
        effectiveAt: "2026-11-26T10:00:00+05:30",
        lines: [{ description: "Rice", quantity: "1", unit: "bag", unitPricePaise: "10000" }],
      },
    });

    const payment = {
      type: "payment",
      effectiveAt: "2026-11-26T11:00:00+05:30",
      amountPaise: "8000",
      method: "cash",
    };

    const [a, b] = await Promise.all([
      api("POST", `/ledgers/${ledgerId}/commands`, {
        token: owner.token,
        headers: key("pay-a"),
        body: payment,
      }),
      api("POST", `/ledgers/${ledgerId}/commands`, {
        token: owner.token,
        headers: key("pay-b"),
        body: payment,
      }),
    ]);

    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 422]);

    const summary = await api("GET", `/ledgers/${ledgerId}/summary`, { token: owner.token });
    expect(summary.body.summary.balancePaise).toBe("2000");
  });

  test("overpayment and settlement mismatch are refused", async () => {
    const { owner, ledgerId } = await setupPair();
    await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: key("p1"),
      body: {
        type: "purchase",
        effectiveAt: "2026-11-26T10:00:00+05:30",
        lines: [{ description: "Rice", quantity: "1", unit: "bag", unitPricePaise: "10000" }],
      },
    });

    const over = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: key("pay-over"),
      body: {
        type: "payment",
        effectiveAt: "2026-11-26T11:00:00+05:30",
        amountPaise: "20000",
        method: "cash",
      },
    });
    expect(over.status).toBe(422);
    expect(over.body.error).toBe("OVERPAYMENT");

    const mismatch = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: key("settle"),
      body: {
        type: "settle_all",
        effectiveAt: "2026-11-26T11:00:00+05:30",
        method: "cash",
        assertedAmountPaise: "5000",
      },
    });
    expect(mismatch.status).toBe(422);
    expect(mismatch.body.error).toBe("SETTLEMENT_MISMATCH");
  });

  test("missing idempotency key is refused", async () => {
    const { owner, ledgerId } = await setupPair();
    const response = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      body: PURCHASE,
    });
    expect(response.status).toBe(422);
    expect(response.body.error).toBe("MISSING_IDEMPOTENCY_KEY");
  });
});

describe("corrections over HTTP", () => {
  test("reversal plus replacement, with history preserved", async () => {
    const { owner, customer, ledgerId } = await setupPair();
    const posted = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: key("p1"),
      body: PURCHASE,
    });
    const eventId = posted.body.eventIds[0] as string;

    const corrected = await api("POST", `/ledgers/${ledgerId}/corrections`, {
      token: owner.token,
      headers: key("c1"),
      body: {
        targetEventId: eventId,
        reason: "Invoice shows ₹200 per bag.",
        effectiveAt: "2026-11-27T09:00:00+05:30",
        replacement: {
          type: "purchase",
          effectiveAt: "2026-11-26T10:00:00+05:30",
          lines: [{ description: "Rice bags", quantity: "10", unit: "bag", unitPricePaise: "20000" }],
        },
      },
    });
    expect(corrected.status).toBe(201);
    expect(corrected.body.events).toHaveLength(2);
    expect(corrected.body.events[0].kind).toBe("reversal");
    expect(corrected.body.events[0].reversesEventId).toBe(eventId);
    expect(corrected.body.balancePaise).toBe("200000");

    const history = await api("GET", `/ledgers/${ledgerId}/events`, { token: customer.token });
    expect(history.body.events).toHaveLength(3);
    expect(history.body.events.map((event: any) => event.kind)).toEqual([
      "purchase",
      "reversal",
      "purchase",
    ]);
  });

  test("the customer cannot post a correction", async () => {
    const { owner, customer, ledgerId } = await setupPair();
    const posted = await api("POST", `/ledgers/${ledgerId}/commands`, {
      token: owner.token,
      headers: key("p1"),
      body: PURCHASE,
    });
    const denied = await api("POST", `/ledgers/${ledgerId}/corrections`, {
      token: customer.token,
      headers: key("c1"),
      body: {
        targetEventId: posted.body.eventIds[0],
        reason: "Trying to edit",
        effectiveAt: "2026-11-27T09:00:00+05:30",
        replacement: {
          type: "purchase",
          effectiveAt: "2026-11-26T10:00:00+05:30",
          lines: [{ description: "x", quantity: "1", unit: "bag", unitPricePaise: "100" }],
        },
      },
    });
    expect(denied.status).toBe(403);
  });
});

describe("pagination", () => {
  test("sequence-cursor paging returns stable pages", async () => {
    const { owner, ledgerId } = await setupPair();
    for (let i = 0; i < 3; i += 1) {
      await api("POST", `/ledgers/${ledgerId}/commands`, {
        token: owner.token,
        headers: key(`p${i}`),
        body: {
          type: "purchase",
          effectiveAt: "2026-11-26T10:00:00+05:30",
          lines: [{ description: `Item ${i}`, quantity: "1", unit: "kg", unitPricePaise: "1000" }],
        },
      });
    }

    const page1 = await api("GET", `/ledgers/${ledgerId}/events?limit=2`, { token: owner.token });
    expect(page1.body.events).toHaveLength(2);
    expect(page1.body.hasMore).toBe(true);

    const page2 = await api(
      "GET",
      `/ledgers/${ledgerId}/events?limit=2&after_sequence=${page1.body.nextSequence}`,
      { token: owner.token },
    );
    expect(page2.body.events).toHaveLength(1);
    expect(page2.body.events[0].sequence).toBe(3);
  });
});
