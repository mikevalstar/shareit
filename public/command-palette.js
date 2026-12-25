(() => {
  const trigger = document.getElementById("palette-trigger");
  const dialog = document.getElementById("palette");
  const input = dialog.querySelector("input");
  const results = dialog.querySelector("[data-results]");
  const list = results.querySelector("div");
  const groups = dialog.querySelectorAll("section:not([data-results])");
  const status = dialog.querySelector('[role="status"]');
  const scroll = status.parentElement;
  const template = dialog.querySelector("template");
  let active, timer, request;

  function options() {
    return [...dialog.querySelectorAll("a:not([hidden])")];
  }

  function select(item, reveal = true) {
    active?.setAttribute("aria-selected", "false");
    active?.removeAttribute("id");
    active = item;
    if (!active) return input.removeAttribute("aria-activedescendant");
    active.id = "palette-active";
    active.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", active.id);
    if (reveal) active.scrollIntoView({ block: "nearest" });
  }

  function append(label, type, url) {
    const item = template.content.firstElementChild.cloneNode(true);
    item.href = url;
    item.querySelector(".truncate").textContent = label;
    item.querySelector("small").textContent = type;
    list.append(item);
  }

  async function search(q, signal) {
    try {
      const response = await fetch("/admin/palette?q=" + encodeURIComponent(q), {
        signal,
        redirect: "error",
      });
      if (!response.ok) throw new Error();
      const { shares, error, total } = await response.json();
      if (signal.aborted) return;
      for (const share of shares) append(share.label, share.type, share.url);
      if (q && total > shares.length)
        append("View all " + total + " results", "Dashboard", "/admin?q=" + encodeURIComponent(q));
      results.hidden = !list.childElementCount;
      status.textContent = error || (options().length ? "" : "No matching commands or shares");
      if (!active) select(options()[0], false);
    } catch {
      if (!signal.aborted) status.textContent = "Couldn’t load shares. Try again.";
    }
  }

  function update() {
    clearTimeout(timer);
    request?.abort();
    request = new AbortController();
    const q = input.value.trim();
    const words = q.toLowerCase().split(/\s+/);
    for (const group of groups) {
      for (const item of group.querySelectorAll("a")) {
        const label = item.textContent.toLowerCase();
        item.hidden = !words.every((word) => label.includes(word));
      }
      group.hidden = !group.querySelector("a:not([hidden])");
    }
    list.replaceChildren();
    results.hidden = true;
    results.querySelector("h2").textContent = q ? "Shares" : "Recent shares";
    scroll.scrollTop = 0;
    select(options()[0], false);
    status.textContent = "Searching…";
    timer = setTimeout(() => search(q, request.signal), q ? 150 : 0);
  }

  function fit() {
    const viewport = window.visualViewport;
    if (!viewport || !dialog.open) return;
    const mobile = matchMedia("(width < 40rem)").matches;
    dialog.style.maxHeight = mobile ? viewport.height * 0.85 + "px" : "";
    dialog.style.bottom = mobile
      ? Math.max(0, innerHeight - viewport.height - viewport.offsetTop) + "px"
      : "";
  }

  function toggle() {
    if (dialog.open) return dialog.close();
    if (document.querySelector("dialog[open]")) return;
    document.getElementById("mobile-nav").open = false;
    input.value = "";
    dialog.showModal();
    fit();
    input.focus();
    update();
  }

  trigger.hidden = false;
  if (!/Mac|iPhone|iPad/.test(navigator.platform))
    trigger.querySelector("[data-shortcut]").textContent = "Ctrl K";
  trigger.onclick = toggle;
  window.visualViewport?.addEventListener("resize", fit);
  window.visualViewport?.addEventListener("scroll", fit);
  dialog.onclose = () => {
    clearTimeout(timer);
    request?.abort();
  };
  dialog.querySelector("button").onclick = () => dialog.close();
  dialog.onclick = (event) => {
    if (event.target === dialog) {
      const box = dialog.getBoundingClientRect();
      if (
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom
      )
        dialog.close();
    }
  };
  dialog.onpointermove = (event) => {
    const item = event.target.closest("a");
    if (item && event.pointerType === "mouse" && active !== item) select(item, false);
  };
  const bar = input.parentElement;
  let startY;
  bar.ontouchstart = (event) => {
    startY = event.touches[0].clientY;
  };
  bar.ontouchend = (event) => {
    if (event.changedTouches[0].clientY - startY > 60) dialog.close();
  };
  input.oninput = update;
  document.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (!event.repeat) toggle();
    }
  });
  input.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      active?.click();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const items = options();
      const step = event.key === "ArrowDown" ? 1 : -1;
      select(items[(items.indexOf(active) + step + items.length) % items.length]);
    }
  };
})();
