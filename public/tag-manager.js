(() => {
  const root = document.querySelector("#tag-manager");
  const find = (s) => root.querySelector(s);
  const sections = [...root.querySelectorAll("[data-section]")];
  const tags = [...root.querySelectorAll("[data-tag]")];
  const group = find("#edit-group"),
    tag = find("#edit-tag"),
    move = find("#move-tags"),
    search = find("#find-tags");
  const select = find("#select-tags");
  const collapse = find("#collapse");
  function filter() {
    const q = search.value.trim().toLowerCase();
    for (const section of sections) {
      const match = section.dataset.name.toLowerCase().includes(q);
      for (const chip of section.querySelectorAll("[data-tag]"))
        chip.hidden = !match && !chip.dataset.tag.includes(q);
      section.parentElement.hidden = !match && !section.querySelector("[data-tag]:not([hidden])");
      if (q) section.open = true;
    }
    find("#no-tags").hidden = sections.some((s) => !s.parentElement.hidden);
  }
  search.oninput = filter;
  collapse.onclick = () => {
    const open = sections.every((s) => !s.open);
    sections.forEach((s) => (s.open = open));
  };
  root.addEventListener(
    "toggle",
    () => {
      collapse.textContent = sections.some((s) => s.open) ? "Collapse" : "Expand";
    },
    true,
  );
  function count() {
    const n = root.querySelectorAll("input:checked").length;
    find("#count").textContent = n + " selected";
    move.querySelector("button").disabled = !n;
  }
  select.onclick = () => {
    move.hidden = !move.hidden;
    select.textContent = move.hidden ? "Select" : "Cancel";
    for (const chip of tags) {
      const box = chip.querySelector("input");
      box.hidden = move.hidden;
      box.checked = false;
      chip.draggable = move.hidden;
    }
    count();
  };
  root.onchange = count;
  const picker = find("#icon-dialog"),
    results = find("#icon-results"),
    iconSearch = find("#icon-search");
  let editing, request, timer;
  function preview(dialog, source) {
    const form = dialog.querySelector("form");
    const inherited = dialog === tag && !source;
    const icon =
      source ??
      sections
        .find((s) => s.dataset.section === form.elements.groupId.value)
        .querySelector("summary [data-icon-name]");
    form.elements.icon.value = inherited ? "" : icon.dataset.iconName;
    const copy = icon.cloneNode(true);
    copy.style.color = dialog === group ? form.elements.color.value : "";
    copy.querySelector("svg").setAttribute("width", "20");
    copy.querySelector("svg").setAttribute("height", "20");
    dialog.querySelector("[data-preview]").replaceChildren(copy);
    dialog.querySelector("[data-caption]").textContent = inherited
      ? form.elements.groupId.value === "0"
        ? "Default tag icon"
        : "Group icon"
      : icon.dataset.iconName.replaceAll("-", " ");
  }
  find("#edit-tag select").addEventListener("change", () => {
    if (!find("#edit-tag [name=icon]").value) preview(tag);
  });
  find("#edit-group [name=color]").oninput = (e) =>
    (find("#edit-group [data-icon-name]").style.color = e.target.value);
  async function loadIcons(page = 0) {
    request?.abort();
    const controller = (request = new AbortController());
    try {
      const response = await fetch(
        "/admin/tags/icons?" + new URLSearchParams({ q: iconSearch.value, page }),
        { signal: controller.signal, redirect: "error" },
      );
      if (!response.ok) throw new Error();
      const html = await response.text();
      if (controller.signal.aborted) return;
      results.innerHTML = html;
      const selected = editing.querySelector("[name=icon]").value;
      for (const button of results.querySelectorAll("[data-choice]"))
        button.setAttribute("aria-pressed", String(button.dataset.choice === selected));
    } catch {
      if (!controller.signal.aborted)
        results.textContent = "Could not load icons. Try another search or refresh.";
    }
  }
  iconSearch.oninput = () => {
    clearTimeout(timer);
    request?.abort();
    timer = setTimeout(() => loadIcons(), 150);
  };
  picker.onclose = () => {
    clearTimeout(timer);
    request?.abort();
  };
  function edit(name) {
    const chip = tags.find((t) => t.dataset.tag === name);
    const form = tag.querySelector("form");
    form.elements.tag.value = form.elements.name.value = name;
    form.elements.groupId.value = chip?.closest("details").dataset.section ?? "0";
    tag.querySelector("h2").textContent = name ? "Edit tag" : "New tag";
    const save = form.querySelector("button[value=save],button[value=create]");
    save.value = name ? "save" : "create";
    save.textContent = name ? "Save" : "Create";
    form
      .querySelectorAll("button[value=merge],button[value=delete],a")
      .forEach((el) => (el.hidden = !name));
    find("#tag-items").href = "?items=" + encodeURIComponent(name);
    preview(tag, chip?.dataset.custom ? chip.querySelector("[data-icon-name]") : null);
    tag.showModal();
    form.elements.name.focus();
  }
  let saving = false;
  async function save(url, data) {
    if (saving) return;
    saving = true;
    try {
      const response = await fetch(url, { method: "POST", body: data });
      if (!response.ok || new URL(response.url).pathname !== "/admin/tags") {
        alert(
          response.status === 400
            ? await response.text()
            : "Could not save. Refresh and try again.",
        );
        saving = false;
        return;
      }
      if (data.get("action") === "favorite") {
        const page = new DOMParser().parseFromString(await response.text(), "text/html");
        find("#favorites").replaceWith(page.querySelector("#favorites"));
        const chip = tags.find((t) => t.dataset.tag === data.get("tag"));
        chip
          .querySelector("[data-star]")
          .setAttribute(
            "aria-pressed",
            String(
              [...find("#favorites").querySelectorAll("[data-edit]")].some(
                (b) => b.dataset.edit === data.get("tag"),
              ),
            ),
          );
        saving = false;
        return;
      }
      sessionStorage.setItem(
        "tag-view",
        JSON.stringify({
          y: scrollY,
          q: search.value,
          closed: sections.filter((s) => !s.open).map((s) => s.dataset.section),
        }),
      );
      location.replace("/admin/tags");
    } catch {
      saving = false;
      alert("Could not save tags. Please try again.");
    }
  }
  root.onclick = (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    const d = button.dataset;
    if ("choose" in d) {
      editing = button.closest("dialog");
      find("#inherit").hidden = editing !== tag;
      find("#inherit").textContent =
        find("#edit-tag select").value === "0" ? "Use default tag icon" : "Use group icon";
      iconSearch.value = "";
      results.textContent = "Loading icons…";
      picker.showModal();
      iconSearch.focus();
      loadIcons();
    }
    if ("page" in d) loadIcons(Number(d.page));
    if ("choice" in d || button.id === "inherit") {
      preview(editing, button.querySelector("[data-icon-name]"));
      picker.close();
    }
    if ("close" in d) button.closest("dialog").close();
    if ("new" in d) edit("");
    if ("edit" in d) {
      const chip = tags.find((t) => t.dataset.tag === d.edit);
      if (!move.hidden) chip.querySelector("input").click();
      else edit(d.edit);
    }
    if ("star" in d) save("/admin/tags", new URLSearchParams({ action: "favorite", tag: d.star }));
    if ("group" in d) {
      const fields = group.querySelector("form").elements;
      fields.id.value = d.group;
      fields.name.value = d.name ?? "";
      fields.color.value = d.color ?? "#2563eb";
      fields.position.lastElementChild.hidden = !!d.group;
      fields.position.value = d.group
        ? sections.findIndex((s) => s.dataset.section === d.group)
        : sections.length - 1;
      group.querySelector("h2").textContent = d.group ? "Edit group" : "New group";
      group.querySelector("button[value=delete]").hidden = !d.group;
      preview(
        group,
        d.group
          ? button.closest(".relative").querySelector("summary [data-icon-name]")
          : find("#folder-icon").content.firstElementChild,
      );
      group.showModal();
      fields.name.focus();
    }
  };
  root.onsubmit = (e) => {
    e.preventDefault();
    const data = new FormData(e.target, e.submitter);
    if (
      data.get("action") === "delete" &&
      !confirm(
        e.target.closest("dialog") === group
          ? "Delete group and move its tags to Uncategorized?"
          : "Delete this tag from every item?",
      )
    )
      return;
    if (
      data.get("action") === "merge" &&
      !confirm("Merge into " + data.get("name") + " everywhere?")
    )
      return;
    save(e.target.getAttribute("action"), data);
  };
  let dragged;
  root.ondragstart = (e) => {
    dragged = e.target.closest("[data-tag]");
    if (dragged) e.dataTransfer.setData("text/plain", dragged.dataset.tag);
  };
  root.ondragend = () => {
    dragged = null;
    sections.forEach((s) => (s.style.outline = ""));
  };
  for (const section of sections) {
    section.ondragover = (e) => {
      if (!dragged) return;
      e.preventDefault();
      section.style.outline = "2px solid var(--color-primary)";
    };
    section.ondragleave = (e) => {
      if (!section.contains(e.relatedTarget)) section.style.outline = "";
    };
    section.ondrop = (e) => {
      if (!dragged) return;
      e.preventDefault();
      section.open = true;
      save(
        "/admin/tags",
        new URLSearchParams({
          action: "move",
          "tags[]": dragged.dataset.tag,
          groupId: section.dataset.section,
        }),
      );
    };
  }
  const state = JSON.parse(sessionStorage.getItem("tag-view") || "null");
  sessionStorage.removeItem("tag-view");
  if (state) {
    search.value = state.q;
    sections.forEach((s) => (s.open = !state.closed.includes(s.dataset.section)));
  }
  filter();
  if (state) scrollTo(0, state.y);
  if (tag.dataset.selected) edit(tag.dataset.selected);
})();
