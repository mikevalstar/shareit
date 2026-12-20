import { createHmac, timingSafeEqual } from "node:crypto";
import argon2 from "argon2";
import type { Context } from "hono";
import { getSignedCookie, setSignedCookie } from "hono/cookie";
import { z } from "zod";
import { cookieName, siteUrl } from "./config";
import { newId } from "./ids";

const planPassword = z
  .string()
  .min(1)
  .max(256)
  .regex(/\S/)
  .refine((value) => !/[\r\n]/.test(value));
export const passwordChange = z.union([
  z.strictObject({ password: planPassword.nullable() }),
  z.strictObject({ generatePassword: z.literal(true) }),
]);

export type PasswordChange = z.infer<typeof passwordChange>;

export async function preparePassword(change: PasswordChange) {
  const generatedPassword = "generatePassword" in change ? newId() : undefined;
  const password = "password" in change ? change.password : generatedPassword;
  return {
    passwordHash: password ? await argon2.hash(password) : null,
    generatedPassword,
  };
}

const lifetime = 12 * 60 * 60;

// The salted hash doubles as a per-plan signing key. Resetting it revokes all grants.
export async function planUnlockExpiry(c: Context, slug: string, hash: string) {
  const expiry = await getSignedCookie(c, hash, cookieName(`plan_${slug}`));
  return Number(expiry) > Date.now() ? Number(expiry) : 0;
}

export async function unlockPlan(c: Context, slug: string, hash: string) {
  const form = await c.req.parseBody();
  const password = planPassword.safeParse(form.password);
  if (!password.success || !(await argon2.verify(hash, password.data))) return false;
  await setSignedCookie(c, cookieName(`plan_${slug}`), String(Date.now() + lifetime * 1000), hash, {
    path: `/p/${slug}.html`,
    httpOnly: true,
    secure: siteUrl.startsWith("https:") || process.env.NODE_ENV === "production",
    sameSite: "Lax",
    maxAge: lifetime,
  });
  return true;
}

type Grant = { slug: string; dataSecret: string | null };

// Rotate this signing secret on password changes and runtime toggles.
function sign(plan: Grant, expiry: number) {
  if (!plan.dataSecret) throw new Error("Missing dynamic plan key");
  return createHmac("sha256", plan.dataSecret)
    .update(`viewer.${plan.slug}.${expiry}`)
    .digest("base64url");
}

export function planDataToken(plan: Grant, expiry = Date.now() + lifetime * 1000) {
  return `${expiry}.${sign(plan, expiry)}`;
}

export function dataTokenExpiry(plan: Grant, authorization?: string) {
  const match = /^Bearer (\d{13})\.([A-Za-z0-9_-]{43})$/i.exec(authorization ?? "");
  if (!plan.dataSecret || !match?.[2]) return 0;
  const expiry = Number(match[1]);
  if (expiry <= Date.now()) return 0;
  return timingSafeEqual(Buffer.from(match[2]), Buffer.from(sign(plan, expiry))) ? expiry : 0;
}
