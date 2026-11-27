import { createHash } from "node:crypto";

/**
 * Deterministic canonical JSON used for idempotency hashing.
 * - Object keys are sorted.
 * - undefined values are dropped.
 * - bigint is encoded explicitly so two payloads that differ only by numeric
 *   type (e.g. 5 vs "5") never collide.
 */
export function canonicalize(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "bigint") return `{"$bigint":"${value.toString()}"}`;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Cannot canonicalize a non-finite number");
    return JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    const body = keys.map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(",");
    return `{${body}}`;
  }
  throw new Error(`Cannot canonicalize value of type ${typeof value}`);
}

export function hashPayload(payload: unknown): string {
  return createHash("sha256").update(canonicalize(payload)).digest("hex");
}
