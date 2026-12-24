import { randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import { db, schema } from "@/db";

/* One key for every /api/* endpoint. The setting name predates polls; keeping it
   means existing keys keep working. */
const SHARE_KEY_SETTING = "plan_upload_key";

function generateShareKey(): string {
  return `share_${randomBytes(24).toString("base64url")}`;
}

export async function getOrCreateShareKey(): Promise<string> {
  const existing = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, SHARE_KEY_SETTING))
    .get();
  if (existing) return existing.value;

  const value = generateShareKey();
  await db
    .insert(schema.settings)
    .values({ key: SHARE_KEY_SETTING, value })
    .onConflictDoNothing()
    .run();
  return (
    (
      await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, SHARE_KEY_SETTING))
        .get()
    )?.value ?? value
  );
}

export async function regenerateShareKey() {
  const value = generateShareKey();
  await db
    .insert(schema.settings)
    .values({ key: SHARE_KEY_SETTING, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } })
    .run();
}

export async function hasShareKey(presented: string | undefined): Promise<boolean> {
  if (!presented) return false;
  const actual = Buffer.from(presented);
  const expected = Buffer.from(await getOrCreateShareKey());
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const requireShareKey: MiddlewareHandler = async (c, next) => {
  if (!(await hasShareKey(c.req.header("x-share-key")))) {
    return c.json({ error: "Invalid or missing X-Share-Key header" }, 401);
  }
  await next();
};
