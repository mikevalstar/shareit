// Zoom, pan and hover details for the visitor map. Moving the viewBox keeps circles a fixed size.
(() => {
  const root = document.getElementById("visitor-map");
  const svg = root.querySelector("svg");
  const dots = root.querySelector("pattern");
  const mask = root.querySelector("mask");
  const tip = root.querySelector("[role=tooltip]");
  const buttons = Object.fromEntries(
    [...root.querySelectorAll("[data-zoom]")].map((button) => [button.dataset.zoom, button]),
  );
  const { width: WIDTH, height: HEIGHT } = svg.viewBox.baseVal;
  const RATIO = HEIGHT / WIDTH;
  const WORLD = { x: 0, y: 0, w: WIDTH };
  const CLOSEST = WIDTH / 80;
  const KEY = "shareit.visitors.view";
  let view = WORLD;
  let frame = 0;

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  function show(next) {
    const w = clamp(next.w, CLOSEST, WIDTH);
    view = { w, x: clamp(next.x, 0, WIDTH - w), y: clamp(next.y, 0, HEIGHT - w * RATIO) };
    svg.setAttribute("viewBox", `${view.x} ${view.y} ${w} ${w * RATIO}`);
    // Dots sit 3 to 6 pixels apart. Halving the grid keeps existing dots in place.
    const ideal = (4.5 * w) / (svg.clientWidth || 1000);
    const spacing = 400 * 2 ** Math.round(Math.log2(ideal / 400));
    dots.setAttribute("patternTransform", `scale(${spacing}) translate(-.5 -.5)`);
    // Safari caps a mask's resolution, so a mask of the whole world blurs away when zoomed in.
    for (const area of [mask, mask.firstElementChild]) {
      area.setAttribute("x", view.x);
      area.setAttribute("y", view.y);
      area.setAttribute("width", w);
      area.setAttribute("height", w * RATIO);
    }
    // At world size a vertical swipe still scrolls the page.
    svg.style.touchAction = w < WIDTH ? "none" : "pan-y";
    svg.style.cursor = w < WIDTH ? "grab" : "";
    buttons.in.disabled = w <= CLOSEST;
    buttons.out.disabled = buttons.world.disabled = w >= WIDTH;
    try {
      sessionStorage.setItem(KEY, JSON.stringify(view));
    } catch {}
  }

  function moveTo(target) {
    cancelAnimationFrame(frame);
    tip.hidden = true;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return show(target);
    const from = view;
    const start = performance.now();
    const step = (time) => {
      const t = clamp((time - start) / 300, 0, 1);
      const eased = 1 - (1 - t) ** 3;
      const w = from.w * (target.w / from.w) ** eased;
      // Tie the position to the width so the point being zoomed on stays still.
      const p = target.w === from.w ? eased : (w - from.w) / (target.w - from.w);
      show({ w, x: from.x + (target.x - from.x) * p, y: from.y + (target.y - from.y) * p });
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  // Zoom around a point given as a fraction of the map's width and height.
  function zoomed(factor, fx = 0.5, fy = 0.5) {
    const w = clamp(view.w / factor, CLOSEST, WIDTH);
    return { w, x: view.x + (view.w - w) * fx, y: view.y + (view.w - w) * RATIO * fy };
  }

  // Frame the busiest places that make up most views, so one distant visit can't force a world view.
  function fit() {
    const points = JSON.parse(root.dataset.points);
    const total = points.reduce((sum, [, , views]) => sum + views, 0);
    const xs = [];
    const ys = [];
    let seen = 0;
    for (const [x, y, views] of points) {
      if (seen >= total * 0.6) break;
      xs.push(x);
      ys.push(y);
      seen += views;
    }
    const [left, right, top, bottom] = [
      Math.min(...xs),
      Math.max(...xs),
      Math.min(...ys),
      Math.max(...ys),
    ];
    const w = Math.min(
      WIDTH,
      Math.max(Number(root.dataset.closest), (right - left) * 1.3, ((bottom - top) * 1.5) / RATIO),
    );
    return { w, x: (left + right - w) / 2, y: (top + bottom - w * RATIO) / 2 };
  }

  buttons.fit.disabled = root.dataset.points === "[]";
  buttons.in.addEventListener("click", () => moveTo(zoomed(2)));
  buttons.out.addEventListener("click", () => moveTo(zoomed(0.5)));
  buttons.fit.addEventListener("click", () => moveTo(fit()));
  buttons.world.addEventListener("click", () => moveTo(WORLD));

  const fraction = (event) => {
    const box = svg.getBoundingClientRect();
    return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
  };
  svg.addEventListener("dblclick", (event) => moveTo(zoomed(2, ...fraction(event))));
  // Each wheel gesture either zooms or scrolls the page, decided when it starts. The page keeps
  // scrolls already under way, and scrolling down over the whole world, which can't zoom out.
  let zooming = false;
  let wheeledAt = -Infinity;
  let scrolledAt = -Infinity;
  addEventListener("scroll", (event) => (scrolledAt = event.timeStamp), { passive: true });
  svg.addEventListener(
    "wheel",
    (event) => {
      const now = event.timeStamp;
      if (now - wheeledAt > 200)
        zooming = now - scrolledAt > 200 && (view.w < WIDTH || event.deltaY < 0);
      wheeledAt = now;
      // Trackpad pinches arrive as ctrl+wheel with much smaller steps.
      const pinch = event.ctrlKey || event.metaKey;
      if (!zooming && !pinch) return;
      event.preventDefault();
      cancelAnimationFrame(frame);
      tip.hidden = true;
      const delta = clamp(event.deltaY, -100, 100) * (pinch ? 0.01 : 0.004);
      show(zoomed(Math.exp(-delta), ...fraction(event)));
    },
    { passive: false },
  );

  const pointers = new Map();
  const gesture = () => {
    const points = [...pointers.values()];
    const [a, b = a] = points;
    return {
      x: (a[0] + b[0]) / 2,
      y: (a[1] + b[1]) / 2,
      spread: points.length > 1 ? Math.hypot(a[0] - b[0], (a[1] - b[1]) * RATIO) : 1,
    };
  };
  svg.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    cancelAnimationFrame(frame);
    pointers.set(event.pointerId, fraction(event));
  });
  svg.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId)) return;
    const before = gesture();
    pointers.set(event.pointerId, fraction(event));
    const after = gesture();
    if (Math.hypot(after.x - before.x, after.y - before.y) > 0.002)
      svg.setPointerCapture(event.pointerId);
    const next = zoomed(after.spread / before.spread, before.x, before.y);
    next.x -= (after.x - before.x) * next.w;
    next.y -= (after.y - before.y) * next.w * RATIO;
    tip.hidden = true;
    show(next);
  });
  for (const type of ["pointerup", "pointercancel"])
    addEventListener(type, (event) => pointers.delete(event.pointerId));

  function describe(event) {
    const place = event.target.closest("[data-views]");
    tip.hidden = !place || pointers.size > 0;
    if (tip.hidden) return;
    const { views, place: name, meta } = place.dataset;
    [views, name, meta].forEach((text, i) => (tip.children[i].textContent = text));
    const box = root.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    const left = clamp(x - tip.offsetWidth / 2, 0, box.width - tip.offsetWidth);
    const above = y - tip.offsetHeight - 14;
    tip.style.translate = `${left}px ${above > 0 ? above : y + 18}px`;
  }
  svg.addEventListener("pointermove", (event) => event.pointerType === "mouse" && describe(event));
  svg.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse") tip.hidden = true;
  });
  // Touch has no hover, so a tap shows the details.
  svg.addEventListener("click", describe);

  buttons.in.parentElement.hidden = false;
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(KEY));
  } catch {}
  show(saved ?? WORLD);
  new ResizeObserver(() => show(view)).observe(svg);
})();
