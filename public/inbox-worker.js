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
  event.waitUntil(self.clients.openWindow("/admin/inbox"));
});
