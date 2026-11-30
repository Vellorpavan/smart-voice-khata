import { Hono } from "hono";
import QRCode from "qrcode";
import { resolvePublicOrigin } from "../origin";
import { z } from "zod";
import { createOpaqueToken, hashToken } from "../../auth/tokens";
import { getBusinessAnalytics, type AnalyticsPeriod } from "../../data/analytics";
import {
  createBusinessWithOwner,
  findBusinessForUser,
  listBusinessesForUser,
} from "../../data/businesses";
import {
  ConflictError,
  consumeInvitation,
  createInvitation,
  createRelationshipWithLedger,
} from "../../data/relationships";
import { requireAuth } from "../middleware";
import { HttpError, parseBody } from "../errors";
import type { AppDeps, AppEnv } from "../types";

const createBusinessSchema = z.object({
  displayName: z.string().min(1).max(120),
});

const inviteSchema = z.object({
  intendedEmail: z.string().email().optional(),
  expiresInHours: z.number().int().min(1).max(168).default(48),
});

const acceptSchema = z.object({ token: z.string().min(16).max(200) });

export function businessRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;
  app.use("*", requireAuth(deps.config, db));

  app.get("/", async (c) => {
    const businesses = await listBusinessesForUser(db, c.get("userId"));
    return c.json({ businesses });
  });

  app.post("/", async (c) => {
    const { displayName } = parseBody(createBusinessSchema, await c.req.json());
    const business = await createBusinessWithOwner(db, c.get("userId"), displayName);
    return c.json({ business: { ...business, role: "owner" } }, 201);
  });

  app.get("/:id/analytics", async (c) => {
    const businessId = c.req.param("id");
    if (!z.string().uuid().safeParse(businessId).success) {
      throw new HttpError(404, "NOT_FOUND", "Business not found.");
    }
    const membership = await findBusinessForUser(db, businessId, c.get("userId"));
    if (!membership) throw new HttpError(404, "NOT_FOUND", "Business not found.");

    const monthRaw = c.req.query("month");
    if (monthRaw) {
      const parsedMonth = parseBody(
        z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "month must be YYYY-MM"),
        monthRaw,
      );
      const analytics = await getBusinessAnalytics(db, businessId, "custom_month", new Date(), parsedMonth);
      return c.json({ analytics });
    }

    const periodRaw = c.req.query("period") ?? "this_month";
    const parsedPeriod = parseBody(
      z.enum(["this_month", "last_30_days", "all_time"]),
      periodRaw,
    ) as AnalyticsPeriod;
    const analytics = await getBusinessAnalytics(db, businessId, parsedPeriod);
    return c.json({ analytics });
  });

  app.post("/:id/invitations", async (c) => {
    const businessId = c.req.param("id");
    if (!z.string().uuid().safeParse(businessId).success) {
      throw new HttpError(404, "NOT_FOUND", "Business not found.");
    }
    const membership = await findBusinessForUser(db, businessId, c.get("userId"));
    if (!membership) throw new HttpError(404, "NOT_FOUND", "Business not found.");

    const body = parseBody(inviteSchema, await c.req.json());
    const token = createOpaqueToken();
    const expiresAt = new Date(Date.now() + body.expiresInHours * 60 * 60 * 1000);
    const invitation = await createInvitation(
      db,
      businessId,
      hashToken(token),
      body.intendedEmail?.toLowerCase() ?? null,
      expiresAt,
    );

    const origin = resolvePublicOrigin(c, deps.config.appOrigin);
    const inviteUrl = `${origin}/?invite=${encodeURIComponent(token)}`;
    const qrSvg = await QRCode.toString(inviteUrl, {
      type: "svg",
      margin: 1,
      width: 220,
      color: { dark: "#142F2A", light: "#FFFFFF" },
    });

    // The raw token is returned exactly once; only its hash is stored.
    return c.json(
      {
        invitation: {
          id: invitation.id,
          token,
          inviteUrl,
          qrSvg,
          expiresAt: invitation.expires_at,
          intendedEmail: invitation.intended_email,
        },
      },
      201,
    );
  });

  return app;
}

export function invitationRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;
  app.use("*", requireAuth(deps.config, db));

  app.post("/accept", async (c) => {
    const { token } = parseBody(acceptSchema, await c.req.json());
    const invitation = await consumeInvitation(db, hashToken(token));
    if (!invitation) {
      throw new HttpError(410, "INVITATION_INVALID", "This invitation is invalid, used or expired.");
    }
    try {
      const { relationship, ledgerId } = await createRelationshipWithLedger(
        db,
        invitation.business_id,
        c.get("userId"),
      );
      return c.json(
        {
          relationship: {
            id: relationship.id,
            businessId: relationship.business_id,
            customerUserId: relationship.customer_user_id,
            status: relationship.status,
            ledgerId,
          },
        },
        201,
      );
    } catch (error) {
      if (error instanceof ConflictError) throw new HttpError(409, "ALREADY_CONNECTED", error.message);
      throw error;
    }
  });

  return app;
}
