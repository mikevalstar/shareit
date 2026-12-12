import type { FC } from "hono/jsx";
import { FileCode2, WrapText } from "lucide-static";
import { codeToHtml } from "shiki";
import { ClipboardScript } from "@/components/clipboard-script";

import { CopyIcon, Icon } from "@/components/icons";
import { ShareMasthead } from "@/components/share-masthead";

import { fullUrl } from "@/lib/config";
import { escapeHtml, formatNumber } from "@/lib/format";
import { Layout } from "@/views/layout";

const SHIKI_LANGS = new Set([
  "bash",
  "c",
  "cpp",
  "csharp",
  "css",
  "diff",
  "dockerfile",
  "go",
  "graphql",
  "html",
  "java",
  "javascript",
  "js",
  "json",
  "jsx",
  "kotlin",
  "lua",
  "markdown",
  "md",
  "php",
  "python",
  "py",
  "ruby",
  "rust",
  "scala",
  "shell",
  "sh",
  "sql",
  "swift",
  "toml",
  "tsx",
  "typescript",
  "ts",
  "vue",
  "xml",
  "yaml",
  "yml",
  "zsh",
]);

async function highlight(code: string, language: string | null): Promise<string> {
  const lang = language && SHIKI_LANGS.has(language.toLowerCase()) ? language.toLowerCase() : "txt";
  try {
    return await codeToHtml(code, { lang, theme: "github-dark-default" });
  } catch {
    return `<pre><code>${escapeHtml(code)}</code></pre>`;
  }
}

// Keep line numbers outside the selectable text. Copy always uses the original source.
const SHIKI_WRAPPER =
  "[&_pre]:overflow-x-auto [&_pre]:bg-transparent! [&_pre]:p-4 sm:[&_pre]:p-6 [&_pre]:font-mono [&_pre]:text-[13px] sm:[&_pre]:text-sm [&_pre]:leading-[1.85] [&_code]:[font-family:inherit] [&_code]:[counter-reset:line] [&_.line]:[counter-increment:line] [&_.line]:before:mr-5 [&_.line]:before:inline-block [&_.line]:before:w-[3ch] [&_.line]:before:text-right [&_.line]:before:select-none [&_.line]:before:text-[#889bbc] [&_.line]:before:content-[counter(line)] data-[wrap]:[&_pre]:whitespace-pre-wrap data-[wrap]:[&_pre]:[overflow-wrap:anywhere]";

export const SnippetView: FC<{
  title: string | null;
  description: string | null;
  slug: string;
  views: number;
  authed: boolean;
  renderedFiles: { filename: string; language: string | null; html: string; raw: string }[];
}> = ({ title, description, slug, views, authed, renderedFiles }) => {
  const url = fullUrl("snippet", slug);
  const heading = title || "Untitled snippet";
  const files = renderedFiles.length;
  return (
    <Layout
      title={heading}
      authed={authed}
      active="snippets"
      fullBleed
      og={{
        url,
        title: heading,
        description:
          description ||
          renderedFiles
            .map((f) => f.filename)
            .join(" · ")
            .slice(0, 300),
        image: `${url}/og.png`,
      }}
    >
      <div class="min-h-svh bg-[#071938] text-white [&_:focus-visible]:outline-teal-200">
        <ShareMasthead
          scene="night"
          title={heading}
          kicker="Code snippet"
          url={url}
          authed={authed}
        >
          <p class="mt-2.5 text-sm font-medium text-blue-100 sm:text-base">
            {files} {files === 1 ? "file" : "files"} · {formatNumber(views)}{" "}
            {views === 1 ? "view" : "views"}
          </p>
        </ShareMasthead>
        <div class="mx-auto max-w-[74rem] space-y-6 px-3 py-6 sm:px-8 sm:py-10">
          {description && (
            <p class="mx-auto max-w-2xl whitespace-pre-wrap text-center text-lg leading-relaxed text-blue-100">
              {description}
            </p>
          )}
          {renderedFiles.map((f, i) => (
            <section class="overflow-hidden rounded-2xl border border-white/15 bg-[#0b172c] shadow-xl shadow-black/10">
              <header class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-white/10 bg-[#142848] px-4 py-2.5 sm:px-6">
                <h2 class="flex min-w-0 flex-wrap items-center gap-2.5 font-mono text-sm">
                  <Icon svg={FileCode2} size={18} class="text-teal-200" />
                  <span>{f.filename}</span>
                  {f.language && (
                    <span class="rounded-md bg-white/10 px-2 py-1 text-xs text-blue-100">
                      {f.language}
                    </span>
                  )}
                </h2>
                <div class="ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    class="grid size-10 cursor-pointer place-items-center rounded-lg text-blue-100 hover:bg-white/10 aria-pressed:bg-white/15 aria-pressed:text-teal-200"
                    title="Wrap lines"
                    aria-label="Wrap lines"
                    aria-pressed="false"
                    onclick="this.setAttribute('aria-pressed',String(this.closest('header').nextElementSibling.toggleAttribute('data-wrap')))"
                  >
                    <Icon svg={WrapText} size={18} />
                  </button>
                  <button
                    type="button"
                    class="copy-btn inline-flex size-10 justify-center sm:w-auto cursor-pointer items-center gap-2 rounded-full border border-white/25 sm:px-4 text-sm font-semibold hover:bg-white/10"
                    data-clipboard-target={`#snippet-raw-${i}`}
                    aria-label={`Copy ${f.filename}`}
                  >
                    <CopyIcon /> <span class="hidden sm:inline">Copy</span>
                  </button>
                </div>
              </header>
              <div class={SHIKI_WRAPPER} dangerouslySetInnerHTML={{ __html: f.html }} />
              <textarea hidden id={`snippet-raw-${i}`} readonly>
                {`\n${f.raw}`}
              </textarea>
            </section>
          ))}
        </div>
      </div>
      <ClipboardScript />
    </Layout>
  );
};

export async function renderSnippetFiles(
  files: { filename: string; language: string | null; content: string }[],
) {
  return Promise.all(
    files.map(async (f) => ({
      filename: f.filename,
      language: f.language,
      html: await highlight(f.content, f.language),
      raw: f.content,
    })),
  );
}
