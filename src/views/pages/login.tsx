import type { FC, PropsWithChildren } from "hono/jsx";
import { ArrowRight } from "lucide-static";
import { Brand } from "@/components/brand-mark";
import { Button } from "@/components/button";
import { FormError } from "@/components/form-page";
import { Icon } from "@/components/icons";
import { Input } from "@/components/input";
import { Label } from "@/components/label";
import { Layout } from "@/views/layout";

export const Login: FC<PropsWithChildren<{ error?: string }>> = ({ error, children }) => (
  <Layout title="Sign in" scenic installable>
    <div class="mx-auto my-auto w-full max-w-[26rem] pt-[max(2rem,env(safe-area-inset-top))] pb-[16svh]">
      <div class="mb-7 flex justify-center">
        <Brand />
      </div>
      <form
        method="post"
        action="/login"
        class="space-y-6 rounded-3xl border border-text/10 bg-white p-6 shadow-xl shadow-text/10 sm:p-9"
      >
        <h1 class="text-center font-display text-[2.55rem] leading-tight tracking-[-.05em]">
          Welcome <em class="text-primary">back.</em>
        </h1>
        <div>
          <Label for="password">Password</Label>
          <Input
            id="password"
            type="password"
            name="password"
            autocomplete="current-password"
            placeholder="Enter your password"
            autofocus
            required
          />
        </div>
        {error && <FormError>{error}</FormError>}
        <Button type="submit" full>
          Sign in <Icon svg={ArrowRight} size={18} />
        </Button>
      </form>
      {children}
    </div>
  </Layout>
);
