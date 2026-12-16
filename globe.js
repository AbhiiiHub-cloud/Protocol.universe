"use strict";
// The globe in the header. It shows day and night as they are now, and every country edition.
// script.js calls globe.set(countries, code) when the edition changes.

const globe = (() => {
  const bar = document.querySelector(".bar"), canvas = document.getElementById("globe"), ctx = canvas.getContext("2d");
  const tip = document.getElementById("globe-tip"), rad = Math.PI / 180;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const land = [], stars = [];
  let places = [], current = null, size = { w: 0, h: 0, x: 0, y: 0, r: 0 };
  let turn = 78, tilt = 20, drag = null, free = false, began = 0, visible = true, queued = 0, hover = null;

  // Even dots over the whole sphere, kept only where there is land.
  async function findLand() {
    const path = await fetch("assets/world-path.txt").then(r => r.ok ? r.text() : "").catch(() => "");
    if (!path) return;
    const shape = new Path2D(path), count = 9000, golden = Math.PI * (3 - Math.sqrt(5));
    const test = document.createElement("canvas").getContext("2d");
    for (let i = 0; i < count; i++) {
      const lat = Math.asin(1 - 2 * (i + 0.5) / count), lon = ((i * golden) % (2 * Math.PI)) - Math.PI;
      if (test.isPointInPath(shape, lon / rad + 180, 90 - lat / rad)) land.push({ s: Math.sin(lat), c: Math.cos(lat), lon });
    }
  }
  function sun(now) {
    const day = now / 86400000, year = (day - 10957) % 365.2422;
    return { lat: -23.44 * Math.cos((year + 10) / 365.2422 * 2 * Math.PI) * rad, lon: (180 - (day % 1) * 360) * rad };
  }
  function see(p, s0, c0, lon0) {
    const a = p.lon - lon0, k = Math.cos(a);
    return { x: p.c * Math.sin(a), y: c0 * p.s - s0 * p.c * k, z: s0 * p.s + c0 * p.c * k };
  }
  function measure() {
    const box = bar.getBoundingClientRect(), brand = bar.querySelector(".brand").getBoundingClientRect();
    const search = document.getElementById("search").getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    const phone = box.width < 760, tall = document.documentElement.dataset.page === "home";
    const gap = search.left - brand.right, room = gap / 2 - 6;   // never touch the logo or the search box
    size = { w: box.width, h: box.height, dpr, edge: phone ? box.width - 8 : search.left - box.left - 10,
      start: phone ? 0 : brand.right - box.left + 4, x: phone ? box.width - 66 : (brand.right + search.left) / 2 - box.left,
      y: phone ? 62 : tall ? box.height * (room < 110 ? 0.5 : 0.56) : box.height * 0.72,
      r: phone ? 82 : Math.min(tall ? 162 : 92, room) };
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    stars.length = 0;
    for (let i = 0; i < size.w * size.h / 3400; i++) {
      const a = Math.abs(Math.sin(i * 127.1) * 43758.5453) % 1, b = Math.abs(Math.sin(i * 311.7) * 24634.6345) % 1;
      if (Math.hypot(a * size.w - size.x, b * size.h - size.y) > size.r + 8) stars.push([a * size.w, b * size.h, 0.5 + (i % 3) * 0.35]);
    }
    wake();
  }
  function draw(time) {
    queued = 0;
    if (!size.w || !visible || document.hidden) return;
    if (!began) began = time;
    const t = (time - began) / 1000, home = current ? current.lon / rad : 78;
    if (!free) {
      const arrive = still ? 1 : 1 - Math.pow(1 - Math.min(1, t / 2.6), 3);
      turn = home - 150 * (1 - arrive) + (still ? 0 : Math.sin(Math.max(0, t - 2.6) / 11) * 34);
    }
    const { x, y, r, dpr } = size, s0 = Math.sin(tilt * rad), c0 = Math.cos(tilt * rad), lon0 = turn * rad;
    const light = sun(Date.now()), sl = { s: Math.sin(light.lat), c: Math.cos(light.lat), lon: light.lon }, sv = see(sl, s0, c0, lon0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.fillStyle = "#fff";
    for (const [a, b, d] of stars) { ctx.globalAlpha = 0.16 + d * 0.2; ctx.fillRect(a, b, d + 0.4, d + 0.4); }
    ctx.globalAlpha = 1;
    if (r < 40) { tip.hidden = true; return; }
    const glow = ctx.createRadialGradient(x, y, r * 0.96, x, y, r * 1.35);
    glow.addColorStop(0, "rgba(140,164,255,.55)");
    glow.addColorStop(1, "rgba(140,164,255,0)");
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(x, y, r * 1.35, 0, 7); ctx.fill();
    const sea = ctx.createRadialGradient(x + sv.x * r * 0.75, y - sv.y * r * 0.75, r * 0.05, x + sv.x * r * 0.75, y - sv.y * r * 0.75, r * 1.75);
    const lit = Math.max(0, Math.min(1, 0.5 + sv.z));
    sea.addColorStop(0, "rgb(" + [40 + 56 * lit, 62 + 70 * lit, 170 + 80 * lit].map(Math.round).join() + ")");
    sea.addColorStop(0.5, "#2036b4");
    sea.addColorStop(1, "#070c3a");
    ctx.fillStyle = sea;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    // Land, in six steps from night to day.
    const steps = [[], [], [], [], [], []];
    for (const p of land) {
      const v = see(p, s0, c0, lon0);
      if (v.z < 0.03) continue;
      const shine = p.s * sl.s + p.c * sl.c * Math.cos(p.lon - sl.lon);
      steps[Math.round(Math.max(0, Math.min(1, (shine + 0.12) / 0.36)) * 5)].push(v);
    }
    const dot = Math.max(0.95, r / 84);
    steps.forEach((list, n) => {
      ctx.fillStyle = "rgba(255,255,255," + (0.5 + n * 0.1) + ")";
      ctx.beginPath();
      for (const v of list) {
        const d = dot * (0.45 + 0.55 * v.z);
        ctx.moveTo(x + v.x * r + d, y - v.y * r);
        ctx.arc(x + v.x * r, y - v.y * r, d, 0, 7);
      }
      ctx.fill();
    });
    for (const p of places) {
      const v = see(p, s0, c0, lon0);
      p.seen = v.z > 0.08 ? { x: x + v.x * r, y: y - v.y * r } : null;
      if (!p.seen) continue;
      const main = p === current, d = main ? 4.6 : p === hover ? 4.4 : 2.7;
      ctx.fillStyle = "#ffcf33";
      if (main) {
        const beat = still ? 0.4 : (t % 2.4) / 2.4;
        ctx.strokeStyle = "rgba(255,207,51," + (0.9 * (1 - beat)) + ")";
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(p.seen.x, p.seen.y, 5 + beat * 17, 0, 7); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(p.seen.x, p.seen.y, d, 0, 7); ctx.fill();
    }
    place();
    if (!still || drag) wake();
  }
  function wake() { if (!queued && visible) queued = requestAnimationFrame(draw); }
  // One label: the country under the pointer, otherwise your own edition.
  function place() {
    const p = hover || (size.w < 760 ? null : current);
    tip.hidden = !p || !p.seen || p.seen.y < 14 || p.seen.y > size.h - 14 || (!hover && size.h < 150);
    if (tip.hidden) return;
    const time = new Date().toLocaleTimeString([], { timeZone: p.zone, hour: "numeric", minute: "2-digit" });
    if (tip.dataset.text !== p.name + time) {
      tip.dataset.text = p.name + time;
      tip.replaceChildren(Object.assign(document.createElement("b"), { textContent: p.name }), " " + time);
    }
    const left = p.seen.x + 12 + tip.offsetWidth > size.edge;
    if (left && p.seen.x - 12 - tip.offsetWidth < size.start) { tip.hidden = true; return; }
    tip.style.transform = "translate(" + Math.round(left ? p.seen.x - 12 - tip.offsetWidth : p.seen.x + 12) + "px," + Math.round(p.seen.y - 13) + "px)";
  }
  const at = e => { const b = canvas.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  const near = m => places.filter(p => p.seen).map(p => [Math.hypot(p.seen.x - m.x, p.seen.y - m.y), p]).sort((a, b) => a[0] - b[0]).filter(p => p[0] < 16).map(p => p[1])[0] || null;
  canvas.addEventListener("pointerdown", e => {
    const m = at(e);
    if (Math.hypot(m.x - size.x, m.y - size.y) > size.r) return;
    drag = { ...m, turn, tilt, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", e => {
    const m = at(e);
    if (drag) {
      if (Math.hypot(m.x - drag.x, m.y - drag.y) > 4) drag.moved = free = true;
      if (drag.moved) {
        turn = drag.turn - (m.x - drag.x) / size.r * 57;
        tilt = Math.max(-50, Math.min(60, drag.tilt + (m.y - drag.y) / size.r * 57));
      }
    } else hover = near(m);
    canvas.style.cursor = hover ? "pointer" : Math.hypot(m.x - size.x, m.y - size.y) < size.r ? "grab" : "default";
    wake();
  });
  canvas.addEventListener("pointerup", e => {
    const hit = drag && !drag.moved && near(at(e));
    drag = null;
    if (hit) location.hash = "#/country/" + hit.code;
  });
  canvas.addEventListener("pointercancel", () => { drag = null; });
  canvas.addEventListener("pointerleave", () => { hover = null; wake(); });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); }).observe(bar);
  document.addEventListener("visibilitychange", () => { visible = !document.hidden; wake(); });
  new ResizeObserver(measure).observe(bar);
  if (document.fonts) document.fonts.ready.then(measure);
  findLand().then(wake);
  return {
    measure,
    set(countries, code) {
      places = countries.filter(c => c.at).map(c => ({ code: c.code, name: c.name, zone: c.zones[0],
        s: Math.sin(c.at[0] * rad), c: Math.cos(c.at[0] * rad), lon: c.at[1] * rad }));
      const next = places.find(p => p.code === code) || null;
      if ((current && current.code) !== (next && next.code)) { free = false; began = 0; tilt = 20; }
      current = next;
      wake();
    }
  };
})();
