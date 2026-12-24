const form = document.getElementById("upload-form");
const input = form.querySelector("#file");
const slug = form.querySelector("#slug");
const description = form.querySelector("#description");
const statusLine = document.getElementById("video-status");
const bar = document.getElementById("upload-progress");
const pause = document.getElementById("pause-upload");
const button = form.querySelector("button[type=submit]");
const chunk = Number(form.dataset.chunk);
const limit = Number(form.dataset.limit);
let uploading = false;
let paused = false;

const keyFor = (file) =>
  "shareit-video:" + JSON.stringify([file.name, file.size, file.lastModified]);
const size = (bytes) =>
  bytes >= 1024 ** 3
    ? (bytes / 1024 ** 3).toFixed(2) + " GB"
    : (bytes / 1024 ** 2).toFixed(1) + " MB";
const eta = (seconds) =>
  seconds > 60 ? Math.ceil(seconds / 60) + " min left" : Math.ceil(seconds) + " s left";

function savedUpload(file) {
  try {
    return JSON.parse(localStorage.getItem(keyFor(file)));
  } catch {
    return null;
  }
}
function remember(file, value) {
  try {
    if (value) localStorage.setItem(keyFor(file), JSON.stringify(value));
    else localStorage.removeItem(keyFor(file));
  } catch {
    /* The upload still works without browser storage. */
  }
}
input.addEventListener("change", () => {
  const file = input.files[0];
  const saved = file && savedUpload(file);
  bar.hidden = true;
  button.textContent = saved ? "Resume" : "Upload";
  if (saved) {
    slug.value = saved.slug;
    statusLine.textContent =
      "An upload was interrupted. Resume to verify the saved portion and continue.";
  } else statusLine.textContent = "Originals are removed after processing.";
});
pause.onclick = () => {
  paused = true;
  pause.disabled = true;
  pause.textContent = "Pausing…";
};

function send(body, onProgress) {
  return new Promise((resolve, reject) => {
    const req = new XMLHttpRequest();
    req.open("POST", form.action);
    req.responseType = "json";
    req.upload.onprogress = (e) => onProgress(e.loaded);
    req.onload = () => {
      if (req.status === 409) return reject(Error("That slug is taken. Choose another."));
      if (req.status === 507)
        return reject(Error("The server needs more disk space. Try again later."));
      if (req.status === 400)
        return reject(Error("Check the video format and slug, then try again."));
      if (!req.response || ![200, 201].includes(req.status))
        return reject(Error("Upload interrupted. Sign in if needed and resume."));
      resolve(req.response);
    };
    req.onabort = req.onerror = () => reject(Error("Upload interrupted. Resume to continue."));
    req.send(body);
  });
}

async function resume(file) {
  const saved = savedUpload(file);
  if (!saved) return { offset: 0, token: "" };
  const response = await fetch(form.action + "/uploads/" + saved.token, { redirect: "error" });
  if (response.status === 404) {
    remember(file, null);
    return { offset: 0, token: "" };
  }
  if (!response.ok) throw Error("Could not check the saved upload. Try again.");
  const data = await response.json();
  if (data.complete) return data;
  for (let i = 0; i < data.hashes.length; i++) {
    if (paused) throw Error();
    statusLine.textContent =
      "Checking saved upload · " + size(i * chunk) + " of " + size(data.offset);
    const buffer = await file.slice(i * chunk, (i + 1) * chunk).arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
    if (Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join("") !== data.hashes[i]) {
      remember(file, null);
      throw Error("This file differs from the saved upload. Select Upload to start over.");
    }
  }
  return { offset: data.offset, token: saved.token };
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (uploading) return;
  const body = new FormData(form);
  const file = body.get("file");
  if (!file.size || file.size > limit) {
    statusLine.textContent = "Choose a non-empty video up to 10 GB.";
    return;
  }
  paused = false;
  pause.disabled = false;
  pause.textContent = "Pause";
  uploading = button.disabled = input.disabled = slug.disabled = description.disabled = true;
  pause.hidden = bar.hidden = false;
  bar.removeAttribute("value");
  button.textContent = "Uploading…";
  try {
    let { offset, token, complete } = await resume(file);
    const start = performance.now(),
      initial = offset;
    for (; !complete && offset < file.size; offset += chunk) {
      if (paused) throw Error();
      pause.hidden = offset + chunk >= file.size;
      body.set("file", file.slice(offset, offset + chunk, file.type), file.name);
      body.set("offset", String(offset));
      body.set("total", String(file.size));
      body.set("token", token);
      const progress = (loaded) => {
        const bytes = Math.min(offset + loaded, offset + chunk, file.size);
        const seconds = (performance.now() - start) / 1000;
        bar.value = (bytes * 100) / file.size;
        statusLine.textContent =
          bytes === file.size
            ? "Saving upload…"
            : "Uploading · " +
              Math.floor(bar.value) +
              "% · " +
              size(bytes) +
              " of " +
              size(file.size) +
              (seconds > 2 && bytes > initial
                ? " · " + eta((seconds * (file.size - bytes)) / (bytes - initial))
                : "");
      };
      progress(0);
      const result = await send(body, progress);
      token = result.token;
      if (token) remember(file, { token, slug: slug.value });
      complete = !!result.url;
    }
    if (!complete) throw Error("Upload incomplete. Please resume.");
    remember(file, null);
    location.assign(form.action);
  } catch (err) {
    statusLine.textContent = paused
      ? "Paused. Resume here or reselect this file after reloading."
      : err.message;
    pause.hidden = true;
    button.textContent = savedUpload(file) ? "Resume" : "Upload";
    uploading = button.disabled = input.disabled = slug.disabled = description.disabled = false;
  }
});

async function watch(row) {
  try {
    const response = await fetch("/admin/videos/" + row.dataset.job + "/status", {
      redirect: "error",
    });
    if (response.ok) {
      const job = await response.json();
      const label = row.querySelector("span");
      const progress = row.querySelector("progress");
      if (["ready", "failed", "abandoned"].includes(job.state)) {
        if (
          !uploading &&
          !input.files.length &&
          !description.value &&
          slug.value === slug.defaultValue &&
          !document.querySelector(":popover-open")
        )
          return location.reload();
        label.textContent = job.state === "ready" ? "Ready" : "Failed · " + job.error;
        progress.hidden = true;
      } else if (job.state === "transcoding") {
        progress.value = job.progress;
        label.textContent =
          "Transcoding · " + job.progress + "%" + (job.eta ? " · " + eta(job.eta) : "");
      } else {
        progress.removeAttribute("value");
        label.textContent = job.state === "queued" ? "Queued" : "Publishing…";
      }
    }
  } catch {
    /* Wait for the server to come back. */
  }
  setTimeout(() => watch(row), 2500);
}
document.querySelectorAll("[data-job]").forEach(watch);
