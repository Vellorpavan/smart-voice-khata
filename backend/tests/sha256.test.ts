import { describe, expect, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import { sha256Hex } from "../src/ledger/sha256";

/**
 * The kernel must hash identically in Node, Bun and the browser. These tests
 * pin the implementation against the NIST vectors and against Node's own
 * crypto, which is the authority the server used before it was made portable.
 */

describe("sha256 — NIST vectors", () => {
  test("empty string", () => {
    expect(sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  test('"abc"', () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  test('"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"', () => {
    expect(
      sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
    ).toBe("248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  });

  test("the quick brown fox", () => {
    expect(sha256Hex("The quick brown fox jumps over the lazy dog")).toBe(
      "d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592",
    );
  });
});

describe("sha256 — padding boundaries", () => {
  test("55, 56, 63 and 64 byte inputs match Node", () => {
    for (const length of [1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000]) {
      const input = "a".repeat(length);
      expect(sha256Hex(input)).toBe(createHash("sha256").update(input).digest("hex"));
    }
  });
});

describe("sha256 — equivalence with node:crypto", () => {
  test("matches for 200 random inputs", () => {
    for (let i = 0; i < 200; i += 1) {
      const length = Math.floor(Math.random() * 300);
      const input = randomBytes(length).toString("base64");
      expect(sha256Hex(input)).toBe(createHash("sha256").update(input).digest("hex"));
    }
  });

  test("matches for multi-byte UTF-8", () => {
    const inputs = ["₹", "నమస్కారం", "₹2,500.00", "🌾 rice", "हिंदी"];
    for (const input of inputs) {
      expect(sha256Hex(input)).toBe(createHash("sha256").update(input).digest("hex"));
    }
  });
});
