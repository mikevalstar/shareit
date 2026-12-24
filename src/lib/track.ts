import { isIP } from "node:net";
import type { Context } from "hono";
import ipaddr from "ipaddr.js";
import { db, schema } from "@/db";
import type { EventKind } from "./analytics";

export const clientIp = (c: Context): string | null =>
  c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
  c.req.header("x-real-ip") ??
  c.env?.requestIP?.(c.req.raw)?.address ??
  null;

// One IPv6 visitor controls a whole /64, so identify the network rather than the address.
export function networkKey(ip: string) {
  if (!ipaddr.isValid(ip)) return ip;
  const address = ipaddr.process(ip);
  return address instanceof ipaddr.IPv6 ? address.parts.slice(0, 4).join(":") : address.toString();
}

// Cloudflare sends XX for unknown and T1 for Tor. DB-IP uses ZZ for unassigned ranges.
export function countryCode(value: string | null | undefined) {
  return value && /^[A-Z]{2}$/.test(value) && value !== "XX" && value !== "ZZ" ? value : null;
}

/* Set by Cloudflare's "Add visitor location headers" managed transform. */
function visitorLocation(c: Context) {
  const country = countryCode(c.req.header("cf-ipcountry"));
  if (!country) return {};
  // Cloudflare writes UTF-8 bytes, but header values are decoded as Latin-1.
  const name = (header: string) => {
    const value = c.req.header(header);
    return value ? Buffer.from(value, "latin1").toString().slice(0, 100) : null;
  };
  const lat = Number.parseFloat(c.req.header("cf-iplatitude") ?? "");
  const lon = Number.parseFloat(c.req.header("cf-iplongitude") ?? "");
  const located = Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  return {
    country,
    region: name("cf-region"),
    city: name("cf-ipcity"),
    lat: located ? lat : null,
    lon: located ? lon : null,
  };
}

export async function track(c: Context, kind: EventKind, resourceId: string, action: string) {
  await db
    .insert(schema.events)
    .values({
      kind,
      resourceId,
      action,
      ip: clientIp(c),
      userAgent: c.req.header("user-agent") ?? null,
      referer: c.req.header("referer") ?? null,
      ...visitorLocation(c),
    })
    .run();
}

// Only trust a configured proxy that overwrites the selected header.
export function trustedClient(c: Context) {
  const peer = c.env?.requestIP?.(c.req.raw)?.address;
  const forwarded = c.req.header(
    process.env.PLAN_PROXY_HEADER === "cf-connecting-ip" ? "cf-connecting-ip" : "x-real-ip",
  );
  if (peer && peer === process.env.PLAN_TRUSTED_PROXY && forwarded && isIP(forwarded))
    return forwarded;
  return peer ?? "unknown";
}
