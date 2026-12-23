(async () => {
  const button = document.getElementById("push-toggle");
  const status = document.getElementById("push-status");
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) {
    status.textContent =
      "Push unavailable here. On iPhone, add ShareIt to your Home Screen and open it there.";
    button.remove();
    return;
  }

  async function save(subscription, enabled) {
    const response = await fetch("/admin/inbox/push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: subscription.endpoint, enabled }),
      redirect: "error",
    });
    if (!response.ok) throw new Error();
  }

  try {
    await navigator.serviceWorker.register("/admin/inbox-worker.js");
    const { pushManager } = await navigator.serviceWorker.ready;
    let subscription = await pushManager.getSubscription();
    function render() {
      button.disabled = false;
      button.textContent = subscription ? "Disable notifications" : "Enable notifications";
      if (subscription)
        status.textContent =
          "This device gets an alert for each new inbox file, even after sign-out.";
      else if (Notification.permission === "denied") {
        status.textContent =
          "Allow notifications for ShareIt in your device or browser settings, then reload.";
        button.disabled = true;
      } else status.textContent = "Get an alert on this device when someone sends you a file.";
    }
    if (subscription) await save(subscription, true);
    render();
    button.onclick = async () => {
      button.disabled = true;
      try {
        if (subscription) {
          await save(subscription, false);
          await subscription.unsubscribe();
          subscription = null;
        } else if ((await Notification.requestPermission()) === "granted") {
          const next = await pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: button.dataset.key,
          });
          try {
            await save(next, true);
            subscription = next;
          } catch (error) {
            await next.unsubscribe();
            throw error;
          }
        }
        render();
      } catch {
        render();
        status.textContent = "Couldn’t update notifications. Reload and try again.";
      }
    };
  } catch {
    status.textContent = "Couldn’t check notifications. Reload to try again.";
  }
})();
