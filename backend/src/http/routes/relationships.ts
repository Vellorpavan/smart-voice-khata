import { Hono } from "hono";
import {
  deleteRevokedRelationship,
  findRelationshipAccess,
  listRelationshipsForUser,
  reconnectRelationship,
  revokeRelationship,
} from "../../data/relationships";
import { evaluateLedgerAccess } from "../../policy/access";
import { requireAuth } from "../middleware";
import { HttpError } from "../errors";
import type { AppDeps, AppEnv } from "../types";

export function relationshipRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;
  app.use("*", requireAuth(deps.config, db));

  app.get("/", async (c) => {
    const relationships = await listRelationshipsForUser(db, c.get("userId"));
    return c.json({ relationships });
  });

  app.get("/:id", async (c) => {
    const userId = c.get("userId");
    const row = await findRelationshipAccess(db, c.req.param("id"), userId);
    if (!row) throw new HttpError(404, "NOT_FOUND", "Relationship not found.");

    const access = evaluateLedgerAccess({
      actorUserId: userId,
      businessOwnerUserId: row.businessOwnerUserId,
      customerUserId: row.customerUserId,
      membershipRole: row.membershipRole,
      relationshipStatus: row.status,
    });
    if (!access.canRead) throw new HttpError(404, "NOT_FOUND", "Relationship not found.");

    return c.json({ relationship: { ...row, role: access.role, canWrite: access.canWrite } });
  });

  app.post("/:id/disconnect", async (c) => {
    const userId = c.get("userId");
    const row = await findRelationshipAccess(db, c.req.param("id"), userId);
    if (!row) throw new HttpError(404, "NOT_FOUND", "Relationship not found.");

    const access = evaluateLedgerAccess({
      actorUserId: userId,
      businessOwnerUserId: row.businessOwnerUserId,
      customerUserId: row.customerUserId,
      membershipRole: row.membershipRole,
      relationshipStatus: row.status,
    });
    if (!access.canRead) throw new HttpError(404, "NOT_FOUND", "Relationship not found.");

    await revokeRelationship(db, row.id);
    return c.json({ relationship: { id: row.id, status: "revoked" } });
  });

  app.post("/:id/reconnect", async (c) => {
    const userId = c.get("userId");
    const row = await findRelationshipAccess(db, c.req.param("id"), userId);
    if (!row) throw new HttpError(404, "NOT_FOUND", "Relationship not found.");
    if (row.businessOwnerUserId !== userId && row.membershipRole !== "owner" && row.membershipRole !== "staff") {
      throw new HttpError(403, "FORBIDDEN", "Only the business owner can reconnect a customer.");
    }
    await reconnectRelationship(db, row.id);
    return c.json({ relationship: { id: row.id, status: "active" } });
  });

  app.delete("/:id", async (c) => {
    const userId = c.get("userId");
    const row = await findRelationshipAccess(db, c.req.param("id"), userId);
    if (!row) throw new HttpError(404, "NOT_FOUND", "Relationship not found.");
    if (row.businessOwnerUserId !== userId && row.membershipRole !== "owner" && row.membershipRole !== "staff") {
      throw new HttpError(403, "FORBIDDEN", "Only the business owner can delete a disconnected chat.");
    }
    if (row.status !== "revoked") {
      throw new HttpError(409, "MUST_DISCONNECT_FIRST", "Disconnect the customer before deleting the chat.");
    }
    if (BigInt(row.balancePaise) !== 0n) {
      throw new HttpError(409, "NONZERO_BALANCE", "Cannot delete a chat with an unpaid balance.");
    }
    await deleteRevokedRelationship(db, row.id);
    return c.json({ deleted: true, id: row.id });
  });

  return app;
}
