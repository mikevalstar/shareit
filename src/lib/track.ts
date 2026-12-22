import { isIP } from "node:net";
import type { Context } from "hono";
import { db, schema } from "@/db";
import type { EventKind } from "./analytics";

const clientIp = (c: Context) =>
  c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? c.req.header("x-real-ip") ?? null;

export function track(c: Context, kind: EventKind, resourceId: string, action: string) {
  const ip = clientIp(c);
  db.insert(schema.events)
    .values({
      kind,
      resourceId,
      action,
      ip,
      userAgent: c.req.header("user-agent") ?? null,
      referer: c.req.header("referer") ?? null,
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
