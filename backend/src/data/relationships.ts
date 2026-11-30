import type { Db } from "../db/client";

export type RelationshipStatus = "active" | "revoked";

export interface RelationshipRow {
  id: string;
  business_id: string;
  customer_user_id: string;
  status: RelationshipStatus;
  created_at: Date;
  revoked_at: Date | null;
}

export interface RelationshipView {
  id: string;
  status: RelationshipStatus;
  businessId: string;
  businessName: string;
  customerUserId: string;
  customerName: string | null;
  customerEmail: string;
  ledgerId: string;
  balancePaise: string;
  version: number;
}

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

export async function createRelationshipWithLedger(
  db: Db,
  businessId: string,
  customerUserId: string,
): Promise<{ relationship: RelationshipRow; ledgerId: string }> {
  return db.begin(async (tx) => {
    const existing = await tx<{ id: string; status: RelationshipStatus; ledger_id: string }[]>`
      SELECT r.id, r.status, l.id AS ledger_id
      FROM relationships r
      JOIN ledgers l ON l.relationship_id = r.id
      WHERE r.business_id = ${businessId} AND r.customer_user_id = ${customerUserId}
    `;
    const found = existing[0];
    if (found) {
      if (found.status === "revoked") {
        const reactivated = await tx<RelationshipRow[]>`
          UPDATE relationships
          SET status = 'active', revoked_at = NULL
          WHERE id = ${found.id}
          RETURNING *
        `;
        return { relationship: reactivated[0]!, ledgerId: found.ledger_id };
      }
      throw new ConflictError("These parties are already connected.");
    }

    const relRows = await tx<RelationshipRow[]>`
      INSERT INTO relationships (business_id, customer_user_id, status)
      VALUES (${businessId}, ${customerUserId}, 'active')
      RETURNING *
    `;
    const relationship = relRows[0];
    if (!relationship) throw new Error("Failed to create relationship");

    const ledgerRows = await tx<{ id: string }[]>`
      INSERT INTO ledgers (relationship_id)
      VALUES (${relationship.id})
      RETURNING id
    `;
    const ledger = ledgerRows[0];
    if (!ledger) throw new Error("Failed to create ledger");

    return { relationship, ledgerId: ledger.id };
  });
}

export async function listRelationshipsForUser(
  db: Db,
  userId: string,
): Promise<RelationshipView[]> {
  return db<RelationshipView[]>`
    SELECT
      r.id,
      r.status,
      b.id            AS "businessId",
      b.display_name  AS "businessName",
      r.customer_user_id AS "customerUserId",
      cu.display_name AS "customerName",
      cu.email        AS "customerEmail",
      cu.avatar_url   AS "customerAvatarUrl",
      m.role          AS "myRole",
      COALESCE(m.role IN ('owner', 'staff') AND r.status = 'active', false) AS "canWrite",
      l.id            AS "ledgerId",
      l.balance_paise::text AS "balancePaise",
      l.version
    FROM relationships r
    JOIN businesses b ON b.id = r.business_id
    JOIN users cu ON cu.id = r.customer_user_id
    JOIN ledgers l ON l.relationship_id = r.id
    LEFT JOIN memberships m ON m.business_id = b.id AND m.user_id = ${userId}
    WHERE r.customer_user_id = ${userId}
       OR m.user_id IS NOT NULL
    ORDER BY b.display_name, cu.display_name
  `;
}

export async function findRelationship(
  db: Db,
  relationshipId: string,
): Promise<RelationshipRow | null> {
  const rows = await db<RelationshipRow[]>`SELECT * FROM relationships WHERE id = ${relationshipId}`;
  return rows[0] ?? null;
}

export interface RelationshipAccessRow {
  id: string;
  status: RelationshipStatus;
  businessId: string;
  businessName: string;
  businessOwnerUserId: string;
  customerUserId: string;
  customerName: string | null;
  membershipRole: "owner" | "staff" | null;
  ledgerId: string;
  balancePaise: string;
  version: number;
}

export async function findRelationshipAccess(
  db: Db,
  relationshipId: string,
  userId: string,
): Promise<RelationshipAccessRow | null> {
  const rows = await db<RelationshipAccessRow[]>`
    SELECT
      r.id,
      r.status,
      b.id               AS "businessId",
      b.display_name     AS "businessName",
      b.owner_user_id    AS "businessOwnerUserId",
      r.customer_user_id AS "customerUserId",
      cu.display_name    AS "customerName",
      m.role             AS "membershipRole",
      l.id               AS "ledgerId",
      l.balance_paise::text AS "balancePaise",
      l.version
    FROM relationships r
    JOIN businesses b ON b.id = r.business_id
    JOIN users cu ON cu.id = r.customer_user_id
    JOIN ledgers l ON l.relationship_id = r.id
    LEFT JOIN memberships m ON m.business_id = b.id AND m.user_id = ${userId}
    WHERE r.id = ${relationshipId}
  `;
  return rows[0] ?? null;
}

export async function revokeRelationship(db: Db, relationshipId: string): Promise<void> {
  await db`
    UPDATE relationships
    SET status = 'revoked', revoked_at = now()
    WHERE id = ${relationshipId} AND status = 'active'
  `;
}

export async function reconnectRelationship(db: Db, relationshipId: string): Promise<void> {
  await db`
    UPDATE relationships
    SET status = 'active', revoked_at = NULL
    WHERE id = ${relationshipId} AND status = 'revoked'
  `;
}

export async function deleteRevokedRelationship(db: Db, relationshipId: string): Promise<void> {
  await db`
    DELETE FROM relationships
    WHERE id = ${relationshipId} AND status = 'revoked'
  `;
}

export interface InvitationRow {
  id: string;
  business_id: string;
  intended_email: string | null;
  expires_at: Date;
  consumed_at: Date | null;
}

export async function createInvitation(
  db: Db,
  businessId: string,
  tokenHash: string,
  intendedEmail: string | null,
  expiresAt: Date,
): Promise<InvitationRow> {
  const rows = await db<InvitationRow[]>`
    INSERT INTO invitations (business_id, token_hash, intended_email, expires_at)
    VALUES (${businessId}, ${tokenHash}, ${intendedEmail}, ${expiresAt.toISOString()})
    RETURNING id, business_id, intended_email, expires_at, consumed_at
  `;
  const row = rows[0];
  if (!row) throw new Error("Failed to create invitation");
  return row;
}

/** Atomically consume a single-use invitation. Returns null if invalid, expired or used. */
export async function consumeInvitation(db: Db, tokenHash: string): Promise<InvitationRow | null> {
  const rows = await db<InvitationRow[]>`
    UPDATE invitations
    SET consumed_at = now()
    WHERE token_hash = ${tokenHash}
      AND consumed_at IS NULL
      AND expires_at > now()
    RETURNING id, business_id, intended_email, expires_at, consumed_at
  `;
  return rows[0] ?? null;
}
