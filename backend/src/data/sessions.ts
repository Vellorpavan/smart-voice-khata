import type { Db } from "../db/client";

export interface SessionRow {
  id: string;
  user_id: string;
  expires_at: Date;
  revoked_at: Date | null;
}

export async function createSession(
  db: Db,
  userId: string,
  tokenHash: string,
  expiresAt: Date,
): Promise<void> {
  await db`
    INSERT INTO sessions (user_id, token_hash, expires_at)
    VALUES (${userId}, ${tokenHash}, ${expiresAt.toISOString()})
  `;
}

export async function findSessionByHash(db: Db, tokenHash: string): Promise<SessionRow | null> {
  const rows = await db<SessionRow[]>`
    SELECT id, user_id, expires_at, revoked_at
    FROM sessions
    WHERE token_hash = ${tokenHash}
  `;
  return rows[0] ?? null;
}

export async function revokeSession(db: Db, sessionId: string): Promise<void> {
  await db`UPDATE sessions SET revoked_at = now() WHERE id = ${sessionId} AND revoked_at IS NULL`;
}

export async function rotateSession(
  db: Db,
  oldSessionId: string,
  userId: string,
  newTokenHash: string,
  expiresAt: Date,
): Promise<void> {
  await db.begin(async (tx) => {
    await tx`UPDATE sessions SET revoked_at = now() WHERE id = ${oldSessionId}`;
    await tx`
      INSERT INTO sessions (user_id, token_hash, expires_at)
      VALUES (${userId}, ${newTokenHash}, ${expiresAt.toISOString()})
    `;
  });
}
