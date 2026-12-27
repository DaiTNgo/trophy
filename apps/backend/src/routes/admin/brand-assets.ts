import { isDefaultFontFamilyId } from "@trophy/customization";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import * as v from "valibot";
import { getDb } from "../../db/client";
import { brandColors, fontFamilies } from "../../db/schema";
import type { AppEnv } from "../../lib/env";
import { jsonError, parseJson } from "../../lib/validation";
import { fontResponse } from "../../lib/asset-response";
import { buildBrandFontKey } from "../../lib/storage-keys";

const requiredText = (message: string) => v.pipe(v.string(message), v.trim(), v.nonEmpty(message));

const createColorSchema = v.object({
  id: requiredText("Color id is required"),
  name: requiredText("Color name is required"),
  hexCode: v.pipe(
    requiredText("Hex code is required"),
    v.regex(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i, "Hex code must look like #RGB or #RRGGBB"),
  ),
});

// null (or an empty string) clears a variant; a missing key leaves it unchanged. Other keys are dropped.
const fontAssetId = v.optional(
  v.pipe(
    v.nullable(v.string("Font asset id must be a string or null")),
    v.transform((value) => value || null),
  ),
);

const fontAssetsSchema = v.object({
  regularAssetId: fontAssetId,
  boldAssetId: fontAssetId,
  italicAssetId: fontAssetId,
  boldItalicAssetId: fontAssetId,
});

const createFontSchema = v.object({
  id: requiredText("Font family id is required"),
  name: requiredText("Font family name is required"),
  ...fontAssetsSchema.entries,
});

export const adminBrandAssetsRoute = new Hono<AppEnv>()
  .get("/colors", async (c) => {
    const db = getDb(c.env);
    const colors = await db.select().from(brandColors).orderBy(brandColors.createdAt);
    return c.json({ colors });
  })
  .post("/colors", async (c) => {
    const body = await parseJson(c, createColorSchema);
    if (!body.success) return body.response;

    const db = getDb(c.env);
    const [color] = await db.insert(brandColors).values(body.output).returning();

    return c.json({ color });
  })
  .delete("/colors/:id", async (c) => {
    const id = c.req.param("id");
    const db = getDb(c.env);
    await db.delete(brandColors).where(eq(brandColors.id, id));
    return c.json({ success: true });
  })
  .get("/fonts", async (c) => {
    const db = getDb(c.env);
    const fonts = await db.select().from(fontFamilies).orderBy(fontFamilies.createdAt);
    return c.json({ fonts });
  })
  .get("/fonts/file/:assetId", async (c) => {
    const assetId = c.req.param("assetId");
    return (
      (await fontResponse(c.env, assetId, `fonts/${assetId}.ttf`)) ??
      c.json({ error: "Font file not found" }, 404)
    );
  })
  .post("/fonts", async (c) => {
    const body = await parseJson(c, createFontSchema);
    if (!body.success) return body.response;
    const { id } = body.output;
    if (isDefaultFontFamilyId(id)) {
      return jsonError(
        c,
        422,
        `"${id}" is a built-in font family id and cannot be used for an uploaded font.`,
      );
    }

    const db = getDb(c.env);
    const existing = await db
      .select({ id: fontFamilies.id })
      .from(fontFamilies)
      .where(eq(fontFamilies.id, id));
    if (existing.length > 0)
      return jsonError(c, 409, `A font family with id "${id}" already exists.`);

    const [font] = await db.insert(fontFamilies).values(body.output).returning();

    return c.json({ font });
  })
  .delete("/fonts/:id", async (c) => {
    const id = c.req.param("id");
    const db = getDb(c.env);
    await db.delete(fontFamilies).where(eq(fontFamilies.id, id));
    return c.json({ success: true });
  })
  .patch("/fonts/:id", async (c) => {
    const id = c.req.param("id");
    const body = await parseJson(c, fontAssetsSchema);
    if (!body.success) return body.response;
    const patch = body.output;

    if (Object.keys(patch).length === 0) {
      return jsonError(c, 400, "No patchable fields provided");
    }

    const db = getDb(c.env);
    const [font] = await db
      .update(fontFamilies)
      .set(patch)
      .where(eq(fontFamilies.id, id))
      .returning();

    if (!font) return jsonError(c, 404, "Font family not found");
    return c.json({ font });
  })
  .post("/fonts/upload", async (c) => {
    // Basic upload endpoint for TTF files
    const buffer = await c.req.arrayBuffer();
    const mimeType = c.req.header("content-type") ?? "font/ttf";

    // Use the canonical key builder so keys are consistent across the codebase
    const assetId = `font_${crypto.randomUUID()}`;
    const key = buildBrandFontKey(assetId);

    await c.env.CUSTOMIZATION_ASSETS.put(key, buffer, {
      httpMetadata: { contentType: mimeType },
    });

    return c.json({ assetId, key });
  });
