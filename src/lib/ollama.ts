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
  image?: string,
) {
  const { url, textModel, imageModel } = ollamaConfig();
  const res = await fetch(new URL("/api/generate", url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(image ? 300_000 : 60_000)]),
    body: JSON.stringify({
      model: image ? imageModel : textModel,
      images: image ? [image] : undefined,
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
  });
  if (!res.ok) throw new Error("Ollama unavailable");
  const result = z.object({ response: z.string() }).parse(await res.json());
  return draft.parse(JSON.parse(result.response));
}

function ollamaConfig() {
  const textModel = process.env.OLLAMA_LINK_MODEL || "qwen3.5:2b";
  return {
    url: process.env.OLLAMA_URL || "http://127.0.0.1:11434",
    textModel,
    imageModel: process.env.OLLAMA_IMAGE_MODEL || textModel,
  };
}

const modelList = z.object({ models: z.array(z.object({ name: z.string() })) });

export async function ollamaStatus() {
  const { url, textModel, imageModel } = ollamaConfig();
  const signal = AbortSignal.timeout(2500);
  async function read<T>(path: string, schema: z.ZodType<T>) {
    try {
      const response = await fetch(new URL(path, url), { signal, redirect: "error" });
      if (response.ok) return schema.parse(await response.json());
    } catch {
      // A missing endpoint should not hide the other status details.
    }
  }
  const [version, installed, loaded] = await Promise.all([
    read("/api/version", z.object({ version: z.string() })),
    read("/api/tags", modelList),
    read("/api/ps", modelList),
  ]);
  return {
    origin: URL.parse(url)?.origin ?? "Invalid OLLAMA_URL",
    textModel,
    imageModel,
    version: version?.version,
    installed: installed?.models.map((m) => m.name),
    loaded: loaded?.models.map((m) => m.name),
  };
}
