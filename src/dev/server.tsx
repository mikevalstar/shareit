// Only bun dev loads this entry point. Production starts src/index.tsx directly.
import { Hono } from "hono";
import app from "@/index";
import { Button } from "@/components/button";
import { createSession } from "@/lib/auth";
import { Login } from "@/views/pages/login";
import { destination, ticket, worktreeAccess } from "./preview";

const access = worktreeAccess();
const dev = new Hono();
if (access) {
  dev.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "same-origin");
    c.header("X-Frame-Options", "DENY");
    await next();
  });

  dev.get("/login", (c) =>
    c.html(
      <Login>
        <form class="mt-4" method="post" action="/dev/login">
          <input type="hidden" name="ticket" value={ticket(access.secret, "/admin")} />
          <Button type="submit" variant="ghost" full>
            Sign in to development environment
          </Button>
        </form>
      </Login>,
    ),
  );

  // Keep the ticket out of request URLs and remove it from browser history.
  dev.get("/dev/preview", (c) =>
    c.html(`<!doctype html><title>Opening Shareit</title>
    <form method="post" action="/dev/login"><input type="hidden" name="ticket"></form>
    <script>
      const form = document.forms[0];
      form.elements.ticket.value = location.hash.slice(1);
      history.replaceState(null, "", location.pathname);
      form.submit();
    </script>`),
  );

  dev.post("/dev/login", async (c) => {
    if (c.req.header("origin") !== access.origin) return c.notFound();
    const { ticket } = await c.req.parseBody();
    const path = typeof ticket === "string" && destination(access.secret, ticket);
    if (!path) return c.html('Invalid or expired preview. <a href="/login">Sign in again</a>', 403);
    await createSession(c);
    return c.redirect(path, 303);
  });
}

export default {
  ...app,
  fetch(req: Request, server: Bun.Server<unknown>) {
    const url = new URL(req.url);
    if (
      access &&
      ((url.pathname === "/login" && req.method === "GET") || url.pathname.startsWith("/dev/"))
    ) {
      const local =
        server.requestIP(req)?.address === "127.0.0.1" &&
        url.origin === access.origin &&
        req.headers.get("host") === url.host &&
        ![...req.headers.keys()].some((key) =>
          /^(forwarded$|x-forwarded-|x-real-ip$|cf-connecting-ip$)/i.test(key),
        );
      if (local) return dev.fetch(req);
    }
    return app.fetch(req, server);
  },
};
