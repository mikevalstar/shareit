import type { FC } from "hono/jsx";
import { ArrowRight } from "lucide-static";
import { Brand, Flight } from "@/components/brand-mark";
import { ArrowUpRightIcon, Icon } from "@/components/icons";
import { Layout } from "@/views/layout";

export const Home: FC<{ authed: boolean }> = ({ authed }) => (
  <Layout title="Home" scenic installable authed={authed} active="home">
    {!authed && (
      <header class="mt-[env(safe-area-inset-top)] flex items-center justify-between py-6 sm:py-8 short:py-3">
        <Brand />
        <a
          href="/login"
          class="inline-flex items-center gap-2 rounded-full border border-text/25 px-5 py-2.5 text-sm font-semibold hover:border-primary hover:text-primary"
        >
          Sign in <ArrowUpRightIcon size={16} />
        </a>
      </header>
    )}
    <section class="relative mx-auto flex w-full flex-col items-center pt-[clamp(4rem,13svh,12rem)] pb-[32svh] compact:pt-12 compact:pb-[28svh] short:pt-4 short:pb-[26svh] text-center">
      <h1 class="relative font-display text-[clamp(4rem,19vw,5.5rem)] sm:text-[clamp(4.4rem,9.3vw,8.75rem)] short:text-[min(10vw,4rem)] font-[470] leading-[.93] tracking-[-.025em] [word-spacing:.05em]">
        <Flight class="-right-7 bottom-[97%] w-28 sm:-right-8 sm:w-[24%] compact:max-w-28 short:hidden" />
        Special <em class="block font-[430] text-primary sm:inline short:inline">delivery.</em>
      </h1>
      <p class="mt-6 text-balance max-w-[24ch] text-lg leading-snug tracking-[-.02em] text-text-muted sm:max-w-none sm:text-xl short:mt-3 short:max-w-none short:text-base">
        {authed
          ? "Manage your shares or create a new link."
          : "Send a file straight to Mike’s private inbox."}
      </p>
      <div class="mt-8 short:mt-4 flex flex-wrap justify-center gap-3">
        <a
          href={authed ? "/admin" : "/inbox"}
          class="inline-flex items-center gap-4 rounded-full bg-primary px-7 py-4 short:py-3 font-semibold text-white shadow-md shadow-primary/15 hover:bg-primary-hover"
        >
          {authed ? "Open dashboard" : "Send a file"} <Icon svg={ArrowRight} size={20} />
        </a>
        {authed && (
          <a
            class="inline-flex items-center rounded-full border border-text/25 px-6 py-3 font-semibold hover:text-primary"
            href="/admin/links"
          >
            New link
          </a>
        )}
      </div>
    </section>
  </Layout>
);
