import { z } from "zod";
import { newSlug } from "./ids";

/* Zod fields and slug helpers shared by the file, snippet, and link share APIs. */

export const SLUG = /^[a-zA-Z0-9_-]{1,40}$/;

export const apiSlug = z.string().regex(SLUG, "Slug can only use letters, numbers, - and _");
export const apiExpiresAt = z.iso.datetime({ offset: true }).nullable();
export const httpUrl = z.url({ protocol: /^https?$/, error: "Must be an http(s) URL" });

/* Match the public routes and admin status at the expiry boundary. */
export const isExpired = (expiresAt: Date | null, now = new Date()) =>
  !!expiresAt && expiresAt <= now;

/* A random slug nobody holds yet. Explicit slugs are checked by the caller so it can answer 409. */
export async function freeSlug(taken: (slug: string) => Promise<boolean>): Promise<string> {
  let slug = newSlug();
  while (await taken(slug)) slug = newSlug();
  return slug;
}
