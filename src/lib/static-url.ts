/* Cloudflare caches /static for hours; a content hash in the URL makes each deploy's asset a new
   URL. Hashed once at startup — the deploy builds public/ before restarting. */
export async function staticUrl(name: string): Promise<string> {
  const file = Bun.file(new URL(`../../public/${name}`, import.meta.url));
  const v = (await file.exists()) ? Bun.hash(await file.arrayBuffer()).toString(36) : "dev";
  return `/static/${name}?v=${v}`;
}
