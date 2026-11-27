import { QUANTITY_SCALE } from "./money";

/**
 * Line total in paise: round_half_up(quantity_milli * unit_price_paise / 1000).
 *
 * Both operands are non-negative integers, so half-up is exactly
 * floor((numerator + scale/2) / scale). No float ever touches this path.
 */
export function computeLineTotal(quantityMilli: bigint, unitPricePaise: bigint): bigint {
  if (quantityMilli < 0n || unitPricePaise < 0n) {
    throw new Error("computeLineTotal received a negative operand");
  }
  const numerator = quantityMilli * unitPricePaise;
  return (numerator + QUANTITY_SCALE / 2n) / QUANTITY_SCALE;
}

/** Sum of already-rounded line totals. Rounding happens per line, then sums. */
export function sumLineTotals(lineTotals: readonly bigint[]): bigint {
  let total = 0n;
  for (const value of lineTotals) total += value;
  return total;
}
