// fig. 1: an ant colony looking for a short tour through a handful of cities (ant colony
// optimization on the travelling salesman problem), drawn as a quiet halftone dot field.
// Pheromone on each edge is drawn as dots whose size and warmth grow with its strength;
// a map is kept for 5 minutes across refreshes (localStorage). Switching between pages, or
// coming back to the browser tab, morphs it into a fresh map: cities slide to new spots and
// the old loop fades into the new one.
import { PALETTE, RGB, COOL, WARM, TAU, rgba, lerp, lerpRGB, prefersReducedMotion, isDark } from "./palette.js";

const S = 9;                                   // dot pitch in px
const ALPHA = 1, BETA = 3, RHO = 0.04, ELITE = 3;
const SPEED = 26, LENS = 170;
const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const STORE = "colony-v2", TTL = 5 * 60 * 1000, MORPH = 1600;
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function initColony() {
  const fig = document.querySelector("[data-colony]");
  if (!fig) return;
  const canvas = fig.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const reduce = prefersReducedMotion();

  let W = 0, H = 0, cols = 0, rows = 0, trail, live, liveCol;
  let cities = [], ants = [], tau = [], D = [], n = 0, best = { len: Infinity, tour: null }, tours = 0;
  let antCount = randInt(4, 9), morph = null, hiddenAt = 0, mouse = null, lens = 0, trailDirty = false, lastTrail = 0, raf = 0, last = 0;

  /* ---------- ant colony optimization ---------- */

  function choose(i, visited) {
    let sum = 0;
    const w = new Float64Array(n);
    for (let j = 0; j < n; j++) if (!visited.has(j)) { w[j] = tau[i][j] ** ALPHA * (1 / D[i][j]) ** BETA; sum += w[j]; }
    let x = Math.random() * sum;
    for (let j = 0; j < n; j++) if (w[j] > 0) { x -= w[j]; if (x <= 0) return j; }
    for (let j = 0; j < n; j++) if (!visited.has(j)) return j;
    return -1;
  }

  function constructTour(s) {
    const path = [s], vis = new Set([s]);
    while (path.length < n) { const j = choose(path[path.length - 1], vis); path.push(j); vis.add(j); }
    return path;
  }

  // Evaporate, deposit in proportion to tour quality, then reinforce the best tour so far (elitist AS).
  function finishTour(path) {
    let L = 0;
    for (let i = 0; i < n; i++) L += D[path[i]][path[(i + 1) % n]];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) tau[i][j] *= 1 - RHO;
    const dep = (a, b, q) => { tau[a][b] += q; tau[b][a] += q; };
    const scale = best.len < Infinity ? best.len : L;
    for (let i = 0; i < n; i++) dep(path[i], path[(i + 1) % n], scale / L);
    if (L < best.len) best = { len: L, tour: path.slice() };
    for (let i = 0; i < n; i++) dep(best.tour[i], best.tour[(i + 1) % n], ELITE * 0.1);
    tours++;
    trailDirty = true;
  }

  function pickNext(a) {
    a.from = a.to;
    if (a.path.length === n) { a.to = a.path[0]; a.closing = true; return; }
    a.to = choose(a.from, a.visited);
    a.closing = false;
  }

  function spawnAnts() {
    ants = [];
    for (let k = 0; k < (reduce ? 0 : antCount); k++) {
      const s = (Math.random() * n) | 0;
      const a = { x: cities[s].x, y: cities[s].y, from: s, to: s, path: [s], visited: new Set([s]), color: k % PALETTE.length };
      pickNext(a);
      ants.push(a);
    }
  }

  /* ---------- setup, cache, morph ---------- */

  // A new map for the current canvas, warmed up so its loop is already visible.
  function freshGraph() {
    const target = randInt(7, Math.max(8, Math.min(18, Math.round(W * H / 42000))));
    const minD = Math.sqrt(W * H / target) * 0.62, pad = 12, pts = [];
    for (let t = 0; pts.length < target && t < 20000; t++) {
      const x = pad + Math.random() * (W - 2 * pad), y = pad + Math.random() * (H - 2 * pad);
      if (pts.some(q => Math.hypot(q.x - x, q.y - y) < minD)) continue;
      pts.push({ x, y, color: pts.length % PALETTE.length });
    }
    useGraph({ cities: pts, tau: pts.map(() => new Array(pts.length).fill(1)), best: { len: Infinity, tour: null }, tours: 0, antCount: randInt(4, 9) });
    const warm = reduce ? 120 : 60;
    while (tours < warm * Math.ceil(n / 2)) finishTour(constructTour((Math.random() * n) | 0));
  }

  function useGraph(g) {
    cities = g.cities; tau = g.tau; best = g.best; tours = g.tours; antCount = g.antCount; n = cities.length;
    D = cities.map(a => cities.map(b => Math.hypot(a.x - b.x, a.y - b.y) || 1));
  }

  function load() {
    try {
      const c = JSON.parse(localStorage.getItem(STORE) || "null");
      if (!c || Date.now() - c.t > TTL || !c.best || !c.best.tour || !(c.W >= 200 && c.H >= 200)) return null;
      // Same map on a slightly different canvas (a scrollbar, a resize): stretch it to fit.
      const sx = W / c.W, sy = H / c.H;
      c.cities = c.cities.map(q => ({ ...q, x: q.x * sx, y: q.y * sy }));
      return c;
    } catch { return null; }
  }

  // The timestamp is when this map first appeared, so it expires 5 minutes after that.
  let bornAt = Date.now();
  function save() {
    if (!n || W < 200 || H < 200) return;
    try { localStorage.setItem(STORE, JSON.stringify({ t: bornAt, path: location.pathname, W, H, cities, tau, best, tours, antCount })); } catch {}
  }

  // Swap in a fresh map, sliding each old city onto its nearest new one; the rest fade out or in.
  function morphToFresh() {
    if (!n || W < 200 || H < 200) return;                 // fig. 1 is hidden (narrow screens)
    if (!best.tour) { freshGraph(); return; }
    const from = { cities: cities.map(c => ({ ...c })), tour: best.tour.slice() };
    freshGraph();
    bornAt = Date.now();
    save();
    if (reduce) { rasterTrails(); render(0); return; }
    const pairs = [];
    for (let i = 0; i < from.cities.length; i++) for (let j = 0; j < n; j++)
      pairs.push([Math.hypot(from.cities[i].x - cities[j].x, from.cities[i].y - cities[j].y), i, j]);
    pairs.sort((p, q) => p[0] - q[0]);
    const oldTo = new Array(from.cities.length).fill(-1), newFrom = new Array(n).fill(-1);
    for (const [, i, j] of pairs) if (oldTo[i] < 0 && newFrom[j] < 0) { oldTo[i] = j; newFrom[j] = i; }
    morph = { from, oldTo, newFrom, t0: performance.now() };
    ants = []; live.fill(0);
  }

  function build() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    if (W < 200 || H < 200) { n = 0; cities = []; ants = []; morph = null; return false; }
    cols = Math.ceil(W / S) + 1; rows = Math.ceil(H / S) + 1;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    trail = new Float32Array(cols * rows);
    live = new Float32Array(cols * rows);
    liveCol = new Uint8Array(cols * rows);
    morph = null;

    const cached = load();
    if (cached) { useGraph(cached); bornAt = cached.t; }
    else { freshGraph(); bornAt = Date.now(); }
    spawnAnts();
    rasterTrails();
    trailDirty = false;
    // Arrived from the other page: start from the map it was showing, then change it.
    if (cached && cached.path !== location.pathname) morphToFresh();
    save();
    return true;
  }

  // One morph frame: both loops share the moving cities, the old one fading out as the new
  // one fades in.
  function morphFrame(now) {
    const e = ease(Math.min(1, (now - morph.t0) / MORPH)), { from, oldTo, newFrom } = morph;
    const oldPos = i => { const c = from.cities[i], j = oldTo[i]; return j < 0 ? c : { x: lerp(c.x, cities[j].x, e), y: lerp(c.y, cities[j].y, e) }; };
    const newPos = j => { const c = cities[j], i = newFrom[j]; return i < 0 ? c : { x: lerp(from.cities[i].x, c.x, e), y: lerp(from.cities[i].y, c.y, e) }; };
    trail.fill(0);
    const loop = (tour, pos, v) => { if (v > 0.02) for (let k = 0; k < tour.length; k++) {
      const a = pos(tour[k]), b = pos(tour[(k + 1) % tour.length]); stroke(trail, a.x, a.y, b.x, b.y, v, S * 1.6); } };
    loop(from.tour, oldPos, 1 - e);
    loop(best.tour, newPos, e);
    const marks = [];
    from.cities.forEach((c, i) => { if (oldTo[i] < 0) marks.push({ ...c, s: 1 - e }); });
    cities.forEach((c, j) => marks.push({ ...newPos(j), color: c.color, s: newFrom[j] < 0 ? e : 1 }));
    if (e >= 1) { morph = null; rasterTrails(); spawnAnts(); }
    return marks;
  }

  /* ---------- drawing ---------- */

  // Anti-aliased segment into the dot field: each dot keeps the max of v * falloff(distance).
  function stroke(field, ax, ay, bx, by, v, width) {
    const len = Math.hypot(bx - ax, by - ay);
    if (!(len > 0 && len < 1e5)) return;              // degenerate or non-finite segment
    const steps = Math.ceil(len / (S * 0.5));
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    for (let s = 0; s <= steps; s++) {
      const c0 = Math.round(lerp(ax, bx, s / steps) / S), r0 = Math.round(lerp(ay, by, s / steps) / S);
      for (let r = r0 - 2; r <= r0 + 2; r++) for (let c = c0 - 2; c <= c0 + 2; c++) {
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const x = c * S - ax, y = r * S - ay, along = Math.max(0, Math.min(len, x * ux + y * uy));
        const f = v * Math.max(0, 1 - Math.hypot(x - ux * along, y - uy * along) / width);
        const k = r * cols + c;
        if (f > field[k]) field[k] = f;
      }
    }
  }

  function rasterTrails() {
    trail.fill(0);
    let mx = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) mx = Math.max(mx, tau[i][j]);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const v = tau[i][j] / mx;
      if (v > 0.1) stroke(trail, cities[i].x, cities[i].y, cities[j].x, cities[j].y, v, S * 1.6);
    }
  }

  function update(dt, now) {
    for (const a of ants) {
      const t = cities[a.to], dx = t.x - a.x, dy = t.y - a.y, d = Math.hypot(dx, dy), step = SPEED * dt;
      if (d <= step) {
        a.x = t.x; a.y = t.y;
        if (a.closing) { finishTour(a.path); a.path = [a.to]; a.visited = new Set([a.to]); }
        else { a.path.push(a.to); a.visited.add(a.to); }
        pickNext(a);
      } else { a.x += dx / d * step; a.y += dy / d * step; }
      // Soft wake on the nearest dots.
      const c0 = Math.round(a.x / S), r0 = Math.round(a.y / S);
      for (let r = r0 - 1; r <= r0 + 1; r++) for (let c = c0 - 1; c <= c0 + 1; c++) {
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const k = r * cols + c, f = Math.max(0, 1 - Math.hypot(c * S - a.x, r * S - a.y) / (S * 1.5));
        if (f > live[k]) { live[k] = f; liveCol[k] = a.color; }
      }
    }
    const decay = 0.45 ** dt;
    for (let k = 0; k < live.length; k++) live[k] = live[k] > 0.01 ? live[k] * decay : 0;
    lens += ((mouse ? 1 : 0) - lens) * Math.min(1, dt * 4);
    if (!morph && trailDirty && now - lastTrail > 400) { rasterTrails(); trailDirty = false; lastTrail = now; }
  }

  function render(now) {
    const marks = morph ? morphFrame(now) : cities.map(c => ({ ...c, s: 1 }));
    ctx.clearRect(0, 0, W, H);
    const base = isDark() ? "200,198,192" : "56,56,56";
    const mx = mouse ? mouse.x : -1e4, my = mouse ? mouse.y : -1e4;
    const nearness = (x, y) => lens * Math.max(0, 1 - Math.hypot(x - mx, y - my) / LENS) ** 2;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const k = r * cols + c, x = c * S, y = r * S, t = trail[k], l = live[k], near = nearness(x, y);
      if (t < 0.05 && l < 0.05) {
        // Faint base matrix, only around the cursor.
        if (near > 0.02) { ctx.fillStyle = `rgba(${base},${(0.16 * near).toFixed(3)})`; ctx.beginPath(); ctx.arc(x, y, 0.7 + near, 0, TAU); ctx.fill(); }
        continue;
      }
      const [col, v] = l > t ? [RGB[liveCol[k]], l] : [lerpRGB(COOL, WARM, t * t), t];
      const breathe = 0.92 + 0.08 * Math.sin(now / 1400 + c * 0.21 + r * 0.17);
      ctx.fillStyle = rgba(col, Math.min(0.85, (0.12 + 0.38 * v) * (1 + 1.2 * near) * breathe));
      ctx.beginPath(); ctx.arc(x, y, (0.55 + 1.5 * v) * (1 + 0.4 * near), 0, TAU); ctx.fill();
    }
    for (const a of ants) {
      ctx.fillStyle = rgba(RGB[a.color], Math.min(1, 0.7 + 0.3 * nearness(a.x, a.y)));
      ctx.beginPath(); ctx.arc(a.x, a.y, 2.4, 0, TAU); ctx.fill();
    }
    ctx.lineWidth = 1.2;
    for (const q of marks) {
      if (q.s < 0.02) continue;
      ctx.strokeStyle = rgba(RGB[q.color], q.s * Math.min(1, 0.8 + 0.2 * nearness(q.x, q.y)));
      ctx.beginPath(); ctx.arc(q.x, q.y, 4 * q.s, 0, TAU); ctx.stroke();
    }
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt, now);
    render(now);
    raf = requestAnimationFrame(frame);
  }

  function start() {
    cancelAnimationFrame(raf);
    if (!build()) return;
    if (reduce) { render(0); return; }
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse") return;
    const b = canvas.getBoundingClientRect();
    mouse = { x: e.clientX - b.left, y: e.clientY - b.top };
  });
  document.documentElement.addEventListener("pointerleave", () => { mouse = null; });
  addEventListener("pagehide", save);
  // fig. 1 persists across page swaps: start the morph the moment a link is clicked,
  // not after the new page has loaded; save once the swap has set the new path.
  document.addEventListener("astro:before-preparation", e => {
    if (n && e.to.pathname !== location.pathname) { morphToFresh(); last = performance.now(); }
  });
  document.addEventListener("astro:after-swap", save);
  // Coming back to the tab after being away a moment: change the map.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { hiddenAt = Date.now(); save(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 1000 && n) { morphToFresh(); last = performance.now(); }
  });

  let resizeTimer = 0, seen = false;
  new ResizeObserver(() => {
    if (!seen) { seen = true; return; }        // the initial observation; start() runs below
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(start, 150);
  }).observe(canvas);
  start();
}
