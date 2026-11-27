/**
 * Pure authorization policy. No DB, no HTTP — easy to test and reuse.
 *
 * Derives access from the actor's relationship to a ledger. Never trusts a
 * client-supplied role or tenant id (rules.md #6).
 */

export type MembershipRole = "owner" | "staff";
export type RelationshipStatus = "active" | "revoked";
export type LedgerRole = "owner" | "customer" | "none";

export interface LedgerAccessInput {
  actorUserId: string;
  /** Business owner's user id (authoritative, from DB). */
  businessOwnerUserId: string;
  /** Customer's user id on the relationship (authoritative, from DB). */
  customerUserId: string;
  /** The actor's membership row for this business, if any. */
  membershipRole: MembershipRole | null;
  relationshipStatus: RelationshipStatus;
}

export interface LedgerAccess {
  role: LedgerRole;
  canRead: boolean;
  canWrite: boolean;
}

export function evaluateLedgerAccess(input: LedgerAccessInput): LedgerAccess {
  const isBusinessSide = input.membershipRole === "owner" || input.membershipRole === "staff";
  const isCustomerSide = input.actorUserId === input.customerUserId;

  if (!isBusinessSide && !isCustomerSide) {
    return { role: "none", canRead: false, canWrite: false };
  }

  // Previously authorized parties keep read access to history (requirements.md
  // role lifecycle); revocation only blocks new writes.
  const canRead = true;

  // Customers are read-only for financial writes, always.
  const canWrite = isBusinessSide && input.relationshipStatus === "active";

  return {
    role: isBusinessSide ? "owner" : "customer",
    canRead,
    canWrite,
  };
}

export function isBusinessOwner(input: LedgerAccessInput): boolean {
  return (
    input.membershipRole === "owner" &&
    input.actorUserId === input.businessOwnerUserId &&
    input.relationshipStatus === "active"
  );
}
