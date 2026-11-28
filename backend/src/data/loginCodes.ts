import type { Db } from "../db/client";

/** Browser handoff codes live for 60 seconds — long enough for one redirect. */
export const LOGIN_CODE_TTL_MS = 60_000;

export async function createLoginCode(
  db: Db,
  userId: string,
  codeHash: string,
  expiresAt: Date,
): Promise<void> {
  await db`
    INSERT INTO login_codes (code_hash, user_id, expires_at)
    VALUES (${codeHash}, ${userId}, ${expiresAt.toISOString()})
  `;
}

/**
 * Atomically consume a login code. Returns the user id exactly once; a second
 * call with the same code returns null. Expiry and consumption are checked in
 * the UPDATE predicate, so two concurrent redemptions cannot both succeed.
 */
export async function consumeLoginCode(db: Db, codeHash: string): Promise<string | null> {
  const rows = await db<{ user_id: string }[]>`
    UPDATE login_codes
    SET consumed_at = now()
    WHERE code_hash = ${codeHash}
      AND consumed_at IS NULL
      AND expires_at > now()
    RETURNING user_id
  `;
  return rows[0]?.user_id ?? null;
}

/** Housekeeping: drop rows that can no longer be redeemed. */
export async function purgeExpiredLoginCodes(db: Db): Promise<void> {
  await db`DELETE FROM login_codes WHERE expires_at < now() - interval '1 hour'`;
}
