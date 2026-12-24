/* One-off: locate events recorded before Cloudflare's location headers were on, using DB-IP City
   Lite (CC BY 4.0, credited on /admin/visitors). Only fills events that have an IP and no country. */
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { type CityResponse, Reader } from "mmdb-lib";
import { db, schema } from "@/db";
import { countryCode } from "@/lib/track";

const { events } = schema;
const month = new Date().toISOString().slice(0, 7);
const url = `https://download.db-ip.com/free/dbip-city-lite-${month}.mmdb.gz`;

const pending = await db
  .select({ id: events.id, ip: events.ip })
  .from(events)
  .where(and(isNotNull(events.ip), isNull(events.country)))
  .all();
if (pending.length === 0) {
  console.log("No events need a location.");
  process.exit();
}

console.log(`Downloading ${url}`);
const response = await fetch(url);
if (!response.ok) throw new Error(`DB-IP returned HTTP ${response.status}`);
const reader = new Reader<CityResponse>(
  Buffer.from(Bun.gunzipSync(new Uint8Array(await response.arrayBuffer()))),
);

function locate(ip: string) {
  let found: CityResponse | null;
  try {
    found = reader.get(ip);
  } catch {
    return null; // The forwarded header is free text, so old rows can hold a malformed address.
  }
  const country = countryCode(found?.country?.iso_code);
  if (!found || !country) return null;
  return {
    country,
    region: found.subdivisions?.[0]?.names.en ?? null,
    // DB-IP appends districts, as in "Toronto (Old Toronto)". Cloudflare doesn't.
    city: found.city?.names.en.replace(/\s*\(.*\)$/, "") || null,
    lat: found.location?.latitude ?? null,
    lon: found.location?.longitude ?? null,
  };
}

const locations = new Map<string, ReturnType<typeof locate>>();
let filled = 0;
await db.transaction(async (tx) => {
  for (const { id, ip } of pending) {
    const location = locations.getOrInsertComputed(ip!, locate);
    if (!location) continue;
    await tx.update(events).set(location).where(eq(events.id, id)).run();
    filled++;
  }
});
console.log(`Located ${filled} of ${pending.length} events from ${locations.size} addresses.`);
