// Apply tap handling changes even while the installed app stays open.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("ShareIt", {
      body: "A new file arrived in your inbox.",
      icon: "/static/icon-192.png",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openInbox());
});

async function openInbox() {
  const inbox = new URL("/admin/inbox", self.location.origin).href;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // iOS can resume the installed app without following the URL passed to openWindow.
  const existing = windows.find(
    (client) =>
      client.frameType === "top-level" && /^\/admin(?:\/|$)/.test(new URL(client.url).pathname),
  );
  if (existing) {
    try {
      // A resumed window may already be visible even if focus rejects.
      await existing.focus().catch(() => {});
      if (await existing.navigate(inbox)) return;
    } catch {
      // The dashboard at /admin is outside the worker's /admin/ scope.
      if (await self.clients.get(existing.id)) {
        existing.postMessage("open-inbox");
        return;
      }
    }
  }
  return self.clients.openWindow(inbox);
}
