import { describe, expect, test } from "bun:test";
import {
  LedgerError,
  assertEffectiveAt,
  formatPaise,
  formatPaiseCompact,
  formatQuantity,
  parseQuantity,
  parseRupeesToPaise,
} from "../src/ledger/index";

describe("parseQuantity", () => {
  test("parses whole and fractional quantities into milli-units", () => {
    expect(parseQuantity("10")).toBe(10_000n);
    expect(parseQuantity("10.5")).toBe(10_500n);
    expect(parseQuantity("0.25")).toBe(250n);
    expect(parseQuantity("0.001")).toBe(1n);
    expect(parseQuantity(" 3 ")).toBe(3_000n);
  });

  test("rejects zero, negative, malformed and over-precise values", () => {
    for (const bad of ["0", "0.000", "-1", "1.2345", "abc", "", "1e3", "1,000"]) {
      expect(() => parseQuantity(bad)).toThrow(LedgerError);
    }
  });

  test("rejects quantities above the supported maximum", () => {
    expect(() => parseQuantity("1000000.001")).toThrow(LedgerError);
  });
});

describe("formatQuantity", () => {
  test("round-trips canonical decimals", () => {
    expect(formatQuantity(10_000n)).toBe("10");
    expect(formatQuantity(10_500n)).toBe("10.5");
    expect(formatQuantity(250n)).toBe("0.25");
    expect(formatQuantity(1n)).toBe("0.001");
  });
});

describe("parseRupeesToPaise", () => {
  test("parses rupees to integer paise", () => {
    expect(parseRupeesToPaise("250")).toBe(25_000n);
    expect(parseRupeesToPaise("250.50")).toBe(25_050n);
    expect(parseRupeesToPaise("1,00,000")).toBe(10_000_000n);
    expect(parseRupeesToPaise("0.01")).toBe(1n);
  });

  test("rejects negative, over-precise and empty amounts", () => {
    for (const bad of ["-5", "1.234", "", "abc", "1e5"]) {
      expect(() => parseRupeesToPaise(bad)).toThrow(LedgerError);
    }
  });
});

describe("formatPaise", () => {
  test("uses Indian digit grouping", () => {
    expect(formatPaise(250_000n)).toBe("₹2,500.00");
    expect(formatPaise(10_000_000n)).toBe("₹1,00,000.00");
    expect(formatPaise(12_345_678n)).toBe("₹1,23,456.78");
    expect(formatPaise(0n)).toBe("₹0.00");
    expect(formatPaise(-3_000_00n)).toBe("-₹3,000.00");
  });

  test("compact form drops a zero paise part only", () => {
    expect(formatPaiseCompact(250_000n)).toBe("₹2,500");
    expect(formatPaiseCompact(250_050n)).toBe("₹2,500.50");
  });
});

describe("assertEffectiveAt", () => {
  test("accepts ISO-8601 with an explicit offset", () => {
    expect(assertEffectiveAt("2026-11-26T10:02:00+05:30")).toBe("2026-11-26T10:02:00+05:30");
    expect(assertEffectiveAt("2026-11-26T04:32:00Z")).toBe("2026-11-26T04:32:00Z");
  });

  test("rejects a timestamp with no timezone or an impossible date", () => {
    expect(() => assertEffectiveAt("2026-11-26T10:02:00")).toThrow(LedgerError);
    expect(() => assertEffectiveAt("26-11-2026")).toThrow(LedgerError);
    expect(() => assertEffectiveAt("not-a-date")).toThrow(LedgerError);
  });
});
