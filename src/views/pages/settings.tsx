import type { FC } from "hono/jsx";
import { Tags } from "lucide-static";
import { Button } from "@/components/button";
import { ClipboardScript } from "@/components/clipboard-script";
import { IconButton } from "@/components/icon-button";
import { CopyIcon, EyeIcon, EyeOffIcon, Icon, RotateIcon } from "@/components/icons";
import { Input } from "@/components/input";
import { LinkButton } from "@/components/link-button";
import { PageHero } from "@/components/page-hero";
import { CreateBar } from "@/components/share-list";
import { pushKeys } from "@/lib/inbox-push";
import { siteUrl } from "@/lib/config";
import type { ollamaStatus } from "@/lib/ollama";
import { staticUrl } from "@/lib/static-url";
import { Layout } from "@/views/layout";

const skillUrl = `${siteUrl}/skills/shareit/SKILL.md`;
const skillTools = [
  ["Codex", ".agents"],
  ["Claude Code", ".claude"],
  ["Grok Build", ".agents"],
  ["Antigravity", ".gemini/config"],
  ["GitHub Copilot", ".copilot"],
] as const;
const PUSH_WORKER = await staticUrl("inbox-worker.js", "/admin");
const PUSH_SCRIPT = await staticUrl("inbox-push.js");
const STATUS_SCRIPT = await staticUrl("ollama-status.js");

