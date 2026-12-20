(() => {
  const panel = document.getElementById("ollama-status");
  const button = document.getElementById("ollama-refresh");

  async function refresh() {
    button.disabled = true;
    panel.setAttribute("aria-busy", "true");
    try {
      const response = await fetch("/admin/settings/ollama", { redirect: "error" });
      if (!response.ok) throw new Error();
      panel.innerHTML = await response.text();
    } catch {
      panel.textContent = "Couldn’t check Ollama. Refresh the page to try again.";
    } finally {
      panel.removeAttribute("aria-busy");
      button.disabled = false;
    }
  }

  button.addEventListener("click", refresh);
  refresh();
})();
