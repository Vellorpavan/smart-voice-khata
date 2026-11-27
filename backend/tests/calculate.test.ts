import { describe, expect, test } from "bun:test";
import { computeLineTotal, sumLineTotals } from "../src/ledger/index";

describe("computeLineTotal", () => {
  test("matches the core demo arithmetic", () => {
    expect(computeLineTotal(10_000n, 20_000n)).toBe(200_000n); // 10 × ₹200 = ₹2,000
    expect(computeLineTotal(10_000n, 25_000n)).toBe(250_000n); // 10 × ₹250 = ₹2,500
    expect(computeLineTotal(3_000n, 50_000n)).toBe(150_000n); // 3 × ₹500 = ₹1,500
  });

  test("rounds half-up at the paise boundary", () => {
    // 1.005 units × ₹1.00 = 100.5 paise → 101
    expect(computeLineTotal(1_005n, 100n)).toBe(101n);
    // 0.005 units × ₹3.33 = 1.665 paise → 2
    expect(computeLineTotal(5n, 333n)).toBe(2n);
    // 0.001 units × ₹1.00 = 0.1 paise → 0
    expect(computeLineTotal(1n, 100n)).toBe(0n);
    // 0.002 units × ₹2.50 = 0.5 paise → 1
    expect(computeLineTotal(2n, 250n)).toBe(1n);
  });

  test("stays exact for large values (no float drift)", () => {
    expect(computeLineTotal(1_000_000_000n, 1_000_000_000n)).toBe(1_000_000_000_000_000n);
  });
});

describe("sumLineTotals", () => {
  test("sums already-rounded line totals", () => {
    expect(sumLineTotals([200_000n, 150_000n, 50_000n])).toBe(400_000n);
    expect(sumLineTotals([])).toBe(0n);
  });
});
