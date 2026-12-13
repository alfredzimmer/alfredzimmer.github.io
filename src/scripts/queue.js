// fig. 1: an open Jackson network of M/M/1 queues, drawn as a quiet halftone dot field.
// Customers pour in from fixed taps on the left edge as Poisson streams, wait in line,
// take an exponential service time, then are routed down one of the station's lanes: on to
// another station, or out into one of the fixed sinks on the right edge. Each lane is
// drawn as dots whose size and warmth grow with the flow along it, from solving the
// traffic equations λ = γ + λP. By Jackson's theorem the stationary joint distribution of
// queue lengths is a product of geometrics, P(n) = Π (1 − ρᵢ) ρᵢ^nᵢ, so a new network
// starts already "warm" by sampling each queue from its own geometric law.
// The lanes form a planar graph: they never cross, never run through another node, and
// point rightward, so every station is fed from a tap and drains to a sink.
// The arrival rate swells and ebbs on a slow cycle, so the loads ρ drift past 1 at the
// peak: lines build up, the lanes warm, then everything drains again. Each service
// completion sends out a ripple. Clicking beside the text adds a station (the oldest goes
// past MAXN) and the lanes are rebuilt.
// A network is kept for 5 minutes across refreshes (localStorage). Switching between pages,
// or coming back to the browser tab, morphs it into a fresh one with the same number of
// stations: each slides to a new spot and the old lanes fade into the new ones. The taps
// and sinks never move.
import { PALETTE, RGB, COOL, WARM, MONO, TAU, rgba, lerp, lerpRGB, prefersReducedMotion, isDark } from "./palette.js";

const S = 9;                                   // dot pitch in px
const SPEED = 96, LENS = 170;
const PERIOD = 26, AMP = 0.38;                 // the arrival rate swells and ebbs (a rush hour) every PERIOD s
const MAXN = 12, TAPS = 2, RING = 11, SLOT = 6.5, MAXQ = 9;
const CLEAR = 14, MINANGLE = 14 * Math.PI / 180;   // a lane keeps this far from other nodes and lanes
const STORE = "queue-v3", TTL = 5 * 60 * 1000, MORPH = 1600;
const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const expo = rate => -Math.log(1 - Math.random()) / rate;
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const nearest = (list, p) => list.reduce((b, q) => (dist(q, p) < dist(b, p) ? q : b));

