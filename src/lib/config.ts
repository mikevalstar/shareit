export const siteUrl = (
  process.env.PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 3000}`
).replace(/\/$/, "");

export function fullUrl(kind: string, slug: string): string {
  if (kind === "shortlink") return `${siteUrl}/${slug}`;
  if (kind === "site") return `${siteUrl}/sites/${slug}/`;
  if (kind === "video") return `${siteUrl}/v/${slug}`;
  if (kind === "file") return `${siteUrl}/f/${slug}`;
  if (kind === "plan") return `${siteUrl}/p/${slug}.html`;
  if (kind === "poll") return `${siteUrl}/poll/${slug}`;
  if (kind === "album") return `${siteUrl}/a/${slug}`;
  return `${siteUrl}/s/${slug}`;
}

// Browsers share cookies across ports on the same host.
export function cookieName(name: string) {
  return process.env.SHAREIT_WORKTREE === "1" ? `${name}_${process.env.PORT}` : name;
}
