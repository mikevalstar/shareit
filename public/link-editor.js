(() => {
  const form = document.getElementById("create-link-form");
  if (!form) return;

  const byId = (id) => form.querySelector("#" + id);
  const target = byId("target");
  const status = byId("suggest-status");
  const retry = byId("suggest-link");
  const image = byId("link-preview-img");
  const fields = ["title", "description"].map((name) => ({
    name,
    input: byId(name),
    undo: byId("undo-" + name),
    original: "",
    edited: false,
    restored: false,
  }));
  let request;
  let timer;

  function showResult() {
    const generated = fields.filter((field) => !field.undo.hidden);
    status.textContent =
      generated.length === 2
        ? "AI draft · Edit either field."
        : generated.length
          ? "AI draft · " + generated[0].name
          : "";
    retry.hidden = !request || fields.every((field) => field.edited);
  }

  for (const field of fields) {
    field.input.addEventListener("input", () => {
      // A deliberate deletion is also an edit. Never fill it back in.
      field.edited = true;
      field.undo.hidden = true;
      if (!request?.busy) showResult();
    });
    field.undo.onclick = () => {
      field.restored = true;
      request?.pending?.delete(field);
      field.input.value = field.original;
      field.undo.hidden = true;
      if (!request?.busy) showResult();
    };
  }

  function current(job) {
    return job === request && target.value.trim() === job.url && !job.signal.aborted;
  }

  async function generate(job, regenerate = false) {
    if (!current(job) || fields.every((field) => field.edited)) return;
    job.busy = true;
    job.pending = new Set(fields);
    job.token = crypto.randomUUID();
    retry.hidden = true;
    status.textContent = "Writing with AI… You can create the link now.";
    const [title, description] = fields;
    try {
      const res = await fetch("/admin/api/link-suggestions", {
        method: "POST",
        signal: job.signal,
        headers: { "Content-Type": "application/json", "X-Link-Draft": job.token },
        body: JSON.stringify({
          target: job.url,
          pageTitle: byId("pageTitle").value,
          title: title.edited ? title.input.value : "",
          description: description.edited ? description.input.value : description.original,
          regenerate,
        }),
      });
      if (!res.ok) throw new Error();
      const draft = await res.json();
      if (!current(job)) return;
      for (const field of fields) {
        if (field.edited || !job.pending.has(field)) continue;
        field.restored = false;
        field.input.value = draft[field.name];
        field.undo.hidden = field.input.value === field.original;
      }
      job.complete = true;
      showResult();
    } catch {
      if (!current(job)) return;
      status.textContent = "AI unavailable. You can still save this link.";
      retry.hidden = fields.every((field) => field.edited);
    } finally {
      job.busy = false;
    }
  }

  async function preview() {
    clearTimeout(timer);
    const url = target.value.trim();
    if (request?.url === url || !/^https?:\/\//i.test(url) || !target.validity.valid) return;
    const controller = new AbortController();
    const job = { url, controller, signal: controller.signal, busy: true };
    request = job;
    byId("link-preview-host").textContent = new URL(url).host;
    status.textContent = "Loading preview…";
    try {
      const res = await fetch("/admin/api/link-preview?url=" + encodeURIComponent(url), {
        signal: job.signal,
      });
      if (res.ok) {
        const data = await res.json();
        if (!current(job)) return;
        byId("pageTitle").value = (data.title || "").slice(0, 500);
        byId("link-preview-host").textContent = [data.channel, new URL(url).host]
          .filter(Boolean)
          .join(" · ");
        if (data.image) {
          byId("image").value = image.src = data.image;
          image.hidden = false;
        }
        for (const field of fields) {
          field.original = (data[field.name] || "").slice(0, field.input.maxLength);
          if (!field.edited) field.input.value = field.original;
        }
      }
    } catch {
      // URL and manual notes are still useful when preview metadata is unavailable.
    }
    if (!current(job)) return;
    job.previewed = true;
    job.busy = false;
    showResult();
    await generate(job);
  }

  image.onerror = () => {
    image.hidden = true;
  };
  retry.onclick = () => {
    if (request && !request.busy) generate(request, true);
  };
  target.addEventListener("input", (event) => {
    clearTimeout(timer);
    request?.controller.abort();
    request = null;
    status.textContent = byId("link-preview-host").textContent = "";
    byId("pageTitle").value = byId("image").value = "";
    retry.hidden = image.hidden = true;
    image.removeAttribute("src");
    for (const field of fields) {
      field.original = "";
      field.restored = false;
      field.undo.hidden = true;
      if (!field.edited) field.input.value = "";
    }
    timer = setTimeout(preview, event.inputType === "insertFromPaste" ? 0 : 750);
  });
  target.addEventListener("blur", (event) => {
    // Keep the submit button stationary between pointer down and click.
    if (event.relatedTarget !== form.querySelector("button[type=submit]")) preview();
  });
  form.addEventListener("submit", () => {
    clearTimeout(timer);
    request?.controller.abort();
  });
  form.addEventListener("formdata", (event) => {
    const data = event.formData;
    if (!request?.previewed) data.set("needsPreview", "1");
    if (request?.busy || !request?.complete) {
      if (request?.token) data.set("draftToken", request.token);
      for (const field of fields) {
        if (!field.edited && !field.restored) {
          data.set(field.name === "title" ? "generateTitle" : "generateDescription", "1");
        }
      }
    }
    // Keep the full page title as the fallback instead of duplicating it as an owner label.
    const [title] = fields;
    if (!title.edited && title.input.value === title.original) event.formData.set("title", "");
  });
})();
