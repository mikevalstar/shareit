/* Fixed windows kept in memory, like the plan limits: assumes a single Bun process. */
export function rateLimit(max: number, windowMs: number) {
  const hits = new Map<string, number>();
  setInterval(() => hits.clear(), windowMs).unref();
  return {
    /* Counts one attempt; false once the window's budget is spent. */
    take(key: string) {
      const count = hits.get(key) ?? 0;
      if (count >= max) return false;
      hits.set(key, count + 1);
      return true;
    },
    reset(key: string) {
      hits.delete(key);
    },
  };
}
