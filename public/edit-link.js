(() => {
  const dialog = document.getElementById("edit-link");
  const el = (name) => document.getElementById("edit-" + name);
  const names = ["title", "description"];
  const capture = el("capture");
  const captureStatus = document.getElementById("capture-status");
  const captures = new Set();
  let session;
  const path = (id) => "/admin/links/" + id;
  const details = async (id, changes) => {
    const response = await fetch(path(id) + "/details", {
      method: changes ? "PATCH" : "GET",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(changes),
      redirect: "error",
    });
    if (!response.ok) throw new Error();
    return response.json();
  };

  function setImage(image, src) {
    image.hidden = !src;
    if (src) image.src = src;
    else image.removeAttribute("src");
  }

  function render(row) {
    const body = document.getElementById("body-" + row.id);
    body.querySelector("[data-link-title]").textContent = row.title || row.pageTitle || row.target;
    body.querySelector("[data-link-description]").textContent = [
      row.title && row.pageTitle !== row.title ? row.pageTitle : "",
      row.description,
    ]
      .filter(Boolean)
      .join(" · ");
    body.querySelector("a").title = row.description || row.target;
    body.querySelector("[data-pending]").hidden = !row.pending;
    const thumb = document.getElementById("thumb-" + row.id);
    if (row.image && !thumb.getAttribute("src")) setImage(thumb, row.image);
    if (session?.id !== row.id) return;
    session.row = row;
    el("target").value = row.target;
    el("title").placeholder = row.pageTitle || "Optional";
    for (const name of names) {
      if (!session.dirty.has(name)) el(name).value = row[name] || "";
    }
    if (!el("image").getAttribute("src")) setImage(el("image"), row.image);
  }

  async function watch(id) {
    const pending = document.querySelector("#body-" + id + " [data-pending]");
    while (!pending.hidden) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (pending.hidden) break;
      try {
        const row = await details(id);
        if (!pending.hidden) render(row);
      } catch {
        pending.textContent = "Refresh to check link details.";
        break;
      }
    }
  }

  function busy(disabled) {
    for (const name of [...names, "save", "generate"]) el(name).disabled = disabled;
  }
  el("image").onerror = () => {
    el("image").hidden = true;
  };
  for (const button of document.querySelectorAll("[data-edit-link]")) {
    const id = button.dataset.editLink;
    void watch(id);
    button.onclick = async () => {
      const state = { id, dirty: new Set(), controller: new AbortController() };
      session = state;
      dialog.querySelector("form").reset();
      el("title").placeholder = "";
      el("undo").hidden = true;
      setImage(el("image"), null);
      busy(true);
      if (capture) {
        capture.hidden = button.dataset.expired === "yes";
        capture.disabled = true;
      }
      captureStatus.textContent = "";
      el("status").textContent = "Loading link…";
      dialog.showModal();
      try {
        const row = await details(id);
        if (session !== state) return;
        render(row);
        busy(false);
        el("status").textContent = "";
        if (capture) {
          capture.disabled = captures.has(id);
          captureStatus.textContent = captures.has(id)
            ? "Capturing…"
            : "Screenshots save immediately.";
        }
        el("title").focus();
      } catch {
        if (session === state)
          el("status").textContent = "Could not load this link. Reopen to try again.";
      }
    };
  }
  for (const button of dialog.querySelectorAll("[data-close]"))
    button.onclick = () => dialog.close();
  dialog.onclose = () => {
    session?.controller.abort();
    session = null;
  };
  for (const name of names) {
    el(name).oninput = () => {
      session.dirty.add(name);
      session.pending?.delete(name);
      el("undo").hidden = true;
    };
  }

  el("generate").onclick = async () => {
    const state = session;
    state.pending = new Set(names);
    const previous = Object.fromEntries(names.map((name) => [name, el(name).value]));
    const dirty = new Set(state.dirty);
    el("generate").disabled = true;
    el("undo").hidden = true;
    el("status").textContent = "Writing with AI…";
    try {
      const res = await fetch("/admin/api/link-suggestions", {
        method: "POST",
        signal: state.controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target: state.row.target,
          pageTitle: state.row.pageTitle || "",
          ...previous,
          regenerate: true,
        }),
      });
      if (!res.ok) throw new Error();
      const draft = await res.json();
      if (session !== state) return;
      for (const name of state.pending) {
        el(name).value = draft[name];
        state.dirty.add(name);
      }
      el("status").textContent = state.pending.size ? "Review the draft before saving." : "";
      el("undo").hidden = !state.pending.size;
      el("undo").onclick = () => {
        for (const name of state.pending) {
          el(name).value = dirty.has(name) ? previous[name] : state.row[name] || "";
          if (!dirty.has(name)) state.dirty.delete(name);
        }
        el("undo").hidden = true;
        el("status").textContent = "";
      };
    } catch {
      if (session === state) el("status").textContent = "AI unavailable. Your text is unchanged.";
    } finally {
      if (session === state) el("generate").disabled = false;
    }
  };

  dialog.querySelector("form").onsubmit = async (event) => {
    event.preventDefault();
    const state = session;
    if (!state.dirty.size) return dialog.close();
    const changes = Object.fromEntries([...state.dirty].map((name) => [name, el(name).value]));
    busy(true);
    el("status").textContent = "Saving…";
    try {
      const row = await details(state.id, changes);
      render(row);
      if (session === state) dialog.close();
    } catch {
      if (session === state) {
        busy(false);
        el("status").textContent = "Could not save changes. Try again.";
      }
    }
  };

  if (capture)
    capture.onclick = async () => {
      const { id } = session;
      captures.add(id);
      capture.disabled = true;
      captureStatus.textContent = "Capturing… You can close this dialog.";
      try {
        const res = await fetch(path(id) + "/thumbnail", {
          method: "POST",
          headers: { "X-Requested-With": "Shareit" },
          redirect: "error",
        });
        if (!res.ok) throw new Error();
        const src = res.url + "?v=" + Date.now();
        setImage(document.getElementById("thumb-" + id), src);
        if (session?.id === id) {
          setImage(el("image"), src);
          captureStatus.textContent = "Screenshot saved.";
        }
      } catch {
        if (session?.id === id)
          captureStatus.textContent = "Capture failed. Existing preview kept.";
      } finally {
        captures.delete(id);
        if (session?.id === id) capture.disabled = false;
      }
    };
})();
