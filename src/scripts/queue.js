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
// completion sends out a ripple.
// Clicking beside the text splices a station into the nearest lane (hovering previews
// the bend). By Burke's theorem the departures of a stable M/M/1 queue are Poisson at its
// arrival rate, so a station added in series leaves every other flow unchanged: only the
// clicked lane moves, plucked out to the click point. Clicking a station removes it the
// reverse way, its lanes straightening back into one; past MAXN the oldest removable
// station makes room. Customers ride along their lane, so they stay on it as it moves.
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
const SNAP = 140, GAP = 34, HIT = 16;          // click reach from a lane, room around nodes, station hit radius
const ADD_T = 0.75, REMOVE_T = 0.6;            // splice / unsplice animation lengths in s
const STORE = "queue-v4", TTL = 5 * 60 * 1000, MORPH = 1600;
const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const expo = rate => -Math.log(1 - Math.random()) / rate;
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const backOut = (t, s = 1.70158) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
const clamp01 = t => Math.max(0, Math.min(1, t));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const nearest = (list, p) => list.reduce((b, q) => (dist(q, p) < dist(b, p) ? q : b));
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

// A stable weight in [0.5, 1.5) for the lane between two nodes.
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
// The same, for lanes whose ends are {x, y, id}: a shared end is matched by id.
function crossesId(a, b, c, d) {
  if (a.id === c.id || a.id === d.id || b.id === c.id || b.id === d.id) return false;
  const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}

function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
// Where p falls along ab: 0 at a, 1 at b.
function projT(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1;
  return ((p.x - a.x) * dx + (p.y - a.y) * dy) / L;
}

// Wires a fresh network's stations into lanes. Each station's `out` becomes [{ j, p }]:
// j ≥ 0 is another station, j < 0 is sink −1 − j. Returns the tap lanes as [{ k, to, p }]
// (tap k → station, taken with probability p), flagged `forced` if some station could
// only be reached or left by a lane that is not clean.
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
  // Each tap splits its stream evenly over its lanes to begin with.
  for (const f of feeds) f.p = 1 / feeds.filter(g => g.k === f.k).length;
  feeds.forced = forced;
  return feeds;
}

// Each tap pours G / TAPS customers a second, split over its lanes.
const tapRate = (f, G) => G / TAPS * f.p;

// Traffic equations λⱼ = γⱼ + Σᵢ λᵢ pᵢⱼ, by fixed-point iteration (every path ends in a
// sink, so this converges). Each station keeps its load ρ: μ = λ / ρ.
function solve(st, feeds, G) {
  const gamma = st.map(() => 0);
  for (const f of feeds) gamma[f.to] += tapRate(f, G);
  let lam = gamma.slice();
  for (let it = 0; it < 200; it++) {
    const nx = gamma.slice();
    st.forEach((s, i) => s.out.forEach(({ j, p }) => { if (j >= 0) nx[j] += lam[i] * p; }));
    lam = nx;
  }
  st.forEach((s, i) => { s.lam = lam[i]; s.mu = Math.max(lam[i], 1e-3) / s.rho; });
}

// Takes station r out, joining each lane in to each lane out (their probabilities
// multiply), so every λ elsewhere is unchanged. Changes st in place; returns the feeds.
function unsplice(st, feeds, r) {
  const outs = st[r].out;
  st.forEach((u, i) => {
    if (i === r) return;
    const e = u.out.find(o => o.j === r);
    if (!e) return;
    u.out = u.out.filter(o => o !== e);
    for (const o of outs) {
      const m = u.out.find(q => q.j === o.j);
      if (m) m.p += e.p * o.p; else u.out.push({ j: o.j, p: e.p * o.p });
    }
  });
  const rest = feeds.filter(f => f.to !== r).map(f => ({ ...f }));
  for (const f of feeds.filter(f => f.to === r)) for (const o of outs) {
    const m = rest.find(g => g.k === f.k && g.to === o.j);
    if (m) m.p += f.p * o.p; else rest.push({ k: f.k, to: o.j, p: f.p * o.p });
  }
  st.splice(r, 1);
  for (const u of st) for (const o of u.out) if (o.j > r) o.j--;
  for (const f of rest) if (f.to > r) f.to--;
  return rest;
}

