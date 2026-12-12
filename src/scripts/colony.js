// fig. 1: an ant colony looking for a short tour through a handful of cities (ant colony
// optimization on the travelling salesman problem), drawn as a quiet halftone dot field.
// Pheromone on each edge is drawn as dots whose size and warmth grow with its strength;
// every page load draws a fresh map: new cities, a new number of them, and a new colony size.
import { PALETTE, RGB, COOL, WARM, TAU, rgba, lerp, lerpRGB, prefersReducedMotion, isDark } from "./palette.js";

const S = 9;                                   // dot pitch in px
const ALPHA = 1, BETA = 3, RHO = 0.04, ELITE = 3;
const SPEED = 26, LENS = 170;
const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));

export function initColony() {
  const fig = document.querySelector("[data-colony]");
  if (!fig) return;
  const canvas = fig.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const reduce = prefersReducedMotion();

  let W = 0, H = 0, cols = 0, rows = 0, trail, live, liveCol;
  let cities = [], ants = [], tau = [], D = [], n = 0, best = { len: Infinity, tour: null }, tours = 0;
  let antCount = randInt(4, 9), mouse = null, lens = 0, trailDirty = false, lastTrail = 0, raf = 0, last = 0;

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

  /* ---------- setup ---------- */

  function build() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    if (W < 200 || H < 200) return false;
    cols = Math.ceil(W / S) + 1; rows = Math.ceil(H / S) + 1;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    trail = new Float32Array(cols * rows);
    live = new Float32Array(cols * rows);
    liveCol = new Uint8Array(cols * rows);

    {
      // anywhere from 7 cities up to what the canvas comfortably fits (at most 18)
      const target = randInt(7, Math.max(8, Math.min(18, Math.round(W * H / 42000))));
      const minD = Math.sqrt(W * H / target) * 0.62, pad = 12;
      cities = [];
      for (let t = 0; cities.length < target && t < 20000; t++) {
        const x = pad + Math.random() * (W - 2 * pad), y = pad + Math.random() * (H - 2 * pad);
        if (cities.some(q => Math.hypot(q.x - x, q.y - y) < minD)) continue;
        cities.push({ x, y, color: cities.length % PALETTE.length });
      }
      n = cities.length;
      tau = cities.map(() => new Array(n).fill(1));
      best = { len: Infinity, tour: null }; tours = 0;
    }
    D = cities.map(a => cities.map(b => Math.hypot(a.x - b.x, a.y - b.y) || 1));
    // Warm start so a loop is already visible: run colony iterations without animating them.
    const warm = reduce ? 120 : 60;
    while (tours < warm * Math.ceil(n / 2)) finishTour(constructTour((Math.random() * n) | 0));
    spawnAnts();
    rasterTrails();
    trailDirty = false;
    return true;
  }

  /* ---------- drawing ---------- */

  // Anti-aliased segment into the dot field: each dot keeps the max of v * falloff(distance).
  function stroke(field, ax, ay, bx, by, v, width) {
    const len = Math.hypot(bx - ax, by - ay), steps = Math.ceil(len / (S * 0.5));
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
    if (trailDirty && now - lastTrail > 400) { rasterTrails(); trailDirty = false; lastTrail = now; }
  }

  function render(now) {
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
    for (const q of cities) {
      ctx.strokeStyle = rgba(RGB[q.color], Math.min(1, 0.8 + 0.2 * nearness(q.x, q.y)));
      ctx.beginPath(); ctx.arc(q.x, q.y, 4, 0, TAU); ctx.stroke();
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

  let resizeTimer = 0, seen = false;
  new ResizeObserver(() => {
    if (!seen) { seen = true; return; }        // the initial observation; start() runs below
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(start, 150);
  }).observe(canvas);
  start();
}
