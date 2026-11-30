import { Hono } from "hono";
import { z } from "zod";
import { getCustomerSummary } from "../../data/analytics";
import { anonymizeAndDeleteUser, findUserById, toPublicUser, updateAvatar, updateProfile } from "../../data/users";
import { requireAuth } from "../middleware";
import { HttpError, parseBody } from "../errors";
import type { AppDeps, AppEnv } from "../types";

const MAX_AVATAR_BYTES = 512 * 1024;
const ALLOWED_AVATAR_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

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
  app.use("*", requireAuth(deps.config, db));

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

  app.post("/avatar", async (c) => {
    const contentLen = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(contentLen) && contentLen > MAX_AVATAR_BYTES + 65536) {
      throw new HttpError(422, "INVALID_AVATAR_SIZE", "Photo must be 512 KB or smaller.");
    }
    const form = await c.req.formData();
    const file = form.get("photo");
    if (!(file instanceof File)) {
      throw new HttpError(422, "MISSING_PHOTO", "Multipart 'photo' file is required.");
    }
    if (file.size === 0 || file.size > MAX_AVATAR_BYTES) {
      throw new HttpError(422, "INVALID_AVATAR_SIZE", "Photo must be between 1 byte and 512 KB.");
    }
    const mime = (file.type || "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (!ALLOWED_AVATAR_TYPES.has(mime)) {
      throw new HttpError(422, "UNSUPPORTED_PHOTO_TYPE", "Photo must be JPEG, PNG, or WebP.");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const dataUrl = `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
    const user = await updateAvatar(db, c.get("userId"), dataUrl);
    if (!user) throw new HttpError(404, "NOT_FOUND", "User not found.");
    return c.json({ user: toPublicUser(user) });
  });

  app.get("/customer-summary", async (c) => {
    const summary = await getCustomerSummary(db, c.get("userId"));
    return c.json({ summary });
  });

  app.delete("/", async (c) => {
    const deleted = await anonymizeAndDeleteUser(db, c.get("userId"));
    if (!deleted) throw new HttpError(404, "NOT_FOUND", "User not found.");
    return c.json({ deleted: true });
  });

  return app;
}
