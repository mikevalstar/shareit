const form = document.getElementById("upload-form");
const statusLine = document.getElementById("video-status");
const button = form.querySelector("button[type=submit]");
let uploading = false;
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (uploading) return;
  const body = new FormData(form);
  const file = body.get("file");
  const chunk = Number(form.dataset.chunk);
  if (file.size > Number(form.dataset.limit)) {
    statusLine.textContent = "Choose a video up to 1 GB.";
    return;
  }
  uploading = button.disabled = true;
  try {
    let token = "";
    for (let offset = 0; offset < file.size; offset += chunk) {
      statusLine.textContent =
        "Uploading " + file.name + " · " + Math.floor((offset * 100) / file.size) + "%";
      body.set("file", file.slice(offset, offset + chunk, file.type), file.name);
      body.set("offset", String(offset));
      body.set("total", String(file.size));
      body.set("token", token);
      const response = await fetch(form.action, { method: "POST", body, redirect: "error" });
      if (!response.ok) {
        statusLine.textContent =
          response.status === 409
            ? "That slug is taken. Choose another."
            : response.status === 400
              ? "Choose a valid MP4, MOV or WebM and check the slug."
              : "Upload failed. Please try again.";
        return;
      }
      token = (await response.json()).token;
    }
    if (!file.size || token) throw new Error();
    location.assign(form.action);
  } catch {
    statusLine.textContent = "Upload interrupted. Please try again.";
  } finally {
    uploading = button.disabled = false;
  }
});
