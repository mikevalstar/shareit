import { eq, like } from "drizzle-orm";
import { generateVAPIDKeys, getVapidHeaders, type VapidKeys } from "web-push";
import { db, schema } from "@/db";
import { siteUrl } from "./config";

const { settings } = schema;
const prefix = "inbox-push:";

export function pushKeys(): VapidKeys {
  const key = "inbox-vapid";
  const saved = db.select().from(settings).where(eq(settings.key, key)).get();
  if (saved) return JSON.parse(saved.value);
  const keys = generateVAPIDKeys();
  db.insert(settings)
    .values({ key, value: JSON.stringify(keys) })
    .run();
  return keys;
}

export function setInboxPush(endpoint: string, enabled: boolean) {
  const key = prefix + endpoint;
  if (enabled) db.insert(settings).values({ key, value: endpoint }).onConflictDoNothing().run();
  else db.delete(settings).where(eq(settings.key, key)).run();
}

export async function notifyInbox() {
  const devices = db
    .select()
    .from(settings)
    .where(like(settings.key, prefix + "%"))
    .all();
  if (!devices.length) return;
  const { publicKey, privateKey } = pushKeys();
  const subject = siteUrl.startsWith("https://") ? siteUrl : "mailto:admin@localhost";
  await Promise.all(
    devices.map(async ({ value: endpoint }) => {
      try {
        // Empty pushes carry no inbox data. The worker supplies the entire notification.
        const headers = getVapidHeaders(
          new URL(endpoint).origin,
          subject,
          publicKey,
          privateKey,
          "aes128gcm",
        );
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { ...headers, TTL: "86400" },
          redirect: "error",
          signal: AbortSignal.timeout(10000),
        });
        if (response.status === 404 || response.status === 410) setInboxPush(endpoint, false);
        else if (!response.ok) console.warn("Inbox push rejected", response.status);
      } catch {
        console.warn("Inbox push failed");
      }
    }),
  );
}
