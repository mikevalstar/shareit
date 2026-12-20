(() => {
  const dialog = document.getElementById("item-tags");
  const editor = dialog.querySelector("[data-editor]");
  const status = dialog.querySelector("[role=status]");
  let endpoint;
  let row;
  let controller;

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
