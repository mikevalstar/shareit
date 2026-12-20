(() => {
  const byId = (id) => document.getElementById(id);
  const files = byId("files");
  const button = byId("suggest-snippet");
  const status = byId("snippet-status");
  const fields = ["title", "description", "slug"].map((name) => ({
    name,
    input: byId(name),
    undo: byId("undo-" + name),
    edited: !!byId(name).value,
  }));
  let request;
  let regenerate = false;

  byId("add-snippet-file").onclick = () => {
    const next = byId("snippet-template").content.cloneNode(true);
    for (const field of next.querySelectorAll("[name]")) {
      field.name = field.name.replace("[0]", "[" + files.childElementCount + "]");
    }
    const filename = next.querySelector("input");
    files.append(next);
    filename.focus();
  };

  function refresh() {
    button.hidden = fields.every((field) => field.edited);
    button.disabled = !!request;
    button.textContent = regenerate ? "Try again" : "Suggest with AI";
    status.textContent = button.hidden
      ? ""
      : request
        ? "Writing with AI…"
        : fields.some((field) => !field.undo.hidden)
          ? "AI draft · Edit or undo any suggestion."
          : "Send file names, languages and code excerpts to Ollama for a title, description and slug.";
  }

  for (const field of fields) {
    field.input.oninput = () => {
      field.edited = true;
      field.undo.hidden = true;
      refresh();
    };
    field.undo.onclick = () => {
      request?.pending.delete(field);
      field.input.value = "";
      field.undo.hidden = true;
      refresh();
    };
  }

  files.oninput = () => {
    request?.controller.abort();
    request = undefined;
    regenerate = false;
    refresh();
    if (fields.some((field) => !field.undo.hidden)) {
      status.textContent = "Files changed. Suggest again to update the draft.";
    }
  };

  button.onclick = async () => {
    const limit = Number(button.dataset.excerptLimit);
    const entries = [];
    for (const row of files.children) {
      const content = row.querySelector("textarea").value.trimStart().slice(0, limit);
      if (!content) continue;
      const [filename, language] = row.querySelectorAll("input");
      entries.push({
        filename: filename.value.slice(0, 200),
        language: language.value.slice(0, 40),
        content,
      });
      if (entries.length === 50) break;
    }
    if (!entries.length) {
      status.textContent = "Paste some code first.";
      return;
    }
    for (const file of entries)
      file.content = file.content.slice(0, Math.floor(limit / entries.length));
    const job = { controller: new AbortController(), pending: new Set(fields) };
    request = job;
    refresh();
    try {
      const res = await fetch("/admin/api/snippet-suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: job.controller.signal,
        body: JSON.stringify({ files: entries, regenerate }),
      });
      if (!res.ok) throw new Error();
      const draft = await res.json();
      if (job !== request) return;
      for (const field of job.pending) {
        if (field.edited) continue;
        field.input.value = draft[field.name];
        field.undo.hidden = false;
      }
      request = undefined;
      regenerate = true;
      refresh();
    } catch {
      if (job !== request) return;
      request = undefined;
      refresh();
      status.textContent = "AI unavailable. You can still create this snippet.";
    }
  };
  refresh();
})();
