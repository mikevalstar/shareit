import { writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import argon2 from "argon2";

const gitDir = (await Bun.$`git rev-parse --git-dir`.quiet()).text().trim();
const commonDir = (await Bun.$`git rev-parse --git-common-dir`.quiet()).text().trim();
if (gitDir === commonDir || process.env.NODE_ENV === "production") {
  throw new Error("Run setup in a linked development worktree only.");
}

// Take only the shared test credentials from the main checkout, and only if both are shareit-test.
async function sharedTestData() {
  const main = Bun.file(join(dirname(resolve(commonDir)), ".env"));
  if (!(await main.exists())) return "";
  const lines = (await main.text()).split(/\r?\n/);
  const names = [
    "TURSO_DB_URL",
    "TURSO_DB_TOKEN",
    "R2_BUCKET",
    "R2_ENDPOINT",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
  ];
  const values = names.flatMap((name) => lines.findLast((l) => l.startsWith(name + "=")) ?? []);
  if (
    values.length !== names.length ||
    !/^TURSO_DB_URL=["']?(turso|libsql|https):\/\/shareit-test-/.test(values[0]!) ||
    !/^R2_BUCKET=(["']?)shareit-test\1\s*$/.test(values[2]!)
  )
    return "";
  return `
# Shared test data. Delete from here down and rerun setup to use local SQLite and disk.
STORAGE_BACKEND=r2
${values.join("\n")}
`;
}

const env = Bun.file(".env");
if (!(await env.exists())) {
  const listener = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data() {} },
  });
  const port = listener.port;
  listener.stop();
  const password = crypto.randomUUID();
  const hash = (await argon2.hash(password)).replaceAll("$", "\\$");
  const shared = await sharedTestData();
  console.log(shared ? "Using shared shareit-test data." : "Using local SQLite and disk.");
  await writeFile(
    ".env",
    `SHAREIT_WORKTREE=1
NODE_ENV=development
PORT=${port}
PUBLIC_URL=http://127.0.0.1:${port}
DB_PATH=./data/worktree.db
UPLOAD_DIR=./uploads
INBOX_DIR=./uploads/inbox
WORKTREE_PASSWORD=${password}
ADMIN_PASSWORD_HASH=${hash}
AUTO_TAGS=off
LINK_SCREENSHOTS=off
${shared}`,
    { flag: "wx", mode: 0o600 },
  );
} else if (!(await env.text()).startsWith("SHAREIT_WORKTREE=1\n")) {
  throw new Error("Existing .env is not managed by worktree setup. Leaving it untouched.");
}

// Start a new Bun process so the generated .env is loaded before opening the database.
await Bun.$`bun run db:seed`;
await Bun.$`bun run build`;
