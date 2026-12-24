// @ts-nocheck
/* Glass Eclipse — адаптирован под Squeeze. --p: 0 = солнце, 1 = луна */
(() => {
  const STORAGE_KEY = "squeeze.theme";
  const DRAG_START = 4, FLICK_SPEED = 1.2, SPRING = 12;
  const root = document.documentElement;
  const toggle = document.querySelector(".toggle");
  if (!toggle) return;
  const input = toggle.querySelector(".toggle__input");
  const thumb = toggle.querySelector(".toggle__thumb");
  const darkQuery = matchMedia("(prefers-color-scheme: dark)");
  const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");

  const clamp = (n) => Math.min(1, Math.max(0, n));
  const getPosition = () => Number(getComputedStyle(root).getPropertyValue("--p"));
  const hold = (p) => { root.style.transition = "none"; root.style.setProperty("--p", p); };
  const letGo = () => { root.style.removeProperty("transition"); root.style.removeProperty("--p"); };

  let watching = false, press = null, frame = 0;
  const watch = () => {
    if (watching || lessMotion.matches) return;
    watching = true;
    let lastP = getPosition(), lastTime = performance.now(), movedAt = lastTime, stretch = 0;
    const step = (now) => {
      const dt = Math.max(1, now - lastTime);
      const p = getPosition();
      const speed = Math.abs(p - lastP) / dt * 1000;
      if (speed > 0.01) movedAt = now;
      stretch += (Math.min(1, speed / 4) - stretch) * (1 - Math.exp(-dt / 70));
      thumb.style.setProperty("--stretch", stretch.toFixed(4));
      lastP = p; lastTime = now;
      if (!press && now - movedAt > 60 && stretch < 0.002) {
        thumb.style.removeProperty("--stretch"); watching = false;
      } else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  const read = () => { try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } };
  const save = (v) => { try { if (v) localStorage.setItem(STORAGE_KEY, v); else localStorage.removeItem(STORAGE_KEY); } catch {} };
  const isChoice = (v) => v === "light" || v === "dark";
  const applyTheme = (persist = true) => {
    const next = input.checked ? "dark" : "light";
    root.dataset.theme = next;
    if (persist) save(next);
    root.dispatchEvent(new CustomEvent("squeeze:theme", { detail: next, bubbles: true }));
  };

  const saved = read();
  input.checked = isChoice(saved) ? saved === "dark" : darkQuery.matches;
  applyTheme(isChoice(saved));
  hold(input.checked ? 1 : 0);
  requestAnimationFrame(() => requestAnimationFrame(() => { if (!press) letGo(); }));

  input.addEventListener("change", () => { applyTheme(); watch(); });
  const matchSystem = () => { cancelAnimationFrame(frame); letGo(); input.checked = darkQuery.matches; applyTheme(false); watch(); };
  darkQuery.addEventListener("change", () => { if (!isChoice(read())) matchSystem(); });

  const systemButton = document.querySelector(".system");
  if (systemButton) {
    const select = (on) => systemButton.setAttribute("aria-pressed", String(on));
    select(saved === "system");
    systemButton.addEventListener("click", () => {
      const on = systemButton.getAttribute("aria-pressed") !== "true";
      select(on); save(on ? "system" : ""); matchSystem();
    });
  }

  // Разогрев эффектов первым тапом
  const warmUp = () => {
    const box = document.createElement("div");
    box.className = "toggle-warmup";
    box.setAttribute("aria-hidden", "true");
    const { top, left } = toggle.getBoundingClientRect();
    box.style.cssText = `position:fixed;top:${top}px;left:${left}px;opacity:0.005;pointer-events:none;transition:none`;
    const copy = toggle.cloneNode(true);
    copy.classList.add("is-pressed");
    copy.querySelector(".toggle__input")?.remove();
    box.append(copy); document.body.append(box);
    let stage = 0;
    const step = () => { if (stage > 24) return box.remove(); box.style.setProperty("--p", String(stage++ / 24)); requestAnimationFrame(step); };
    step();
  };
  if (document.readyState === "complete") warmUp();
  else addEventListener("load", warmUp, { once: true });

  const settle = (from, speed) => {
    const target = input.checked ? 1 : 0;
    if (lessMotion.matches) return letGo();
    const offset = from - target, push = speed + SPRING * offset, start = performance.now();
    const step = (now) => {
      const t = Math.max(0, now - start) / 1000;
      const left = (offset + push * t) * Math.exp(-SPRING * t);
      const p = clamp(target + left);
      const arrived = t > 0.05 && (Math.abs(left) < 0.002 || p === target);
      hold(arrived ? target : p);
      frame = requestAnimationFrame(arrived ? letGo : step);
    };
    frame = requestAnimationFrame(step);
  };

  input.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    cancelAnimationFrame(frame);
    const p = getPosition(); hold(p);
    press = { id: event.pointerId, startX: event.clientX, startP: p, p, dragging: false,
      trail: [{ x: event.clientX, t: event.timeStamp }],
      travel: toggle.clientWidth - thumb.offsetWidth - 2 * thumb.offsetLeft };
    input.setPointerCapture(event.pointerId);
    toggle.classList.add("is-pressed"); watch();
  });
  input.addEventListener("touchstart", (event) => {
    if (!event.cancelable || event.touches.length > 1) return;
    event.preventDefault(); if (press) press.ownTap = true;
  }, { passive: false });
  input.addEventListener("pointermove", (event) => {
    if (press?.id !== event.pointerId) return;
    if (!press.dragging) {
      if (Math.abs(event.clientX - press.startX) < DRAG_START) return;
      press.dragging = true; press.startX = event.clientX; toggle.classList.add("is-dragging");
    }
    press.p = clamp(press.startP + (event.clientX - press.startX) / press.travel);
    hold(press.p);
    press.trail.push({ x: event.clientX, t: event.timeStamp });
    while (event.timeStamp - press.trail[0].t > 80) press.trail.shift();
  });
  let dragEndedAt = -1e9;
  const release = (event) => {
    if (press?.id !== event.pointerId) return;
    const { dragging, ownTap, p, trail, travel } = press;
    press = null; toggle.classList.remove("is-pressed", "is-dragging");
    if (!dragging) {
      letGo();
      const b = toggle.getBoundingClientRect();
      const inside = event.clientX >= b.left && event.clientX <= b.right && event.clientY >= b.top && event.clientY <= b.bottom;
      if (ownTap && inside && event.type === "pointerup") input.click();
      return;
    }
    dragEndedAt = event.timeStamp;
    if (event.type === "pointercancel") return settle(p, 0);
    const first = trail.find((x) => event.timeStamp - x.t <= 80), last = trail.at(-1);
    const time = first ? event.timeStamp - first.t : 0;
    const speed = time > 0 ? ((last.x - first.x) / time) * 1000 / travel : 0;
    const on = Math.abs(speed) > FLICK_SPEED ? speed > 0 : p > 0.5;
    if (on !== input.checked) {
      input.checked = on;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    settle(p, speed);
  };
  input.addEventListener("pointerup", release);
  input.addEventListener("pointercancel", release);
  input.addEventListener("click", (e) => {
    if (e.detail > 0 && e.timeStamp - dragEndedAt < 300) e.preventDefault();
  });
})();
