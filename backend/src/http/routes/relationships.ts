import { Hono } from "hono";
import {
  findRelationshipAccess,
  listRelationshipsForUser,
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

  return app;
}
