import argon2 from "argon2";
import type { Context } from "hono";
import { getSignedCookie, setSignedCookie } from "hono/cookie";
import { z } from "zod";
import { siteUrl } from "./config";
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
export async function hasPlanAccess(c: Context, slug: string, hash: string) {
  const expiry = await getSignedCookie(c, hash, `plan_${slug}`);
  return Number(expiry) > Date.now();
}

export async function unlockPlan(c: Context, slug: string, hash: string) {
  const form = await c.req.parseBody();
  const password = planPassword.safeParse(form.password);
  if (!password.success || !(await argon2.verify(hash, password.data))) return false;
  await setSignedCookie(c, `plan_${slug}`, String(Date.now() + lifetime * 1000), hash, {
    path: `/p/${slug}.html`,
    httpOnly: true,
    secure: siteUrl.startsWith("https:") || process.env.NODE_ENV === "production",
    sameSite: "Lax",
    maxAge: lifetime,
  });
  return true;
}
