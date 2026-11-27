import { Hono } from "hono";
import { z } from "zod";
import { findUserById, toPublicUser, updateProfile } from "../../data/users";
import { requireAuth } from "../middleware";
import { HttpError, parseBody } from "../errors";
import type { AppDeps, AppEnv } from "../types";

const patchSchema = z
  .object({
    displayName: z.string().min(1).max(120).optional(),
    language: z.enum(["en", "te"]).optional(),
  })
  .refine((value) => value.displayName !== undefined || value.language !== undefined, {
    message: "Provide displayName or language.",
  });

export function meRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;
  app.use("*", requireAuth(deps.config));

  app.get("/", async (c) => {
    const user = await findUserById(db, c.get("userId"));
    if (!user) throw new HttpError(404, "NOT_FOUND", "User not found.");
    return c.json({ user: toPublicUser(user) });
  });

  app.patch("/", async (c) => {
    const patch = parseBody(patchSchema, await c.req.json());
    const user = await updateProfile(db, c.get("userId"), patch);
    if (!user) throw new HttpError(404, "NOT_FOUND", "User not found.");
    return c.json({ user: toPublicUser(user) });
  });

  return app;
}
