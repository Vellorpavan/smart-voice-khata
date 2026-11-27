import { describe, expect, test } from "bun:test";
import {
  createRefreshToken,
  hashToken,
  issueAccessToken,
  pkceChallenge,
  verifyAccessToken,
} from "../src/auth/tokens";
import { loadConfig } from "../src/config";

const SECRET = "test-secret-0123456789abcdef0123456789abcdef";

describe("access tokens", () => {
  test("round-trip a valid token", async () => {
    const token = await issueAccessToken("user-1", SECRET);
    const { userId } = await verifyAccessToken(token, SECRET);
    expect(userId).toBe("user-1");
  });

  test("rejects a token signed with a different secret", async () => {
    const token = await issueAccessToken("user-1", SECRET);
    await expect(verifyAccessToken(token, `${SECRET}-other`)).rejects.toThrow();
  });

  test("rejects a tampered token", async () => {
    const token = await issueAccessToken("user-1", SECRET);
    const tampered = `${token.slice(0, -2)}xx`;
    await expect(verifyAccessToken(tampered, SECRET)).rejects.toThrow();
  });

  test("rejects a non-JWT string", async () => {
    await expect(verifyAccessToken("not-a-token", SECRET)).rejects.toThrow();
  });
});

describe("refresh tokens", () => {
  test("are random, hashed and stable", () => {
    const a = createRefreshToken();
    const b = createRefreshToken();
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toBe(hashToken(a.token));
    expect(a.hash).toHaveLength(64);
    expect(a.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });
});

describe("PKCE", () => {
  test("produces an S256 base64url challenge", () => {
    const challenge = pkceChallenge("verifier-123");
    expect(challenge).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(challenge).toHaveLength(43);
    expect(pkceChallenge("verifier-123")).toBe(challenge);
  });
});

describe("config guardrails", () => {
  test("refuses the dev auth stub in production", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        AUTH_PROVIDER: "dev",
        JWT_SECRET: SECRET,
        DATABASE_URL: "postgres://localhost/x",
      }),
    ).toThrow(/dev/);
  });

  test("refuses the default JWT secret in production", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        AUTH_PROVIDER: "google",
        GOOGLE_CLIENT_ID: "id",
        GOOGLE_CLIENT_SECRET: "secret",
        DATABASE_URL: "postgres://localhost/x",
      }),
    ).toThrow(/secret/);
  });

  test("requires Google credentials when google auth is selected", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "development",
        AUTH_PROVIDER: "google",
        JWT_SECRET: SECRET,
        DATABASE_URL: "postgres://localhost/x",
      }),
    ).toThrow(/GOOGLE_CLIENT_ID/);
  });
});
