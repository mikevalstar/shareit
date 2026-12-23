if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) {
  const dialog = document.getElementById("inbox-file");
  const status = document.getElementById("file-status");
  const share = dialog.querySelector('button[type="button"]');
  const download = dialog.querySelector("a");

  for (const link of document.querySelectorAll('a[href^="/admin/inbox/"][href$="/download"]')) {
    link.target = "_blank";
    link.rel = "noopener";
    if (!navigator.canShare || !navigator.share) continue;
    link.addEventListener("click", async (event) => {
      event.preventDefault();
      const controller = new AbortController();
      dialog.onclose = () => {
        controller.abort();
        share.onclick = null;
      };
      share.parentElement.hidden = download.parentElement.hidden = true;
      download.href = link.href;
      status.textContent = "Preparing file…";
      dialog.showModal();
      try {
        const response = await fetch(link.href, { redirect: "error", signal: controller.signal });
        if (!response.ok) throw new Error();
        const name = response.headers.get("Content-Disposition").match(/filename="([^"]+)"/)[1];
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        const file = new File([blob], decodeURIComponent(name), { type: blob.type });
        const data = { files: [file] };
        if (!navigator.canShare(data)) throw new Error();
        status.textContent = file.name;
        share.parentElement.hidden = false;
        share.onclick = async () => {
          try {
            await navigator.share(data);
            dialog.close();
          } catch (error) {
            if (error.name === "AbortError") dialog.close();
            else download.parentElement.hidden = false;
          }
        };
        // Slow downloads can outlast the tap that authorizes the native sheet.
        if (navigator.userActivation?.isActive) share.click();
      } catch {
        if (controller.signal.aborted) return;
        status.textContent = "Can’t open this file here. Try a separate window.";
        download.parentElement.hidden = false;
      }
    });
  }
}
