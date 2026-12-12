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
    } catch {
      return false;
    } finally {
      document.body.removeChild(field);
    }
  }

  async function copy(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    return false;
  }

  const status = document.getElementById("copy-status");
  let timeout;
  function feedback(message) {
    if (!status) return;
    clearTimeout(timeout);
    status.textContent = message;
    timeout = setTimeout(() => { status.textContent = ""; }, 1600);
  }

  document.addEventListener("click", async function (event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest(".copy-btn");
    if (!button) return;
    const text = textFromButton(button);
    if (!text) return;
    event.preventDefault();
    let copied = await copy(text).catch(() => false);
    if (!copied) copied = fallbackCopy(text);
    feedback(copied ? "Copied to clipboard" : "Couldn’t copy");
  });
})();
