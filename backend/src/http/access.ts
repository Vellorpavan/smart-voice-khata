import { HttpError } from "./errors";
import { evaluateLedgerAccess, type LedgerAccess } from "../policy/access";
import { getLedgerContext, type LedgerContextRow } from "../data/ledger";
import type { Db } from "../db/client";

/**
 * Server-side authorization for a ledger. The actor is always derived from the
 * session; client-supplied ids are never trusted.
 *
 * A non-participant receives 404 (not 403) so the API does not leak existence.
 */
export async function requireLedgerAccess(
  db: Db,
  ledgerId: string,
  userId: string,
  mode: "read" | "write",
): Promise<{ context: LedgerContextRow; access: LedgerAccess }> {
  const context = await getLedgerContext(db, ledgerId, userId);
  if (!context) throw new HttpError(404, "NOT_FOUND", "Ledger not found.");

  const access = evaluateLedgerAccess({
    actorUserId: userId,
    businessOwnerUserId: context.businessOwnerUserId,
    customerUserId: context.customerUserId,
    membershipRole: context.membershipRole,
    relationshipStatus: context.relationshipStatus,
  });

  if (!access.canRead) throw new HttpError(404, "NOT_FOUND", "Ledger not found.");
  if (mode === "write" && !access.canWrite) {
    throw new HttpError(403, "FORBIDDEN", "You may not post financial entries to this ledger.");
  }
  return { context, access };
}
