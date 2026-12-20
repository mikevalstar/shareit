import { writeFile } from "node:fs/promises";
import argon2 from "argon2";

const gitDir = (await Bun.$`git rev-parse --git-dir`.quiet()).text().trim();
const commonDir = (await Bun.$`git rev-parse --git-common-dir`.quiet()).text().trim();
if (gitDir === commonDir || process.env.NODE_ENV === "production") {
  throw new Error("Run setup in a linked development worktree only.");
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
`,
    { flag: "wx", mode: 0o600 },
  );
} else if (!(await env.text()).startsWith("SHAREIT_WORKTREE=1\n")) {
  throw new Error("Existing .env is not managed by worktree setup. Leaving it untouched.");
}

// Start a new Bun process so the generated .env is loaded before opening SQLite.
await Bun.$`bun run db:seed`;
await Bun.$`bun run build`;