export const Settings: FC<{
  shareKey: string;
  queue: { pending: number; failed: number };
}> = async ({ shareKey, queue }) => (
  <Layout title="Settings" authed active="settings">
    <PageHero
      title="Settings"
      cta={
        <LinkButton href="/admin/tags" variant="ghost">
          <Icon svg={Tags} /> Manage tags
        </LinkButton>
      }
    />
    <CreateBar>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-lg font-semibold">Inbox notifications</h2>
          <p class="mt-1 text-sm text-text-muted" id="push-status" role="status">
            Get an alert on this device when someone sends you a file.
          </p>
        </div>
        <Button
          id="push-toggle"
          size="sm"
          disabled
          data-worker={PUSH_WORKER}
          data-key={(await pushKeys()).publicKey}
        >
          Enable notifications
        </Button>
      </div>
      <script src={PUSH_SCRIPT} defer />
    </CreateBar>
    <CreateBar>
      <div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div class="min-w-0">
          <div class="mb-1.5 text-sm font-semibold text-(--color-text)">Share key</div>
          <div class="flex items-center gap-2">
            <Input
              id="share-key"
              type="password"
              value={shareKey}
              readonly
              autocomplete="off"
              spellcheck="false"
              class="min-w-0 font-mono"
              aria-label="Share key"
            />
            {/* Hidden by default so the page can be screenshotted without leaking the key. */}
            <IconButton
              type="button"
              class="group h-10 w-10 shrink-0"
              aria-pressed="false"
              title="Show or hide share key"
              aria-label="Show share key"
              onclick="const i=document.getElementById('share-key');const show=i.type==='password';i.type=show?'text':'password';this.setAttribute('aria-pressed',String(show))"
            >
              <span class="flex group-aria-pressed:hidden">
                <EyeIcon />
              </span>
              <span class="hidden group-aria-pressed:flex">
                <EyeOffIcon />
              </span>
            </IconButton>
            <IconButton
              type="button"
              class="copy-btn h-10 w-10 shrink-0"
              data-clipboard-text={shareKey}
              title="Copy share key"
              aria-label="Copy share key"
            >
              <CopyIcon />
            </IconButton>
          </div>
          <p class="mt-2 text-[13px] text-(--color-text-soft)">
            Set <code class="font-mono text-code-inline-text">SHAREIT_KEY</code> in your agent’s
            environment. Send it in the{" "}
            <code class="font-mono text-code-inline-text">X-Share-Key</code> header for all sharing
            APIs.{" "}
            <a class="text-primary underline underline-offset-2" href="/llms.txt">
              API guide
            </a>
          </p>
        </div>
        <form
          method="post"
          action="/admin/settings/key/regenerate"
          onsubmit="return confirm('Regenerate the share key? All API clients using the current key will stop working.')"
        >
          <Button type="submit" variant="ghost">
            <RotateIcon /> Regenerate
          </Button>
        </form>
      </div>
    </CreateBar>
    <CreateBar>
      <h2 class="text-lg font-semibold">ShareIt agent skill</h2>
      <p class="mt-2 text-sm">
        The skill tells your agent to read the latest{" "}
        <a class="text-primary underline underline-offset-2" href="/llms.txt">
          API guide
        </a>{" "}
        before using ShareIt. It contains no key. Set <code>SHAREIT_KEY</code> separately. Anyone
        with the key can list and download all plans, including password-protected ones.
      </p>
      <a
        class="mt-2 block break-all text-sm text-primary underline underline-offset-2"
        href={skillUrl}
        download="SKILL.md"
      >
        {skillUrl}
      </a>
      <fieldset class="mt-4 min-w-0">
        <legend class="text-sm font-semibold">Install for your user</legend>
        <div class="mt-2 flex flex-wrap gap-2">
          {skillTools.map(([name, directory], index) => {
            const path = `$HOME/${directory}/skills/shareit`;
            const command = `curl -fsS --create-dirs -o "${path}/SKILL.md" '${skillUrl}'`;
            return (
              <div class="contents">
                <input
                  class="peer sr-only"
                  type="radio"
                  name="skill-tool"
                  id={`skill-${index}`}
                  checked={index === 0}
                  value={name}
                />
                <label
                  for={`skill-${index}`}
                  class="cursor-pointer rounded-full border border-border px-3 py-1.5 text-sm hover:border-primary/50 peer-checked:border-primary peer-checked:bg-primary-light/40 peer-checked:text-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary"
                >
                  {name}
                </label>
                <div class="order-last hidden min-w-0 basis-full peer-checked:block">
                  <p class="mt-1 text-sm">
                    Run in a terminal to install or update ShareIt for {name}, then start a new
                    session.
                  </p>
                  <div class="mt-2 flex items-center gap-2">
                    <code class="min-w-0 break-all text-sm">{command}</code>
                    <IconButton
                      type="button"
                      class="copy-btn h-10 w-10 shrink-0"
                      data-clipboard-text={command}
                      title="Copy install command"
                      aria-label={`Copy install command for ${name}`}
                    >
                      <CopyIcon />
                    </IconButton>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </fieldset>
    </CreateBar>
    <CreateBar>
      <div class="flex items-center justify-between gap-3">
        <h2 class="text-lg font-semibold">Ollama</h2>
        <Button id="ollama-refresh" size="sm" variant="ghost">
          <RotateIcon /> Refresh
        </Button>
      </div>
      <div id="ollama-status" class="mt-3 text-sm" aria-live="polite">
        Checking Ollama…
      </div>
      <script src={STATUS_SCRIPT} defer />
    </CreateBar>
    <ClipboardScript />
    <CreateBar>
      <form
        method="post"
        action="/admin/settings/auto-tags"
        id="auto-tags"
        class="flex flex-wrap items-center gap-3"
      >
        <strong>Auto-tagging</strong>
        {process.env.AUTO_TAGS === "off" ? (
          <span>Disabled</span>
        ) : (
          <>
            <span class="text-sm text-text-muted">
              {queue.pending} queued · {queue.failed} failed
            </span>
            <Button
              size="sm"
              type="submit"
              name="action"
              value="backfill"
              variant="ghost"
              onclick="return confirm('Send metadata and album photo previews for eligible untagged shares to Ollama?')"
            >
              Tag untagged shares
            </Button>
            {queue.failed > 0 && (
              <Button size="sm" type="submit" name="action" value="retry">
                Retry failed
              </Button>
            )}
            <a href="/admin/settings#auto-tags" class="text-sm text-primary">
              Refresh
            </a>
          </>
        )}
      </form>
      <p class="mt-2 text-sm text-text-muted">
        Ollama selects existing tags using share metadata. For album photos, it also receives a
        preview with EXIF data removed. Manage the vocabulary in{" "}
        <a class="text-primary underline" href="/admin/tags">
          Tags
        </a>
        . Inbox and protected plans are excluded. Owner and agent tags survive regeneration.
      </p>
    </CreateBar>
  </Layout>
);

export const OllamaDetails: FC<{ status: Awaited<ReturnType<typeof ollamaStatus>> }> = ({
  status,
}) => {
  const { origin, version, installed, loaded, textModel, imageModel } = status;
  const online = !!(version || installed || loaded);
  const normalize = (name: string) => name.replace(/:latest$/, "");
  const available = installed && new Set(installed.map(normalize));
  const running = new Set(loaded?.map(normalize));
  const models = new Set([
    normalize(textModel),
    normalize(imageModel),
    ...(available ?? []),
    ...running,
  ]);
  function modelState(name: string) {
    if (running.has(name)) return "Loaded";
    if (!available) return "Unknown";
    return available.has(name) ? "Installed" : "Missing";
  }
  return (
    <>
      <div class="flex flex-wrap items-center gap-2 pb-3">
        <span class={online ? "font-semibold text-accent-teal" : "font-semibold text-accent-rose"}>
          {online ? "Connected" : "Unavailable"}
        </span>
        <span class="break-all text-text-muted">{origin}</span>
        {version && <span class="text-text-muted">v{version}</span>}
      </div>
      {!online && (
        <p class="mb-3 text-text-muted">Check that Ollama is running and OLLAMA_URL is correct.</p>
      )}
      <ul class="divide-y divide-border border-t border-border">
        {[...models].map((name) => {
          const roles = [
            normalize(textModel) === name && "Links and snippets",
            normalize(imageModel) === name && "Image descriptions",
          ].filter(Boolean);
          const state = modelState(name);
          return (
            <li class="flex items-center justify-between gap-3 py-3 last:pb-0">
              <div class="min-w-0">
                <code class="break-all">{name}</code>
                {roles.length > 0 && <p class="mt-1 text-text-muted">{roles.join(" · ")}</p>}
              </div>
              <span
                class={
                  state === "Missing"
                    ? "text-accent-rose"
                    : state === "Loaded"
                      ? "text-accent-teal"
                      : "text-text-muted"
                }
              >
                {state}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
};
