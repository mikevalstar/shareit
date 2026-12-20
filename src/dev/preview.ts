import { createHmac, timingSafeEqual } from "node:crypto";
import { statSync } from "node:fs";

export function worktreeAccess() {
  const { NODE_ENV, SHAREIT_WORKTREE, WORKTREE_PASSWORD, PORT, PUBLIC_URL, DB_PATH } = process.env;
  if (
    NODE_ENV !== "development" ||
    SHAREIT_WORKTREE !== "1" ||
    !WORKTREE_PASSWORD ||
    DB_PATH !== "./data/worktree.db" ||
    !PORT ||
    !/^\d+$/.test(PORT) ||
    PUBLIC_URL !== `http://127.0.0.1:${PORT}` ||
    !statSync(".git", { throwIfNoEntry: false })?.isFile()
  )
    return null;
  return { origin: PUBLIC_URL, secret: WORKTREE_PASSWORD };
}

function adminPath(path: string) {
  if (!/^\/admin(?:\/[a-zA-Z0-9_-]+)*\/?(?:\?[^#\s\\]*)?$/.test(path)) {
    throw new Error("Expected a local /admin path");
  }
  return path;
}

function signature(secret: string, payload: string) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function ticket(secret: string, path: string, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify([now + 15 * 60_000, adminPath(path)])).toString(
    "base64url",
  );
  return payload + "." + signature(secret, payload);
}

export function destination(secret: string, token: string) {
  const [payload, mac, ...extra] = token.split(".");
  if (!payload || !mac || extra.length) return null;
  const expected = Buffer.from(signature(secret, payload));
  const received = Buffer.from(mac);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  const [expires, path] = JSON.parse(Buffer.from(payload, "base64url").toString());
  return expires > Date.now() ? adminPath(path) : null;
}