// A stable weight in [0.5, 1.5) for the lane between two nodes, so rebuilding the lanes
// after a click does not reshuffle the flows on the lanes that stay.
function weight(a, b) {
  let h = 2166136261;
  for (const ch of `${a}>${b}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return 0.5 + ((h >>> 0) % 1000) / 1000;
}

/* ---------- lanes: a planar, rightward graph ---------- */

// Do segments ab and cd properly cross (touching at a shared end does not count)?
function crosses(a, b, c, d) {
  if (a === c || a === d || b === c || b === d) return false;
  const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}

function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

// Wires the stations into lanes. Each station's `out` becomes [{ j, p }]: j ≥ 0 is another
// station, j < 0 is sink −1 − j. Returns the tap lanes as [{ k, to }] (tap k → station),
// flagged `forced` if some station could only be reached or left by a lane that is not clean.
//  1. each tap takes the nearest free station it can reach cleanly;
//  2. every other rightward lane is tried shortest first and kept if it is clean (crosses
//     no lane, passes no other node, opens up from the lanes it shares an end with) and
//     the station has fewer than two lanes out (and the target fewer than two in);
//  3. any station still without a lane in or out gets its shortest clean one, caps aside.
// Lanes only ever point rightward, so following lanes from any station ends in a sink and
// following them backwards ends at a tap: no customer is trapped and no station starves.
function wire(st, taps) {
  const src = taps.src.map((t, k) => ({ ...t, kind: "src", k, id: `in${k}` }));
  const snk = taps.snk.map((t, k) => ({ ...t, kind: "snk", k, id: `out${k}` }));
  const sts = st.map((s, i) => ({ x: s.x, y: s.y, kind: "st", i, id: `s${s.seq}` }));
  const all = [...src, ...sts, ...snk];
  const lanes = [], outN = new Map(), inN = new Map();
  let forced = false;                                   // a last-resort lane that is not clean
  const deg = (m, v) => m.get(v) ?? 0;

  const clean = (u, v) => {
    if (lanes.some(([a, b]) => (a === u && b === v) || (a === v && b === u))) return false;
    if (all.some(w => w !== u && w !== v && segDist(w, u, v) < CLEAR)) return false;
    for (const [a, b] of lanes) {
      if (crosses(u, v, a, b)) return false;
      // Lanes sharing an end must open up from each other, or they would run as one.
      const shared = a === u || b === u ? u : a === v || b === v ? v : null;
      if (shared) {
        const o1 = shared === u ? v : u, o2 = a === shared ? b : a;
        const ang = Math.abs(Math.atan2(o1.y - shared.y, o1.x - shared.x) - Math.atan2(o2.y - shared.y, o2.x - shared.x));
        if (Math.min(ang, TAU - ang) < MINANGLE) return false;
      }
    }
    return true;
  };
  const add = (u, v) => { lanes.push([u, v]); outN.set(u, deg(outN, u) + 1); inN.set(v, deg(inN, v) + 1); };

  // 1. taps
  const fed = new Set();
  for (const t of src) {
    const order = [...sts].sort((a, b) => dist(a, t) - dist(b, t));
    const v = order.find(v => !fed.has(v) && clean(t, v)) ?? order.find(v => clean(t, v)) ?? order[0];
    if (v) { add(t, v); fed.add(v); }
  }
  // 2. shortest first, rightward, within the caps
  const cand = [];
  for (const u of sts) for (const v of [...sts, ...snk]) if (v !== u && v.x > u.x + 4) cand.push([dist(u, v), u, v]);
  cand.sort((a, b) => a[0] - b[0]);
  for (const [, u, v] of cand)
    if (deg(outN, u) < 2 && (v.kind === "snk" || deg(inN, v) < 2) && clean(u, v)) add(u, v);
  // 3. nobody left without a way in or out
  for (const s of sts) {
    if (!deg(inN, s)) {
      const c = cand.filter(([, , v]) => v === s);
      const pick = c.find(([, u]) => clean(u, s));
      if (pick) add(pick[1], s);
      else {
        // Nothing to its left can reach it cleanly: a tap can, or else the nearest lane in.
        const t = [...src].sort((a, b) => dist(a, s) - dist(b, s)).find(t => clean(t, s));
        if (t) add(t, s); else { forced = true; add(c.length ? c[0][1] : nearest(src, s), s); }
      }
    }
    if (!deg(outN, s)) {
      const c = cand.filter(([, u]) => u === s);
      const pick = c.find(([, , v]) => clean(s, v));
      if (!pick) forced = true;
      add(s, (pick ?? c[0])?.[2] ?? nearest(snk, s));
    }
  }

  st.forEach(s => { s.out = []; });
  const feeds = [];
  for (const [u, v] of lanes) {
    if (u.kind === "src") { feeds.push({ k: u.k, to: v.i }); continue; }
    st[u.i].out.push({ j: v.kind === "snk" ? -1 - v.k : v.i, w: weight(u.id, v.id) });
  }
  for (const s of st) {
    const W = s.out.reduce((t, o) => t + o.w, 0);
    s.out = s.out.map(o => ({ j: o.j, p: o.w / W }));
  }
  feeds.forced = forced;
  return feeds;
}

// Each tap pours G / TAPS customers a second, split evenly over its lanes.
const tapRate = (feeds, f, G) => G / TAPS / feeds.filter(g => g.k === f.k).length;

// Traffic equations λⱼ = γⱼ + Σᵢ λᵢ pᵢⱼ, by fixed-point iteration (every path ends in a
// sink, so this converges). Each station keeps its load ρ: μ = λ / ρ.
function solve(st, feeds, G) {
  const gamma = st.map(() => 0);
  for (const f of feeds) gamma[f.to] += tapRate(feeds, f, G);
  let lam = gamma.slice();
  for (let it = 0; it < 200; it++) {
    const nx = gamma.slice();
    st.forEach((s, i) => s.out.forEach(({ j, p }) => { if (j >= 0) nx[j] += lam[i] * p; }));
    lam = nx;
  }
  st.forEach((s, i) => { s.lam = lam[i]; s.mu = Math.max(lam[i], 1e-3) / s.rho; });
}

// Where each station's line forms and its label sits (in the widest gap between its
// lanes, so neither lies on one), and the flow on every lane, for stations at `pos(i)`.
function layout(st, pos, taps, feeds, G) {
  const P = st.map((_, i) => pos(i));
  const dirs = P.map(() => []);
  const segs = [];
  const lane = (a, b, f, ia, ib) => {
    segs.push([a.x, a.y, b.x, b.y, f]);
    if (ia >= 0) dirs[ia].push(Math.atan2(b.y - a.y, b.x - a.x));
    if (ib >= 0) dirs[ib].push(Math.atan2(a.y - b.y, a.x - b.x));
  };
  for (const f of feeds) lane(taps.src[f.k], P[f.to], tapRate(feeds, f, G), -1, f.to);
  st.forEach((s, i) => s.out.forEach(({ j, p }) =>
    lane(P[i], j >= 0 ? P[j] : taps.snk[-1 - j], s.lam * p, i, j >= 0 ? j : -1)));
  const geo = P.map((p, i) => {
    const a = dirs[i].slice().sort((x, y) => x - y);
    let qa = -Math.PI / 2, gap = TAU;
    if (a.length) {
      gap = -1;
      for (let k = 0; k < a.length; k++) {
        const g = (k + 1 < a.length ? a[k + 1] : a[0] + TAU) - a[k];
        if (g > gap) { gap = g; qa = a[k] + g / 2; }
      }
    }
    const la = qa + Math.min(gap, Math.PI) * 0.32;      // label: in the same gap, off the line
    return { x: p.x, y: p.y, qx: Math.cos(qa), qy: Math.sin(qa), lx: p.x + Math.cos(la) * 17, ly: p.y + Math.sin(la) * 17, la };
  });
  let mx = 0;
  for (const q of segs) mx = Math.max(mx, q[4]);
  for (const q of segs) q[4] = 0.45 + 0.55 * Math.sqrt(q[4] / (mx || 1));
  return { geo, segs };
}

export function initQueue() {
  const fig = document.querySelector("[data-queue]");
  if (!fig) return;
  const canvas = fig.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const reduce = prefersReducedMotion();

  let W = 0, H = 0, cols = 0, rows = 0, trail, live, liveCol;
  let st = [], geo = [], segs = [], n = 0, G = 2.5, taps = { src: [], snk: [] }, feeds = [], tapNext = [];
  let queues = [], rem = [], tot = [], movers = [];
  let pulses = [], clock = Math.random() * PERIOD;
  let morph = null, hiddenAt = 0, mouse = null, lens = 0, raf = 0, last = 0;

  // Arrival-rate multiplier now; every station's load ρ rides along with it.
  const surge = () => 1 + AMP * Math.sin(TAU * clock / PERIOD);

  /* ---------- the network ---------- */

  // Fresh stations, placed again (up to 30 times) until every lane can be clean.
  function freshNet(count) {
    const target = count || randInt(4, Math.max(5, Math.min(8, Math.round(W * H / 55000))));
    G = 2 + 1.2 * Math.random();
    for (let tries = 0; tries < 30; tries++) {
      place(target);
      rewire();
      if (!feeds.forced) break;
    }
  }

  function place(target) {
    const pad = 64, pts = [];
    // Spread them out; the spacing relaxes as tries run out, so exactly `target` always fit.
    for (let t = 0; pts.length < target && t < 40000; t++) {
      const minD = Math.sqrt(W * H / target) * 0.6 * (1 - t / 40000);
      const p = { x: pad + Math.random() * (W - 2 * pad), y: pad * 0.6 + Math.random() * (H - 1.2 * pad) };
      if (pts.some(q => dist(q, p) < minD)) continue;
      pts.push(p);
    }
    st = pts.map((p, i) => ({ x: p.x, y: p.y, color: i % PALETTE.length, seq: i, rho: 0.62 + 0.22 * Math.random(), out: [] }));
  }

  // Rebuild the lanes for the stations where they are now, then the flows on them.
  function rewire() {
    n = st.length;
    feeds = wire(st, taps);
    solve(st, feeds, G);
    ({ geo, segs } = layout(st, i => st[i], taps, feeds, G));
    tapNext = feeds.map(f => expo(tapRate(feeds, f, G) * surge()));
  }

  // A click adds a station with a random ρ; past MAXN the oldest one goes first (FIFO),
  // taking its load with it: its line and whoever was on the way to it simply vanish.
  function removeOldest() {
    let r = 0;
    for (let i = 1; i < n; i++) if (st[i].seq < st[r].seq) r = i;
    const gone = st[r];
    movers = movers.filter(c => c.to !== r);
    for (const c of movers) if (c.to > r) c.to--;
    for (const a of [st, queues, rem, tot]) a.splice(r, 1);
    pulses.push({ x: gone.x, y: gone.y, color: gone.color, t: 0 });
  }

  function addStation(x, y) {
    if (!n || morph) return;
    if ([...st, ...taps.src, ...taps.snk].some(s => dist(s, { x, y }) < 36)) return;
    if (n >= MAXN) removeOldest();
    const used = new Set(st.map(s => s.color));
    const color = [...PALETTE.keys()].find(c => !used.has(c)) ?? randInt(0, PALETTE.length - 1);
    const s = { x, y, color, seq: Math.max(...st.map(s => s.seq)) + 1, rho: 0.55 + 0.4 * Math.random(), out: [] };
    st.push(s);
    queues.push([]); tot.push(1); rem.push(1);
    rewire();
    // If the click spot leaves it no clean lane in or out, nudge it a little until one opens.
    for (let k = 0; feeds.forced && k < 24; k++) {
      const a = k * 2.4, r = 8 + k * 1.2;
      s.x = Math.min(W - 24, Math.max(24, x + Math.cos(a) * r)); s.y = Math.min(H - 16, Math.max(16, y + Math.sin(a) * r));
      rewire();
    }
    if (feeds.forced) { s.x = x; s.y = y; rewire(); }
    ({ x, y } = s);
    pulses.push({ x, y, color, t: 0 }, { x, y, color, t: -0.3 });
    rasterTrails();
    save();
    if (reduce) render(0);
  }

  // Start from the stationary law: each queue an independent geometric(ρᵢ) length.
  function seed() {
    movers = [];
    queues = st.map((s, i) => {
      let len = 0;
      const rho = Math.min(0.95, s.rho * surge());
      while (len < 14 && Math.random() < rho) len++;
      return Array.from({ length: reduce ? Math.min(len, MAXQ + 1) : len }, (_, k) => ({ ...slot(i, k), color: randInt(0, PALETTE.length - 1) }));
    });
    tot = st.map(s => expo(s.mu));
    rem = tot.slice();
    pulses = [];
  }

  function slot(i, k) {
    const g = geo[i], r = k === 0 ? 0 : RING + (Math.min(k, MAXQ) - 0.5) * SLOT;
    return { x: g.x + g.qx * r, y: g.y + g.qy * r };
  }

  function join(i, c) {
    if (!queues[i].length) { tot[i] = rem[i] = expo(st[i].mu); }
    queues[i].push(c);
  }

  /* ---------- cache, morph ---------- */

  function load() {
    try {
      const c = JSON.parse(localStorage.getItem(STORE) || "null");
      if (!c || Date.now() - c.t > TTL || !Array.isArray(c.st) || !c.st.length || !(c.W >= 200 && c.H >= 200) || !(c.G > 0)) return null;
      // Same network on a slightly different canvas (a scrollbar, a resize): stretch it to fit.
      const sx = W / c.W, sy = H / c.H;
      c.st = c.st.map(q => ({ ...q, x: q.x * sx, y: q.y * sy, out: [] }));
      return c;
    } catch { return null; }
  }

  // The timestamp is when this network first appeared, so it expires 5 minutes after that.
  // Only the stations are kept; the lanes are rebuilt from where they stand.
  let bornAt = Date.now();
  function save() {
    if (!n || W < 200 || H < 200) return;
    const keep = st.map(({ x, y, color, seq, rho }) => ({ x, y, color, seq, rho }));
    try { localStorage.setItem(STORE, JSON.stringify({ t: bornAt, path: location.pathname, W, H, G, st: keep })); } catch {}
  }

  // Swap in a fresh network with as many stations, sliding each old one onto a new one.
  function morphToFresh() {
    if (!n || W < 200 || H < 200) return;                 // fig. 1 is hidden (narrow screens)
    const from = st.map(s => ({ ...s })), fromFeeds = feeds, fromG = G;
    freshNet(n);
    bornAt = Date.now();
    save();
    if (reduce) { seed(); rasterTrails(); render(0); return; }
    const pairs = [];
    for (let i = 0; i < from.length; i++) for (let j = 0; j < n; j++) pairs.push([dist(from[i], st[j]), i, j]);
    pairs.sort((p, q) => p[0] - q[0]);
    const oldTo = new Array(from.length).fill(-1), newFrom = new Array(n).fill(-1);
    for (const [, i, j] of pairs) if (oldTo[i] < 0 && newFrom[j] < 0) { oldTo[i] = j; newFrom[j] = i; }
    morph = { from, fromFeeds, fromG, oldTo, newFrom, t0: performance.now() };
    queues = st.map(() => []); movers = []; live.fill(0);
  }

  function build() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    if (W < 200 || H < 200) { n = 0; st = []; queues = []; movers = []; morph = null; return false; }
    cols = Math.ceil(W / S) + 1; rows = Math.ceil(H / S) + 1;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    trail = new Float32Array(cols * rows);
    live = new Float32Array(cols * rows);
    liveCol = new Uint8Array(cols * rows);
    morph = null;
    // Taps down the left edge, sinks down the right, evenly spaced.
    const at = x => Array.from({ length: TAPS }, (_, k) => ({ x, y: H * (k + 1) / (TAPS + 1) }));
    taps = { src: at(12), snk: at(W - 12) };

    const cached = load();
    if (cached) { st = cached.st; G = cached.G; rewire(); bornAt = cached.t; }
    else { freshNet(); bornAt = Date.now(); }
    seed();
    rasterTrails();
    // Arrived from the other page: start from the network it was showing, then change it.
    if (cached && cached.path !== location.pathname) morphToFresh();
    save();
    return true;
  }

  // One morph frame: both networks share the moving stations, the old lanes fading out as
  // the new ones fade in.
  function morphFrame(now) {
    const e = ease(Math.min(1, (now - morph.t0) / MORPH)), { from, fromFeeds, fromG, oldTo, newFrom } = morph;
    const oldPos = i => { const c = from[i], j = oldTo[i]; return j < 0 ? c : { x: lerp(c.x, st[j].x, e), y: lerp(c.y, st[j].y, e) }; };
    const newPos = j => { const c = st[j], i = newFrom[j]; return i < 0 ? c : { x: lerp(from[i].x, c.x, e), y: lerp(from[i].y, c.y, e) }; };
    trail.fill(0);
    const draw = (net, pos, fd, g, v) => { if (v > 0.02) for (const q of layout(net, pos, taps, fd, g).segs) stroke(trail, q[0], q[1], q[2], q[3], q[4] * v, S * 1.6); };
    draw(from, oldPos, fromFeeds, fromG, 1 - e);
    draw(st, newPos, feeds, G, e);
    const marks = [];
    from.forEach((c, i) => { if (oldTo[i] < 0) marks.push({ ...c, s: 1 - e }); });
    st.forEach((c, j) => marks.push({ ...newPos(j), color: c.color, s: newFrom[j] < 0 ? e : 1 }));
    if (e >= 1) { morph = null; seed(); rasterTrails(); }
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
    for (const q of segs) stroke(trail, q[0], q[1], q[2], q[3], q[4], S * 1.6);
  }

  // Move toward (tx, ty) at SPEED; true once there.
  function step(c, tx, ty, dt) {
    const dx = tx - c.x, dy = ty - c.y, d = Math.hypot(dx, dy), s = SPEED * dt;
    if (d <= s) { c.x = tx; c.y = ty; return true; }
    c.x += dx / d * s; c.y += dy / d * s;
    return false;
  }

  function wake(c) {
    const c0 = Math.round(c.x / S), r0 = Math.round(c.y / S);
    for (let r = r0 - 1; r <= r0 + 1; r++) for (let cc = c0 - 1; cc <= c0 + 1; cc++) {
      if (cc < 0 || r < 0 || cc >= cols || r >= rows) continue;
      const k = r * cols + cc, f = Math.max(0, 1 - Math.hypot(cc * S - c.x, r * S - c.y) / (S * 1.7));
      if (f > live[k]) { live[k] = f; liveCol[k] = c.color; }
    }
  }

  function update(dt) {
    if (!morph) {
      clock += dt;
      // Poisson arrivals: each tap pours customers down its lanes.
      feeds.forEach((f, k) => {
        tapNext[k] -= dt;
        while (tapNext[k] <= 0) {
          const t = taps.src[f.k];
          movers.push({ x: t.x, y: t.y, to: f.to, near: false, color: randInt(0, PALETTE.length - 1) });
          tapNext[k] += expo(tapRate(feeds, f, G) * surge());
        }
      });
      // Service completions, then routing down lane j with probability pᵢⱼ.
      for (let i = 0; i < n; i++) {
        if (!queues[i].length || (rem[i] -= dt) > 0) continue;
        const c = queues[i].shift();
        let u = Math.random(), to = st[i].out[st[i].out.length - 1]?.j ?? -1;
        for (const o of st[i].out) if ((u -= o.p) < 0) { to = o.j; break; }
        c.to = to; c.near = false;
        movers.push(c);
        pulses.push({ x: geo[i].x, y: geo[i].y, color: st[i].color, t: 0 });
        if (queues[i].length) tot[i] = rem[i] = expo(st[i].mu);
      }
    }
    // Customers keep to the lane until they reach the station, then step round to the
    // back of its line; leavers walk into their sink. Only travel along a lane leaves a
    // wake: stepping into or along a line does not.
    movers = movers.filter(c => {
      if (c.to < 0) { wake(c); const t = taps.snk[-1 - c.to]; return !step(c, t.x, t.y, dt); }
      const g = geo[c.to];
      if (!c.near) { wake(c); step(c, g.x, g.y, dt); if (dist(c, g) < RING + 4) c.near = true; return true; }
      const t = slot(c.to, queues[c.to].length);
      if (step(c, t.x, t.y, dt)) { join(c.to, c); return false; }
      return true;
    });
    queues.forEach((q, i) => q.forEach((c, k) => { const t = slot(i, k); step(c, t.x, t.y, dt); }));
    pulses = pulses.filter(p => (p.t += dt / 0.9) < 1);
    const decay = 0.22 ** dt;
    for (let k = 0; k < live.length; k++) live[k] = live[k] > 0.01 ? live[k] * decay : 0;
    lens += ((mouse ? 1 : 0) - lens) * Math.min(1, dt * 4);
  }

  function render(now) {
    const marks = morph ? morphFrame(now) : st.map(c => ({ ...c, s: 1 }));
    ctx.clearRect(0, 0, W, H);
    const ink = isDark() ? "200,198,192" : "56,56,56";
    const mx = mouse ? mouse.x : -1e4, my = mouse ? mouse.y : -1e4;
    const flow = morph ? 1 : 0.8 + 0.25 * (surge() - 1) / AMP;   // lanes warm up in the rush
    const nearness = (x, y) => lens * Math.max(0, 1 - Math.hypot(x - mx, y - my) / LENS) ** 2;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const k = r * cols + c, x = c * S, y = r * S, t = trail[k], l = live[k];
      if (t * flow < 0.05 && l < 0.05) continue;
      const near = nearness(x, y);
      const tl = Math.min(1, t * flow), [col, v] = l > tl ? [RGB[liveCol[k]], l] : [lerpRGB(COOL, WARM, tl * tl), tl];
      const breathe = 0.92 + 0.08 * Math.sin(now / 1400 + c * 0.21 + r * 0.17);
      ctx.fillStyle = rgba(col, Math.min(0.85, (0.12 + 0.38 * v) * (1 + 1.2 * near) * breathe));
      ctx.beginPath(); ctx.arc(x, y, (0.55 + 1.5 * v) * (1 + 0.4 * near), 0, TAU); ctx.fill();
    }
    const dot = (c, r, a) => {
      ctx.fillStyle = rgba(RGB[c.color], Math.min(1, a + 0.3 * nearness(c.x, c.y)));
      ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, TAU); ctx.fill();
    };
    for (const c of movers) dot(c, 2.4, 0.7 * (c.to < 0 ? Math.min(1, dist(c, taps.snk[-1 - c.to]) / 30) : 1));
    queues.forEach(q => q.forEach((c, k) => { if (k <= MAXQ) dot(c, k ? 2.1 : 2.4, k ? 0.6 : 0.85); }));
    ctx.lineWidth = 1.2;
    for (const q of marks) {
      if (q.s < 0.02) continue;
      ctx.strokeStyle = rgba(RGB[q.color], q.s * Math.min(1, 0.8 + 0.2 * nearness(q.x, q.y)));
      ctx.beginPath(); ctx.arc(q.x, q.y, 4.5 * q.s, 0, TAU); ctx.stroke();
    }
    // Taps (in, with their live arrival rate) and sinks (out): fixed, drawn as filled rings.
    ctx.font = `9px ${MONO}`;
    ctx.textBaseline = "middle";
    for (const [list, side] of [[taps.src, 1], [taps.snk, -1]]) for (const t of list) {
      const near = nearness(t.x, t.y);
      ctx.strokeStyle = `rgba(${ink},${(0.55 + 0.3 * near).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(t.x, t.y, 5, 0, TAU); ctx.stroke();
      ctx.fillStyle = `rgba(${ink},${(0.45 + 0.3 * near).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(t.x, t.y, 2.2, 0, TAU); ctx.fill();
      ctx.textAlign = side > 0 ? "left" : "right";
      ctx.fillText(side > 0 ? `in γ ${(G / TAPS * surge()).toFixed(2)}` : "out", t.x - 4 * side, t.y + 15);
    }
    if (morph) return;
    for (const p of pulses) {
      if (p.t < 0) continue;
      ctx.strokeStyle = rgba(RGB[p.color], 0.5 * (1 - p.t) ** 1.5);
      ctx.beginPath(); ctx.arc(p.x, p.y, 4.5 + 16 * ease(p.t), 0, TAU); ctx.stroke();
    }
    // Service progress around each busy station, and its load ρ beside it.
    st.forEach((s, i) => {
      const g = geo[i];
      if (queues[i].length) {
        ctx.strokeStyle = rgba(RGB[s.color], 0.55);
        ctx.beginPath(); ctx.arc(g.x, g.y, 7.5, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - rem[i] / tot[i])); ctx.stroke();
      }
      const near = nearness(g.x, g.y), rho = s.rho * surge(), over = rho >= 1;
      ctx.fillStyle = over ? rgba(WARM, 0.55 + 0.35 * near) : `rgba(${ink},${(0.4 + 0.4 * near).toFixed(3)})`;
      const cx = Math.cos(g.la);
      ctx.textAlign = cx > 0.35 ? "left" : cx < -0.35 ? "right" : "center";
      ctx.fillText(`ρ ${over ? rho.toFixed(2) : rho.toFixed(2).slice(1)}`, g.lx, g.ly);
    });
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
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
  // Clicks on the figure's empty page area (not on links or controls) add a station.
  document.addEventListener("click", e => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.defaultPrevented) return;
    if (e.target.closest?.("a, button, input, textarea, select, label, summary, [role=button], .project-card")) return;
    if (String(getSelection?.() || "")) return;
    const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    if (x < 16 || y < 16 || x > W - 16 || y > H - 16) return;
    addStation(x, y);
  });
  addEventListener("pagehide", save);
  // fig. 1 persists across page swaps: start the morph the moment a link is clicked,
  // not after the new page has loaded; save once the swap has set the new path.
  document.addEventListener("astro:before-preparation", e => {
    if (n && e.to.pathname !== location.pathname) { morphToFresh(); last = performance.now(); }
  });
  document.addEventListener("astro:after-swap", save);
  // Coming back to the tab after being away a moment: change the network.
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
