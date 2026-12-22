import { asc } from "drizzle-orm";
import { Hono } from "hono";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { clientIp } from "@/lib/track";
import { loadVisitors, visitorFilters } from "@/lib/visitors";
import { Visitors } from "@/views/pages";

export const visitorsAdmin = new Hono();
visitorsAdmin.use("/visitors", requireAuth);

visitorsAdmin.get("/visitors", (c) => {
  c.header("Cache-Control", "private, no-store");
  const filters = visitorFilters.parse(c.req.query());
  const now = new Date();
  const { kind, resource, label } = schema.searchItems;
  const shares = db
    .select({ kind, resource, label })
    .from(schema.searchItems)
    .orderBy(asc(kind), asc(label))
    .all();
  return c.html(
    <Visitors
      {...loadVisitors(filters, clientIp(c), now)}
      filters={filters}
      shares={shares}
      now={now}
    />,
  );
});
