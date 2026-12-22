import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import * as schema from "./schema";

const dbPath = process.env.DB_PATH ?? "./data/shareit.db";
mkdirSync(dirname(dbPath), { recursive: true });
const sqlite = new Database(dbPath, { create: true });
// Deploys migrate while the app runs: wait for the other writer instead of failing the request.
sqlite.exec("PRAGMA busy_timeout = 5000");
sqlite.exec("PRAGMA journal_mode = WAL");
sqlite.exec("PRAGMA foreign_keys = ON");

export const db = drizzle(sqlite, { schema });
export { schema };
