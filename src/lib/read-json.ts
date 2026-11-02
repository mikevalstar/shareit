import type { Context } from "hono";
import type { z } from "zod";

/* Parses and validates a JSON body for the share API; errors name the offending field. */
export async function readJson<T extends z.ZodType>(c: Context, schema: T) {
  const body: unknown = await c.req.json().catch(() => undefined);
  if (body === undefined) return { error: "Body must be JSON" } as const;
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: `${issue?.path.join(".") || "body"}: ${issue?.message}` } as const;
  }
  return { data: parsed.data as z.output<T> } as const;
}
