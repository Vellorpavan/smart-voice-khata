import type { AuthIdentity } from "../auth/provider";
import type { Db } from "../db/client";

export interface UserRow {
  id: string;
  auth_provider: string;
  auth_subject: string;
  email: string;
  email_verified: boolean;
  display_name: string | null;
  avatar_url: string | null;
  language: string;
  created_at: Date;
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  language: string;
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    language: row.language,
  };
}

export async function upsertIdentity(db: Db, identity: AuthIdentity): Promise<UserRow> {
  const rows = await db<UserRow[]>`
    INSERT INTO users (auth_provider, auth_subject, email, email_verified, display_name, avatar_url)
    VALUES (
      ${identity.provider},
      ${identity.subject},
      ${identity.email},
      ${identity.emailVerified},
      ${identity.name ?? null},
      ${identity.picture ?? null}
    )
    ON CONFLICT (auth_provider, auth_subject) DO UPDATE SET
      email          = EXCLUDED.email,
      email_verified = EXCLUDED.email_verified,
      display_name   = COALESCE(EXCLUDED.display_name, users.display_name),
      avatar_url     = COALESCE(EXCLUDED.avatar_url, users.avatar_url),
      updated_at     = now()
    RETURNING *
  `;
  const row = rows[0];
  if (!row) throw new Error("Failed to upsert user identity");
  return row;
}

export async function findUserById(db: Db, id: string): Promise<UserRow | null> {
  const rows = await db<UserRow[]>`SELECT * FROM users WHERE id = ${id} AND deleted_at IS NULL`;
  return rows[0] ?? null;
}

export async function updateProfile(
  db: Db,
  id: string,
  patch: { displayName?: string; language?: string },
): Promise<UserRow | null> {
  const rows = await db<UserRow[]>`
    UPDATE users SET
      display_name = COALESCE(${patch.displayName ?? null}, display_name),
      language     = COALESCE(${patch.language ?? null}, language),
      updated_at   = now()
    WHERE id = ${id} AND deleted_at IS NULL
    RETURNING *
  `;
  return rows[0] ?? null;
}

export async function updateAvatar(
  db: Db,
  id: string,
  avatarUrl: string,
): Promise<UserRow | null> {
  const rows = await db<UserRow[]>`
    UPDATE users SET
      avatar_url = ${avatarUrl},
      updated_at = now()
    WHERE id = ${id} AND deleted_at IS NULL
    RETURNING *
  `;
  return rows[0] ?? null;
}

/**
 * Soft-delete and anonymize PII while preserving users.id for immutable
 * ledger_events foreign-key integrity. Revokes all active sessions & login codes.
 */
export async function anonymizeAndDeleteUser(db: Db, id: string): Promise<boolean> {
  return db.begin(async (tx) => {
    const placeholderEmail = `deleted-${id}@anonymized.local`;
    const updated = await tx<{ id: string }[]>`
      UPDATE users SET
        email          = ${placeholderEmail},
        email_verified = false,
        display_name   = NULL,
        avatar_url     = NULL,
        auth_subject   = ${`deleted:${id}`},
        deleted_at     = now(),
        updated_at     = now()
      WHERE id = ${id} AND deleted_at IS NULL
      RETURNING id
    `;
    if (updated.length === 0) return false;
    await tx`UPDATE sessions SET revoked_at = now() WHERE user_id = ${id} AND revoked_at IS NULL`;
    await tx`DELETE FROM login_codes WHERE user_id = ${id}`;
    return true;
  }) as Promise<boolean>;
}
