import { z } from "zod";

export const textDraft = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(1000),
});

export async function generateDraft<T extends z.ZodObject>(
  draft: T,
  system: string,
  metadata: unknown,
  signal: AbortSignal,
  regenerate = false,
  contextSize?: number,
) {
  const res = await fetch(
    new URL("/api/generate", process.env.OLLAMA_URL || "http://127.0.0.1:11434"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
      body: JSON.stringify({
        model: process.env.OLLAMA_LINK_MODEL || "qwen3.5:2b",
        stream: false,
        think: false,
        options: {
          temperature: regenerate ? 0.5 : 0,
          num_thread: 4,
          num_predict: 160,
          num_ctx: contextSize,
        },
        format: z.toJSONSchema(draft),
        system,
        prompt: JSON.stringify(metadata),
      }),
    },
  );
  if (!res.ok) throw new Error("Ollama unavailable");
  const result = z.object({ response: z.string() }).parse(await res.json());
  return draft.parse(JSON.parse(result.response));
}
