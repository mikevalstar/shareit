/* Inlined at the top of every dynamic plan (src/routes/plans.tsx). Defines window.claude.use with a
   close copy of Claude's `db` capability, backed by POST /p/<slug>/api and live updates from
   GET /p/<slug>/api/events. Every other capability resolves null. Plain browser JS: it is pasted
   into the page as-is, so no imports. The server replaces the config placeholder at the bottom. */
((config) => {
  const SEGMENT = /^[A-Za-z0-9_\-.~:@+]+$/;
  const bytes = (s) => new TextEncoder().encode(s).length;
  const META = Object.freeze({ fromCache: false, hasPendingWrites: false });
  const fail = (code, message) => ({ code, message });
  const authorization = `Bearer ${config.token}`;
  const denied = (res) => [401, 403, 404].includes(res.status);
  const accessError = () =>
    fail("permission_denied", "Data access was denied. Reload the plan to regain access.");

  function checkPath(path, wantDoc) {
    if (typeof path !== "string" || path === "") throw new TypeError("A path must be a string");
    const parts = path.split("/");
    if (parts.length > 16 || bytes(path) > 1000) {
      throw new TypeError(`"${path}" is too long: at most 16 segments and 1000 bytes`);
    }
    for (const part of parts) {
      if (!SEGMENT.test(part) || part === "." || part === ".." || bytes(part) > 200) {
        throw new TypeError(`"${path}" has an invalid segment "${part}"`);
      }
    }
    if ((parts.length % 2 === 0) !== wantDoc) {
      throw new TypeError(
        `"${path}" has ${parts.length} segments; a ${wantDoc ? "document" : "collection"} path needs an ${wantDoc ? "even" : "odd"} count`,
      );
    }
    return parts;
  }

  async function call(request) {
    let res;
    try {
      res = await fetch(config.api, {
        method: "POST",
        headers: { Authorization: authorization, "Content-Type": "application/json" },
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify(request),
      });
    } catch {
      throw fail("unavailable", "The data server could not be reached");
    }
    if (denied(res)) throw accessError();
    const json = await res.json().catch(() => null);
    if (!res.ok) throw json?.error?.code ? json.error : fail("unavailable", `HTTP ${res.status}`);
    if (!json) throw fail("unavailable", "The data server returned an incomplete response");
    return json;
  }

  function body(data) {
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      throw fail("invalid_argument", "A document body must be a plain object");
    }
    return data;
  }

  function freeze(value) {
    if (value && typeof value === "object") {
      for (const v of Object.values(value)) freeze(v);
      Object.freeze(value);
    }
    return value;
  }

  const docSnapshot = (id, data) =>
    Object.freeze({
      id,
      exists: data !== undefined,
      data: () => data,
      metadata: META,
    });

  function randomId() {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    return Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => alphabet[b % 62]).join("");
  }

  /* One authenticated stream per page. Reconcile after every connect (including the first)
     and periodically, so missed events or a silent connection cannot leave a stale snapshot. */
  const listeners = new Set();
  let source;
  let retry;
  let poll;

  function refreshAll() {
    for (const listener of listeners) listener.refresh();
  }

  async function connect(delay = 1000) {
    const controller = new AbortController();
    source = controller;
    try {
      const res = await fetch(`${config.api}/events`, {
        headers: { Authorization: authorization, Accept: "text/event-stream" },
        credentials: "omit",
        redirect: "error",
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (denied(res)) {
        for (const listener of [...listeners]) listener.reject(accessError());
        return;
      }
      if (!res.ok || !res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      refreshAll();
      while (!controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done || controller.signal.aborted) break;
        // The server only sends single-line paths and heartbeat comments. Frames can span chunks.
        const frames = (pending + decoder.decode(value, { stream: true })).split(/\r?\n\r?\n/);
        pending = frames.pop();
        for (const frame of frames) {
          if (!/^event: *change$/m.test(frame)) continue;
          const path = /^data: *(.+)$/m.exec(frame)?.[1];
          if (!path) continue;
          delay = 1000;
          for (const listener of listeners) if (listener.concerns(path)) listener.refresh();
        }
      }
    } catch {
      // Network failures and aborted reads are expected on disconnect.
    } finally {
      if (!controller.signal.aborted && listeners.size) {
        retry = setTimeout(() => connect(Math.min(30_000, delay * 2)), delay);
      }
    }
  }

  function listen(listener) {
    listeners.add(listener);
    if (!source) void connect();
    poll ??= setInterval(refreshAll, 30_000);
    listener.refresh();
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        source?.abort();
        source = undefined;
        clearTimeout(retry);
        clearInterval(poll);
        poll = undefined;
      }
    };
  }

  /* Runs `load` on subscribe and after each relevant change, never two at once; `deliver` turns the
     result into a callback (or nothing, when unchanged). */
  function subscribe(concerns, load, deliver, onError) {
    let running = false;
    let again = false;
    let dead = false;
    let retryAfter = 0;
    let stop = () => {};
    const unsubscribe = () => {
      if (dead) return;
      dead = true;
      stop();
    };
    const reject = (error) => {
      if (dead) return;
      unsubscribe();
      if (typeof onError === "function") onError(error);
      else (globalThis.reportError ?? console.error)(error);
    };
    stop = listen({
      concerns,
      reject,
      async refresh() {
        if (dead || Date.now() < retryAfter) return;
        if (running) {
          again = true;
          return;
        }
        running = true;
        try {
          do {
            again = false;
            const result = await load();
            if (!dead) deliver(result);
          } while (again && !dead);
        } catch (error) {
          // Transient failures retry on the next change or refresh; anything else ends the listener.
          if (error?.code === "resource_exhausted") retryAfter = Date.now() + 30_000;
          else if (error?.code !== "unavailable") reject(error);
        } finally {
          running = false;
        }
      },
    });
    return unsubscribe;
  }

  function docRef(path) {
    const parts = checkPath(path, true);
    const id = parts[parts.length - 1];
    const read = async () => {
      const res = await call({ op: "get", path });
      return res.exists ? freeze(res.data) : undefined;
    };
    return Object.freeze({
      id,
      path,
      get: async () => docSnapshot(id, await read()),
      set: async (data) => {
        await call({ op: "set", path, data: body(data) });
      },
      update: async (data) => {
        await call({ op: "update", path, data: body(data) });
      },
      delete: async () => {
        await call({ op: "delete", path });
      },
      acquire: async (options = {}) => {
        const { holder, ttlMs, data } = options;
        if (typeof holder !== "string" || !holder) {
          throw fail("invalid_argument", "acquire needs a holder string");
        }
        return call({ op: "acquire", path, holder, ttlMs, data: data && body(data) });
      },
      onSnapshot(next, error) {
        let last = null; // JSON.stringify(undefined) represents a missing document on first read.
        return subscribe(
          (changed) => changed === path,
          read,
          (data) => {
            const json = JSON.stringify(data);
            if (last === json) return;
            last = json;
            next(docSnapshot(id, data));
          },
          error,
        );
      },
      collection: (name) => collectionRef(`${path}/${name}`),
    });
  }

  function query(path, spec) {
    const load = async () => {
      const res = await call({ op: "query", path, ...spec });
      return res.docs;
    };
    return {
      where: (field, op, value) => {
        if (spec.where.length >= 10) throw new TypeError("A query takes at most 10 filters");
        return query(path, { ...spec, where: [...spec.where, [field, op, value]] });
      },
      orderBy: (field, dir = "asc") => query(path, { ...spec, orderBy: [field, dir] }),
      limit: (n) => query(path, { ...spec, limit: n }),
      get: async () => {
        const docs = (await load()).map((d) => docSnapshot(d.id, freeze(d.data)));
        const changes = docs.map((doc, i) => ({ type: "added", doc, oldIndex: -1, newIndex: i }));
        return querySnapshot(docs, changes);
      },
      onSnapshot(next, error) {
        let prev; // last delivered docs, reused when unchanged so callers can compare with ===
        const json = new WeakMap();
        return subscribe(
          (changed) => changed.slice(0, changed.lastIndexOf("/")) === path,
          load,
          (rows) => {
            const old = new Map((prev ?? []).map((snap, i) => [snap.id, { snap, i }]));
            const docs = rows.map(({ id, data }) => {
              const text = JSON.stringify(data);
              const before = old.get(id)?.snap;
              if (before && json.get(before) === text) return before;
              const snap = docSnapshot(id, freeze(data));
              json.set(snap, text);
              return snap;
            });
            const now = new Set(docs.map((d) => d.id));
            const changes = [];
            for (const { snap, i } of old.values()) {
              if (!now.has(snap.id)) {
                changes.push({ type: "removed", doc: snap, oldIndex: i, newIndex: -1 });
              }
            }
            docs.forEach((doc, newIndex) => {
              const before = old.get(doc.id);
              if (!before) changes.push({ type: "added", doc, oldIndex: -1, newIndex });
              else if (before.snap !== doc) {
                changes.push({ type: "modified", doc, oldIndex: before.i, newIndex });
              }
            });
            if (prev && changes.length === 0) return;
            prev = docs;
            next(querySnapshot(docs, changes));
          },
          error,
        );
      },
    };
  }

  const querySnapshot = (docs, changes) =>
    Object.freeze({
      docs,
      size: docs.length,
      empty: docs.length === 0,
      docChanges: () => changes,
      metadata: META,
    });

  function collectionRef(path) {
    checkPath(path, false);
    return Object.freeze({
      ...query(path, { where: [] }),
      path,
      doc: (id) => docRef(`${path}/${id ?? randomId()}`),
      add: async (data) => {
        const ref = docRef(`${path}/${randomId()}`);
        await ref.set(data);
        return ref;
      },
    });
  }

  const capabilities = { db: Object.freeze({ doc: docRef, collection: collectionRef }) };
  const claude = Object.freeze({
    use: async (name) => (Object.hasOwn(capabilities, name) ? capabilities[name] : null),
  });
  if (!("claude" in window)) Object.defineProperty(window, "claude", { value: claude });
  // eslint-disable-next-line no-undef -- Replaced by the server before inlining.
})(__SHAREIT_PLAN__);
