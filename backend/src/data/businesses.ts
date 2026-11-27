import type { Db } from "../db/client";

export interface BusinessRow {
  id: string;
  owner_user_id: string;
  display_name: string;
  created_at: Date;
}

export interface BusinessWithRole extends BusinessRow {
  role: "owner" | "staff";
}

export async function createBusinessWithOwner(
  db: Db,
  ownerUserId: string,
  displayName: string,
): Promise<BusinessRow> {
  return db.begin(async (tx) => {
    const rows = await tx<BusinessRow[]>`
      INSERT INTO businesses (owner_user_id, display_name)
      VALUES (${ownerUserId}, ${displayName})
      RETURNING *
    `;
    const business = rows[0];
    if (!business) throw new Error("Failed to create business");
    await tx`
      INSERT INTO memberships (business_id, user_id, role)
      VALUES (${business.id}, ${ownerUserId}, 'owner')
    `;
    return business;
  });
}

export async function listBusinessesForUser(db: Db, userId: string): Promise<BusinessWithRole[]> {
  return db<BusinessWithRole[]>`
    SELECT b.*, m.role
    FROM businesses b
    JOIN memberships m ON m.business_id = b.id
    WHERE m.user_id = ${userId}
    ORDER BY b.display_name
  `;
}

export async function findBusinessForUser(
  db: Db,
  businessId: string,
  userId: string,
): Promise<BusinessWithRole | null> {
  const rows = await db<BusinessWithRole[]>`
    SELECT b.*, m.role
    FROM businesses b
    JOIN memberships m ON m.business_id = b.id
    WHERE b.id = ${businessId} AND m.user_id = ${userId}
  `;
  return rows[0] ?? null;
}
