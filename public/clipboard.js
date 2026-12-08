(function () {
  function textFromButton(button) {
    if (button.dataset.clipboardText) return button.dataset.clipboardText;
    if (!button.dataset.clipboardTarget) return "";
    const target = document.querySelector(button.dataset.clipboardTarget);
    if (!target) return "";
    if ("value" in target) return target.value;
    return target.textContent || "";
  }

  function fallbackCopy(text) {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.top = "-1000px";
    field.style.left = "-1000px";
    document.body.appendChild(field);
    field.select();
    field.setSelectionRange(0, field.value.length);
    try {
      return document.execCommand("copy");
    } finally {
      document.body.removeChild(field);
    }
  }

  async function copy(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    return fallbackCopy(text);
  }

  function markCopied(button) {
    button.classList.add("text-(--color-success)", "border-(--color-success)");
    window.setTimeout(function () {
      button.classList.remove("text-(--color-success)", "border-(--color-success)");
    }, 1200);
  }

  // Purely visual feedback where the click happened: a bright flash, three ripples rolling out
  // one after another, and a spray of sparks. Keyboard clicks (no pointer coords) start from the
  // button centre; reduced-motion users get the flash alone.
  function burst(button, event) {
    const box = button.getBoundingClientRect();
    const fromPointer = event.detail > 0 && (event.clientX || event.clientY);
    const x = fromPointer ? event.clientX : box.left + box.width / 2;
    const y = fromPointer ? event.clientY : box.top + box.height / 2;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function spawn(size, css, frames, options) {
      const el = document.createElement("div");
      el.setAttribute("aria-hidden", "true");
      el.style.cssText =
        "position:fixed;pointer-events:none;z-index:9999;border-radius:9999px;" +
        "width:" + size + "px;height:" + size + "px;" +
        "left:" + (x - size / 2) + "px;top:" + (y - size / 2) + "px;" + css;
      document.body.appendChild(el);
      el.animate(frames, Object.assign({ fill: "both" }, options)).finished.then(function () {
        el.remove();
      });
    }

    spawn(
      56,
      "background:radial-gradient(circle,var(--color-success) 0%,transparent 70%);",
      [
        { transform: "scale(0.3)", opacity: 0.8 },
        { transform: "scale(1)", opacity: 0 },
      ],
      { duration: still ? 400 : 450, easing: "ease-out" },
    );
    if (still) return;

    const ease = "cubic-bezier(0.15, 0.6, 0.25, 1)";
    [0, 120, 240].forEach(function (delay, i) {
      spawn(
        200 - i * 20,
        "border:" + (4 - i) + "px solid var(--color-success);" +
          "box-shadow:0 0 16px var(--color-success),inset 0 0 10px var(--color-success);",
        [
          { transform: "scale(0.05)", opacity: 1 },
          { transform: "scale(0.6)", opacity: 0.75 - i * 0.15, offset: 0.4 },
          { transform: "scale(1)", opacity: 0 },
        ],
        { duration: 900 + i * 100, delay: delay, easing: ease },
      );
    });

    const sparks = 14;
    for (let i = 0; i < sparks; i++) {
      const angle = (i / sparks) * Math.PI * 2 + Math.random() * 0.35;
      const reach = 60 + Math.random() * 45;
      const dx = Math.cos(angle) * reach;
      const dy = Math.sin(angle) * reach;
      spawn(
        i % 2 ? 6 : 8,
        "background:" + (i % 3 ? "var(--color-success)" : "var(--color-primary)") + ";" +
          "box-shadow:0 0 8px " + (i % 3 ? "var(--color-success)" : "var(--color-primary)") + ";",
        [
          { transform: "translate(0,0) scale(0.4)", opacity: 1 },
          { transform: "translate(" + dx * 0.7 + "px," + dy * 0.7 + "px) scale(1)", opacity: 1, offset: 0.45 },
          { transform: "translate(" + dx + "px," + dy + "px) scale(0.2)", opacity: 0 },
        ],
        { duration: 600 + Math.random() * 200, delay: 30, easing: ease },
      );
    }
  }

  document.addEventListener("click", async function (event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest(".copy-btn");
    if (!button) return;
    const text = textFromButton(button);
    if (!text) return;
    event.preventDefault();
    try {
      if (await copy(text)) {
        markCopied(button);
        burst(button, event);
      }
    } catch {
      if (fallbackCopy(text)) {
        markCopied(button);
        burst(button, event);
      }
    }
  });
})();
