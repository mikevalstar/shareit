(() => {
  const dialog = document.getElementById("item-tags");
  const editor = dialog.querySelector("[data-editor]");
  const status = dialog.querySelector("[role=status]");
  let endpoint;
  let row;
  let controller;

  const preview = document.getElementById("tag-preview");
  if (preview) {
    const list = preview.querySelector("ul");
    const header = document.querySelector("body > header");
    let trigger;

    function hide() {
      if (!trigger) return;
      preview.hidden = true;
      trigger.title = trigger.getAttribute("aria-label");
      trigger.removeAttribute("aria-describedby");
      trigger = null;
    }

    function show(button) {
      if (!button.closest(".share-grid") || trigger === button || dialog.open) return;
      hide();
      trigger = button;
      button.removeAttribute("title");
      // The editor replaces the row's labels after each save.
      const labels = button.closest(".share-row").querySelector("[data-tag-labels]");
      list.replaceChildren(...labels.cloneNode(true).children);
      preview.hidden = false;
      list.scrollTop = 0;
      button.setAttribute("aria-describedby", preview.id);

      const rect = button.getBoundingClientRect();
      const center = rect.left + rect.width / 2;
      const width = preview.offsetWidth;
      const right = document.documentElement.clientWidth - 16;
      const left = Math.max(16, Math.min(center - width / 2, right - width));
      const below = rect.top < preview.offsetHeight + (header?.offsetHeight ?? 0);
      preview.toggleAttribute("data-below", below);
      preview.style.setProperty("--arrow", center - left + "px");
      preview.style.left = left + "px";
      preview.style.top = scrollY + (below ? rect.bottom : rect.top - preview.offsetHeight) + "px";
    }

    for (const button of document.querySelectorAll("#recent-shares [data-item-tags]")) {
      button.addEventListener("pointerenter", (event) => {
        if (event.pointerType !== "touch") show(button);
      });
      button.addEventListener("focus", () => {
        if (button.matches(":focus-visible")) show(button);
      });
      button.addEventListener("pointerleave", (event) => {
        if (trigger === button && !preview.contains(event.relatedTarget)) hide();
      });
      button.addEventListener("blur", hide);
      button.addEventListener("click", hide);
    }
    preview.addEventListener("pointerleave", (event) => {
      if (!trigger?.contains(event.relatedTarget)) hide();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") hide();
    });
    window.addEventListener("resize", hide);
  }

  async function load(body) {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    editor.inert = true;
    status.textContent = body ? "Saving…" : "Loading…";
    try {
      const response = await fetch(endpoint, {
        method: body ? "POST" : "GET",
        body,
        signal,
        redirect: "error",
      });
      if (!response.ok) throw new Error();
      const html = await response.text();
      if (signal.aborted) return;
      editor.innerHTML = html;
      const labels = editor.querySelector("template[data-labels]");
      if (labels)
        row?.querySelector("[data-tag-labels]")?.replaceWith(labels.content.cloneNode(true));
      editor.inert = false;
      status.textContent = body ? "Saved" : "";
      editor.querySelector("input").focus();
    } catch {
      if (signal.aborted) return;
      editor.inert = false;
      status.textContent = "Could not update tags. Reopen this editor to check the current tags.";
    }
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-item-tags]");
    if (!button) return;
    row = button.closest(".share-row");
    endpoint = button.dataset.itemTags;
    editor.replaceChildren();
    dialog.showModal();
    load();
  });
  dialog.addEventListener("close", () => controller?.abort());
  editor.addEventListener("input", (event) => {
    const query = event.target.value.trim().toLowerCase();
    for (const section of editor.querySelectorAll("[data-picker]")) {
      const match = section.dataset.picker.toLowerCase().includes(query);
      for (const button of section.querySelectorAll("button"))
        button.hidden = !match && !button.value.includes(query);
      section.hidden = !section.querySelector("button:not([hidden])");
      section.parentElement.scrollTop = 0;
    }
  });
  editor.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.target, event.submitter);
    load(data.get("action") === "refresh" ? undefined : data);
  });
})();