// Lane ends are named by key: `t<k>` a tap, `o<k>` a sink, `s<seq>` a station.
const outKey = (st, j) => (j >= 0 ? `s${st[j].seq}` : `o${-1 - j}`);

// Each station's line and label direction (in the widest gap between its lanes, so
// neither lies on one), and the flow on every lane, tagged with its end keys.
function layout(st, taps, feeds, G) {
  const dirs = st.map(() => []);
  const segs = [];
  const lane = (a, b, f, ia, ib, ka, kb) => {
    segs.push([a.x, a.y, b.x, b.y, f, ka, kb]);
    if (ia >= 0) dirs[ia].push(Math.atan2(b.y - a.y, b.x - a.x));
    if (ib >= 0) dirs[ib].push(Math.atan2(a.y - b.y, a.x - b.x));
  };
  for (const f of feeds) lane(taps.src[f.k], st[f.to], tapRate(f, G), -1, f.to, `t${f.k}`, `s${st[f.to].seq}`);
  st.forEach((s, i) => s.out.forEach(({ j, p }) =>
    lane(s, j >= 0 ? st[j] : taps.snk[-1 - j], s.lam * p, i, j >= 0 ? j : -1, `s${s.seq}`, outKey(st, j))));
  const geo = st.map((_, i) => {
    const a = dirs[i].slice().sort((x, y) => x - y);
    let qa = -Math.PI / 2, gap = TAU;
    if (a.length) {
      gap = -1;
      for (let k = 0; k < a.length; k++) {
        const g = (k + 1 < a.length ? a[k + 1] : a[0] + TAU) - a[k];
        if (g > gap) { gap = g; qa = a[k] + g / 2; }
      }
    }
    return { qa, la: qa + Math.min(gap, Math.PI) * 0.32 };   // label: in the same gap, off the line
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
  let pulses = [], clock = Math.random() * PERIOD, T = 0;
  let anims = [], dirty = true, hover = null;
  let morph = null, hiddenAt = 0, mouse = null, lens = 0, raf = 0, last = 0;

  // Arrival-rate multiplier now; every station's load ρ rides along with it.
  const surge = () => 1 + AMP * Math.sin(TAU * clock / PERIOD);
  const idx = seq => st.findIndex(s => s.seq === seq);
  const key = i => `s${st[i].seq}`;
  // Where a lane end is now: a tap, a sink, or a station (wherever it is mid-animation).
  const posOf = k => {
    if (k[0] === "t") return taps.src[+k.slice(1)];
    if (k[0] === "o") return taps.snk[+k.slice(1)];
    return st[idx(+k.slice(1))] ?? null;
  };
  const nextColor = () => {
    const used = new Set(st.map(s => s.color));
    return [...PALETTE.keys()].find(c => !used.has(c)) ?? (Math.max(...st.map(s => s.seq)) + 1) % PALETTE.length;
  };
  const pick = outs => {
    let u = Math.random();
    for (const o of outs) if ((u -= o.p) < 0) return o;
    return outs[outs.length - 1];
  };

  /* ---------- the network ---------- */

  // Fresh stations, placed again (up to 30 times) until every lane can be clean.
  function freshNet(count) {
    const target = count || randInt(4, Math.max(5, Math.min(8, Math.round(W * H / 55000))));
    G = 2 + 1.2 * Math.random();
    for (let tries = 0; tries < 30; tries++) {
      place(target);
      feeds = wire(st, taps);
      if (!feeds.forced) break;
    }
    anims = [];
    relayout(true);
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
    st = pts.map((p, i) => ({ x: p.x, y: p.y, color: i % PALETTE.length, seq: i, rho: 0.62 + 0.22 * Math.random(), out: [], scale: 1 }));
  }

  // Flows and geometry for the current lanes. Queue and label angles ease toward their
  // new direction (in update) unless `snap`.
  function relayout(snap) {
    n = st.length;
    solve(st, feeds, G);
    ({ geo, segs } = layout(st, taps, feeds, G));
    st.forEach((s, i) => { if (snap || s.qa === undefined) { s.qa = geo[i].qa; s.la = geo[i].la; } });
    if (snap) tapNext = feeds.map(f => expo(tapRate(f, G) * surge()));
    dirty = true;
  }

  // Every lane, with its ends as {x, y, id}.
  function lanes() {
    const out = [];
    const end = (p, id) => ({ x: p.x, y: p.y, id });
    feeds.forEach((f, fi) => out.push({ kind: "feed", fi, a: end(taps.src[f.k], `t${f.k}`), b: end(st[f.to], key(f.to)) }));
    st.forEach((s, i) => s.out.forEach((o, oi) => {
      const k = outKey(st, o.j);
      out.push({ kind: "out", i, oi, a: end(s, key(i)), b: end(posOf(k), k) });
    }));
    return out;
  }
  const nodes = () => [
    ...taps.src.map((t, k) => ({ x: t.x, y: t.y, id: `t${k}` })),
    ...taps.snk.map((t, k) => ({ x: t.x, y: t.y, id: `o${k}` })),
    ...st.map((s, i) => ({ x: s.x, y: s.y, id: key(i) })),
  ];

  // Is lane a→b clean: past no other node, across no lane in `set`, and opening up from
  // the lanes it shares an end with?
  function cleanSeg(a, b, set, nodeList) {
    if (nodeList.some(w => w.id !== a.id && w.id !== b.id && segDist(w, a, b) < CLEAR)) return false;
    for (const L of set) {
      if ((L.a.id === a.id && L.b.id === b.id) || (L.a.id === b.id && L.b.id === a.id)) return false;
      if (crossesId(a, b, L.a, L.b)) return false;
      const shared = L.a.id === a.id || L.b.id === a.id ? a : L.a.id === b.id || L.b.id === b.id ? b : null;
      if (shared) {
        const o1 = shared === a ? b : a, o2 = L.a.id === shared.id ? L.b : L.a;
        const ang = Math.abs(Math.atan2(o1.y - shared.y, o1.x - shared.x) - Math.atan2(o2.y - shared.y, o2.x - shared.x));
        if (Math.min(ang, TAU - ang) < MINANGLE) return false;
      }
    }
    return true;
  }

  // Can station r be taken out, its lanes in joined to its lanes out, with every new lane
  // clean? (A tap may not be joined straight to a sink.) Returns how, or null.
  function removable(r) {
    if (r < 0 || st[r].closing) return null;
    const sk = key(r);
    const ins = [
      ...feeds.filter(f => f.to === r).map(f => ({ from: `t${f.k}`, tap: true })),
      ...st.flatMap((u, i) => (u.out.some(o => o.j === r) ? [{ from: key(i), tap: false }] : [])),
    ];
    const outs = st[r].out.map(o => ({ key: outKey(st, o.j), p: o.p, sink: o.j < 0 }));
    if (!ins.length || !outs.length) return null;
    if (ins.some(i => i.tap) && outs.some(o => o.sink)) return null;
    const keep = lanes().filter(L => L.a.id !== sk && L.b.id !== sk);
    const merged = [];
    for (const i of ins) for (const o of outs) {
      if (keep.some(L => L.a.id === i.from && L.b.id === o.key)) continue;   // already a lane: it just carries more
      const A = posOf(i.from), B = posOf(o.key);
      merged.push({ a: { x: A.x, y: A.y, id: i.from }, b: { x: B.x, y: B.y, id: o.key } });
    }
    const nl = nodes().filter(w => w.id !== sk);
    for (let m = 0; m < merged.length; m++)
      if (!cleanSeg(merged[m].a, merged[m].b, [...keep, ...merged.slice(0, m)], nl)) return null;
    return { seq: st[r].seq, ins, outs, merged, bead: ins.length === 1 && outs.length === 1 };
  }

  // The lane a click at p would split: the nearest lane within SNAP that p lies beside
  // (between its ends, left to right) whose two halves, bent out to p, would be clean.
  // At MAXN it also names the oldest station that can make room without touching it.
  function candidate(p) {
    if (!n || morph || anims.length || p.x < 24 || p.y < 16 || p.x > W - 24 || p.y > H - 16) return null;
    const nl = nodes();
    if (nl.some(w => dist(w, p) < GAP)) return null;
    let victims = [];
    if (n >= MAXN) {
      victims = st.map((_, i) => i).sort((a, b) => st[a].seq - st[b].seq).map(removable).filter(Boolean);
      if (!victims.length) return null;
    }
    const all = lanes();
    const order = all.map(L => [segDist(p, L.a, L.b), L]).filter(([d]) => d <= SNAP).sort((a, b) => a[0] - b[0]);
    for (const [, L] of order) {
      if (!(L.a.x + 14 < p.x && p.x < L.b.x - 14)) continue;
      const t = projT(p, L.a, L.b);
      if (t < 0.08 || t > 0.92) continue;
      const victim = victims.find(v => L.a.id !== `s${v.seq}` && L.b.id !== `s${v.seq}`) ?? null;
      if (n >= MAXN && !victim) continue;
      const set = [...all.filter(M => M !== L), ...(victim ? victim.merged : [])];
      const P = { x: p.x, y: p.y, id: "new" };
      if (cleanSeg(L.a, P, set, nl) && cleanSeg(P, L.b, set, nl)) {
        const proj = { x: L.a.x + (L.b.x - L.a.x) * t, y: L.a.y + (L.b.y - L.a.y) * t };
        return { lane: L, p: P, proj, t, victim, color: nextColor() };
      }
    }
    return null;
  }

  function hoverAt(p) {
    if (!n || morph || anims.length) return null;
    const s = st.find(s => dist(s, p) < HIT && !s.closing);
    if (s) {
      const info = removable(idx(s.seq));
      return info ? { station: s.seq, info } : null;
    }
    const cand = candidate(p);
    return cand ? { cand } : null;
  }

  // Put a customer on lane src→dst at the point nearest where it stands; the small gap
  // left over fades out, so nobody visibly jumps.
  function reattach(m, src, dst) {
    const A = posOf(src), B = posOf(dst);
    if (!A || !B) return;
    const u = clamp01(projT(m, A, B));
    m.src = src; m.dst = dst; m.u = u; m.phase = "lane";
    m.ox = m.x - (A.x + (B.x - A.x) * u); m.oy = m.y - (A.y + (B.y - A.y) * u);
  }

  // Splice a station into the lane: it appears on the lane and springs out to the click.
  function addStation(c) {
    const { lane: L, p, proj, t, victim, color } = c;
    if (victim) startRemove(victim);
    const ns = st.length;
    const s = { x: proj.x, y: proj.y, color, seq: Math.max(...st.map(s => s.seq)) + 1, rho: 0.55 + 0.4 * Math.random(), out: [], scale: 0 };
    if (L.kind === "feed") { s.out = [{ j: feeds[L.fi].to, p: 1 }]; feeds[L.fi].to = ns; }
    else { const o = st[L.i].out[L.oi]; s.out = [{ j: o.j, p: 1 }]; o.j = ns; }
    st.push(s); queues.push([]); tot.push(1); rem.push(1);
    relayout(false);
    s.qa = geo[ns].qa; s.la = geo[ns].la;
    // Customers already on the split lane: before the split they now stop here; past it
    // they ride the second half on to where they were going.
    const sk = `s${s.seq}`;
    for (const m of movers) if (m.phase === "lane" && m.src === L.a.id && m.dst === L.b.id) {
      if (m.u < t) { m.dst = sk; m.u /= t; } else { m.src = sk; m.u = (m.u - t) / (1 - t); }
    }
    pulses.push({ x: p.x, y: p.y, color, t: 0 });
    if (reduce) { s.x = p.x; s.y = p.y; s.scale = 1; relayout(true); }
    else anims.push({ kind: "add", seq: s.seq, from: proj, to: { x: p.x, y: p.y }, t0: T, dur: ADD_T });
    save();
  }

  // Closing a station: its line walks on downstream, anyone arriving passes straight
  // through, and its lanes straighten back into one (or fade into the joined lanes).
  function startRemove(info) {
    const r = idx(info.seq), s = st[r], sk = key(r);
    s.closing = true;
    queues[r].forEach((c, k) => {
      const o = pick(info.outs);
      Object.assign(c, { phase: "lane", src: sk, dst: o.key, u: 0, ox: c.x - s.x, oy: c.y - s.y, wait: k * 0.12 });
      movers.push(c);
    });
    queues[r] = [];
    pulses.push({ x: s.x, y: s.y, color: s.color, t: 0 });
    if (reduce) { finishRemove({ seq: info.seq, info }); return; }
    if (info.bead) {
      const A = posOf(info.ins[0].from), B = posOf(info.outs[0].key);
      const t = Math.min(0.95, Math.max(0.05, projT(s, A, B)));
      anims.push({ kind: "straighten", seq: info.seq, info, from: { x: s.x, y: s.y }, to: { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t }, t0: T, dur: REMOVE_T });
    } else {
      // The joined lanes fade in as this station's own lanes fade out.
      const stC = st.map(q => ({ ...q, out: q.out.map(o => ({ ...o })) }));
      const fdC = unsplice(stC, feeds, r);
      solve(stC, fdC, G);
      const have = new Set(segs.map(q => q[5] + ">" + q[6]));
      const add = layout(stC, taps, fdC, G).segs.filter(q => !have.has(q[5] + ">" + q[6]));
      anims.push({ kind: "fade", seq: info.seq, info, add, t0: T, dur: REMOVE_T, e: 0 });
    }
  }

  function finishRemove(a) {
    const r = idx(a.seq);
    if (r < 0) return;
    const sk = key(r), { ins, outs } = a.info;
    for (const m of movers) {
      if (m.dst === sk) reattach(m, m.src === sk ? ins[0].from : m.src, pick(outs).key);
      else if (m.src === sk) reattach(m, ins[Math.floor(Math.random() * ins.length)].from, m.dst);
    }
    feeds = unsplice(st, feeds, r);
    for (const arr of [queues, rem, tot]) arr.splice(r, 1);
    tapNext = feeds.map(f => expo(tapRate(f, G) * surge()));
    relayout(false);
    save();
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
    const s = st[i], r = k === 0 ? 0 : RING + (Math.min(k, MAXQ) - 0.5) * SLOT;
    return { x: s.x + Math.cos(s.qa) * r, y: s.y + Math.sin(s.qa) * r };
  }

  function join(i, c) {
    if (!queues[i].length) { tot[i] = rem[i] = expo(st[i].mu); }
    queues[i].push(c);
  }

  /* ---------- cache, morph ---------- */

  function load() {
    try {
      const c = JSON.parse(localStorage.getItem(STORE) || "null");
      if (!c || Date.now() - c.t > TTL || !Array.isArray(c.st) || !c.st.length || !Array.isArray(c.feeds) || !(c.W >= 200 && c.H >= 200) || !(c.G > 0)) return null;
      const m = c.st.length;
      if (!c.feeds.length || c.feeds.some(f => !(f.to >= 0 && f.to < m && f.k >= 0 && f.k < TAPS))) return null;
      if (c.st.some(q => !Array.isArray(q.out) || !q.out.length || q.out.some(o => !(o.j < m && o.j >= -TAPS)))) return null;
      // Same network on a slightly different canvas (a scrollbar, a resize): stretch it to
      // fit. Stretching keeps the lanes from crossing, so the saved lanes still hold.
      const sx = W / c.W, sy = H / c.H;
      c.st = c.st.map(q => ({ ...q, x: q.x * sx, y: q.y * sy, scale: 1 }));
      return c;
    } catch { return null; }
  }

  // The timestamp is when this network first appeared, so it expires 5 minutes after that.
  // The lanes are kept too: once stations have been spliced in, they no longer follow
  // from where the stations stand.
  let bornAt = Date.now();
  function save() {
    if (!n || W < 200 || H < 200) return;
    const at = new Map(anims.filter(a => a.kind === "add").map(a => [a.seq, a.to]));
    const keep = st.map(({ x, y, color, seq, rho, out }) => ({ ...(at.get(seq) ?? { x, y }), color, seq, rho, out }));
    const fd = feeds.map(({ k, to, p }) => ({ k, to, p }));
    try { localStorage.setItem(STORE, JSON.stringify({ t: bornAt, path: location.pathname, W, H, G, st: keep, feeds: fd })); } catch {}
  }

  // Swap in a fresh network with as many stations, sliding each old one onto a new one.
  function morphToFresh() {
    if (!n || W < 200 || H < 200) return;                 // fig. 1 is hidden (narrow screens)
    const from = st.map(s => ({ ...s, scale: 1 })), fromFeeds = feeds, fromG = G;
    hover = null;
    // Mid splice, a closing station is still counted: leave it out, and keep to the cap.
    freshNet(Math.min(MAXN, st.filter(s => !s.closing).length));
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
    if (W < 200 || H < 200) { n = 0; st = []; queues = []; movers = []; morph = null; anims = []; return false; }
    cols = Math.ceil(W / S) + 1; rows = Math.ceil(H / S) + 1;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    trail = new Float32Array(cols * rows);
    live = new Float32Array(cols * rows);
    liveCol = new Uint8Array(cols * rows);
    morph = null; anims = []; hover = null;
    // Taps down the left edge, sinks down the right, evenly spaced.
    const at = x => Array.from({ length: TAPS }, (_, k) => ({ x, y: H * (k + 1) / (TAPS + 1) }));
    taps = { src: at(12), snk: at(W - 12) };

    const cached = load();
    if (cached) { st = cached.st; feeds = cached.feeds; G = cached.G; relayout(true); bornAt = cached.t; }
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
    const moved = (net, pos) => net.map((s, i) => ({ ...s, ...pos(i) }));
    trail.fill(0);
    const draw = (net, fd, g, v) => { if (v > 0.02) for (const q of layout(net, taps, fd, g).segs) stroke(trail, q[0], q[1], q[2], q[3], q[4] * v, S * 1.6); };
    draw(moved(from, oldPos), fromFeeds, fromG, 1 - e);
    draw(moved(st, newPos), feeds, G, e);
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

  // The lanes into the dot field; a station fading out takes its lanes with it while the
  // lanes that replace it fade in.
  function rasterTrails() {
    trail.fill(0);
    const fading = new Map(anims.filter(a => a.kind === "fade").map(a => [`s${a.seq}`, a.e]));
    for (const q of segs) {
      const e = Math.max(fading.get(q[5]) ?? 0, fading.get(q[6]) ?? 0);
      stroke(trail, q[0], q[1], q[2], q[3], q[4] * (1 - e), S * 1.6);
    }
    for (const a of anims) if (a.kind === "fade") for (const q of a.add) stroke(trail, q[0], q[1], q[2], q[3], q[4] * a.e, S * 1.6);
    dirty = false;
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

  // Splice and unsplice animations: the new station springs out along its bent lane; a
  // closing one slides back onto the straight lane (or fades) and shrinks away.
  function animate() {
    if (!anims.length) return;
    for (const a of anims) {
      const k = clamp01((T - a.t0) / a.dur), s = st[idx(a.seq)];
      if (!s) { a.done = true; continue; }
      if (a.kind === "add") {
        const e = backOut(k, 1.3);                      // plucked: a touch past the click, then back
        s.x = lerp(a.from.x, a.to.x, e); s.y = lerp(a.from.y, a.to.y, e);
        s.scale = backOut(clamp01(k * 1.5), 2.2);
        if (k >= 1) { s.x = a.to.x; s.y = a.to.y; s.scale = 1; a.done = true; }
      } else if (a.kind === "straighten") {
        const e = ease(k);
        s.x = lerp(a.from.x, a.to.x, e); s.y = lerp(a.from.y, a.to.y, e);
        s.scale = 1 - e;
        if (k >= 1) a.done = true;
      } else {
        a.e = ease(k); s.scale = 1 - a.e;
        if (k >= 1) a.done = true;
      }
    }
    const done = anims.filter(a => a.done);
    anims = anims.filter(a => !a.done);
    for (const a of done) if (a.kind !== "add") finishRemove(a);
    relayout(false);
  }

  function update(dt) {
    T += dt;
    if (!morph) {
      clock += dt;
      animate();
      // Queue and label directions ease round when the lanes move.
      const turn = Math.min(1, dt * 7);
      st.forEach((s, i) => { s.qa += angDiff(geo[i].qa, s.qa) * turn; s.la += angDiff(geo[i].la, s.la) * turn; });
      // Poisson arrivals: each tap pours customers down its lanes.
      feeds.forEach((f, k) => {
        tapNext[k] -= dt;
        while (tapNext[k] <= 0) {
          const t = taps.src[f.k];
          movers.push({ x: t.x, y: t.y, src: `t${f.k}`, dst: key(f.to), u: 0, ox: 0, oy: 0, phase: "lane", color: randInt(0, PALETTE.length - 1) });
          tapNext[k] += expo(tapRate(f, G) * surge());
        }
      });
      // Service completions, then routing down lane j with probability pᵢⱼ.
      for (let i = 0; i < n; i++) {
        if (!queues[i].length || (rem[i] -= dt) > 0) continue;
        const c = queues[i].shift(), o = pick(st[i].out);
        Object.assign(c, { phase: "lane", src: key(i), dst: outKey(st, o.j), u: 0, ox: c.x - st[i].x, oy: c.y - st[i].y });
        movers.push(c);
        pulses.push({ x: st[i].x, y: st[i].y, color: st[i].color, t: 0 });
        if (queues[i].length) tot[i] = rem[i] = expo(st[i].mu);
      }
    }
    // Customers ride their lane by a parameter u, so they stay on it while it moves, until
    // they reach the station and step round to the back of its line; leavers walk into
    // their sink. Only travel along a lane leaves a wake.
    const settle = Math.exp(-7 * dt);
    const passOn = (m, j) => {
      const o = pick(st[j].out);
      m.src = key(j); m.dst = outKey(st, o.j); m.u = 0; m.phase = "lane";
      m.ox = m.x - st[j].x; m.oy = m.y - st[j].y;
    };
    movers = movers.filter(m => {
      if (m.wait > 0) { m.wait -= dt; return true; }
      if (m.phase === "lane") {
        const A = posOf(m.src), B = posOf(m.dst);
        if (!A || !B) return false;
        const len = dist(A, B) || 1;
        m.u = Math.min(1, m.u + SPEED * dt / len);
        m.ox *= settle; m.oy *= settle;
        m.x = lerp(A.x, B.x, m.u) + m.ox; m.y = lerp(A.y, B.y, m.u) + m.oy;
        wake(m);
        if (m.dst[0] === "o") return m.u < 1;
        if ((1 - m.u) * len < RING + 4) {
          const j = idx(+m.dst.slice(1));
          if (st[j].closing) passOn(m, j); else m.phase = "line";
        }
        return true;
      }
      const j = idx(+m.dst.slice(1));
      if (j < 0) return false;
      if (st[j].closing) { passOn(m, j); return true; }
      const t = slot(j, queues[j].length);
      if (step(m, t.x, t.y, dt)) { join(j, m); return false; }
      return true;
    });
    queues.forEach((q, i) => q.forEach((c, k) => { const t = slot(i, k); step(c, t.x, t.y, dt); }));
    pulses = pulses.filter(p => (p.t += dt / 0.9) < 1);
    const decay = 0.22 ** dt;
    for (let k = 0; k < live.length; k++) live[k] = live[k] > 0.01 ? live[k] * decay : 0;
    lens += ((mouse ? 1 : 0) - lens) * Math.min(1, dt * 4);
    if (dirty && !morph) rasterTrails();
  }

  function render(now) {
    const marks = morph ? morphFrame(now) : st.map(c => ({ x: c.x, y: c.y, color: c.color, s: c.scale }));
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
    for (const m of movers) dot(m, 2.4, 0.7 * (m.phase === "lane" && m.dst[0] === "o" ? Math.min(1, dist(m, posOf(m.dst)) / 30) : 1));
    queues.forEach(q => q.forEach((c, k) => { if (k <= MAXQ) dot(c, k ? 2.1 : 2.4, k ? 0.6 : 0.85); }));

    // Hover: the bend a click would make, with a ghost of the new station in its colour;
    // a station a click would remove (or that makes room at the cap) is crossed out.
    ctx.lineWidth = 1;
    if (hover && !morph && !anims.length) {
      const cross = (s, a) => {
        ctx.strokeStyle = rgba(WARM, a);
        ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.arc(s.x, s.y, 10, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(s.x - 2.5, s.y - 2.5); ctx.lineTo(s.x + 2.5, s.y + 2.5);
        ctx.moveTo(s.x + 2.5, s.y - 2.5); ctx.lineTo(s.x - 2.5, s.y + 2.5); ctx.stroke();
      };
      if (hover.station != null) {
        const s = st[idx(hover.station)];
        if (s) cross(s, 0.7);
      } else {
        const { lane: L, p, color, victim } = hover.cand, col = RGB[color];
        ctx.setLineDash([2, 4]);
        ctx.strokeStyle = rgba(col, 0.55);
        ctx.beginPath(); ctx.moveTo(L.a.x, L.a.y); ctx.lineTo(p.x, p.y); ctx.lineTo(L.b.x, L.b.y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = rgba(col, 0.6);
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(p.x, p.y, 4.5, 0, TAU); ctx.stroke();
        ctx.lineWidth = 1;
        if (victim) { const s = st[idx(victim.seq)]; if (s) cross(s, 0.45); }
      }
    }

    ctx.lineWidth = 1.2;
    for (const q of marks) {
      if (q.s < 0.02) continue;
      ctx.strokeStyle = rgba(RGB[q.color], Math.min(1, q.s) * Math.min(1, 0.8 + 0.2 * nearness(q.x, q.y)));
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
      const vis = clamp01(s.scale);
      if (vis < 0.05) return;
      if (queues[i].length && vis > 0.6) {
        ctx.strokeStyle = rgba(RGB[s.color], 0.55 * vis);
        ctx.beginPath(); ctx.arc(s.x, s.y, 7.5, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - rem[i] / tot[i])); ctx.stroke();
      }
      const near = nearness(s.x, s.y), rho = s.rho * surge(), over = rho >= 1;
      ctx.fillStyle = over ? rgba(WARM, (0.55 + 0.35 * near) * vis) : `rgba(${ink},${((0.4 + 0.4 * near) * vis).toFixed(3)})`;
      const cx = Math.cos(s.la);
      ctx.textAlign = cx > 0.35 ? "left" : cx < -0.35 ? "right" : "center";
      ctx.fillText(`ρ ${over ? rho.toFixed(2) : rho.toFixed(2).slice(1)}`, s.x + cx * 17, s.y + Math.sin(s.la) * 17);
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

  // Clicks and hovers on the figure's empty page area count, not those on links or controls.
  const INTERACTIVE = "a, button, input, textarea, select, label, summary, [role=button], .project-card";
  let cursorSet = false;
  const setCursor = c => {
    if (!c && !cursorSet) return;
    document.documentElement.style.cursor = c;
    cursorSet = !!c;
  };

  addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse") return;
    const b = canvas.getBoundingClientRect();
    mouse = { x: e.clientX - b.left, y: e.clientY - b.top };
    hover = e.target.closest?.(INTERACTIVE) ? null : hoverAt(mouse);
    setCursor(hover ? (hover.station != null ? "pointer" : "crosshair") : "");
    if (reduce && n) render(0);
  });
  document.documentElement.addEventListener("pointerleave", () => { mouse = null; hover = null; setCursor(""); });
  document.addEventListener("click", e => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.defaultPrevented) return;
    if (e.target.closest?.(INTERACTIVE)) return;
    if (String(getSelection?.() || "")) return;
    const b = canvas.getBoundingClientRect(), p = { x: e.clientX - b.left, y: e.clientY - b.top };
    const h = hoverAt(p);
    if (!h) return;
    if (h.station != null) startRemove(h.info); else addStation(h.cand);
    hover = null;
    setCursor("");
    if (reduce) { rasterTrails(); render(0); }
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
