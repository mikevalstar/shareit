import { migrate } from "drizzle-orm/libsql/migrator";
import { db, isTurso } from "@/db";
import { migrateTurso } from "@/db/migrate-turso";

if (isTurso) await migrateTurso(db.$client);
else await migrate(db, { migrationsFolder: "./drizzle" });
console.log("migrations applied");
