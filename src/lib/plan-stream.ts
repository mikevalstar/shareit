import { onPlanChange } from "./plan-data";

const streams = new Map<string, Set<() => void>>();
let count = 0;

export function revokeStreams(planId: string) {
  for (const close of streams.get(planId) ?? []) close();
}

export function planStream(planId: string, expiry: number, signal: AbortSignal) {
  const active = streams.get(planId) ?? new Set<() => void>();
  if (count >= 512 || active.size >= 64) return null;
  streams.set(planId, active);
  let close: () => void;
  let cancelled = false;
  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        const encoder = new TextEncoder();
        const send = (data: string) => {
          // Drop slow subscribers instead of accumulating an unbounded queue.
          if (Date.now() >= expiry || !controller.desiredSize) return close();
          controller.enqueue(encoder.encode(data));
        };
        const ping = () => send(": ping\n\n");
        const interval = setInterval(ping, 20_000);
        const timeout = setTimeout(() => close(), expiry - Date.now());
        const off = onPlanChange(planId, (path) => send(`event: change\ndata: ${path}\n\n`));
        close = () => {
          if (!active.delete(close)) return;
          count--;
          if (!active.size) streams.delete(planId);
          clearTimeout(timeout);
          clearInterval(interval);
          signal.removeEventListener("abort", close);
          off();
          if (!cancelled) controller.close();
        };
        active.add(close);
        count++;
        if (signal.aborted) return close();
        signal.addEventListener("abort", close, { once: true });
        ping();
      },
      cancel() {
        cancelled = true;
        close();
      },
    },
    { highWaterMark: 32 },
  );
}

export function revokeAllStreams() {
  for (const id of streams.keys()) revokeStreams(id);
}
