// Hover cards on the projects page. Each project names a small simulation (`sim` in its
// frontmatter); hovering the row opens a card that follows the cursor and runs it.
import { PALETTE, COOL, WARM, MONO, TAU, rgba, lerpRGB, prefersReducedMotion, isDark } from "./palette.js";

const CW = 316, CH = 180, GW = 7, GH = 12, GC = Math.floor(CW / GW), GR = Math.floor(CH / GH);
const OX = Math.floor((CW - GC * GW) / 2), OY = Math.floor((CH - GR * GH) / 2);
let DIM, MID, INK;
// Text greys follow the theme; refreshed on every clear().
function setInks() {
  const d = isDark();
  DIM = d ? "rgba(220,218,212,.28)" : "rgba(56,56,56,.28)";
  MID = d ? "rgba(220,218,212,.6)" : "rgba(56,56,56,.6)";
  INK = d ? "rgba(242,240,235,.9)" : "rgba(20,20,20,.88)";
}
setInks();
const C = PALETTE;

export function initProjectCards() {
const card = document.getElementById("project-card");
const cc = card && card.querySelector("canvas");
if (!cc) return;
const cx = cc.getContext("2d");
const reduce = prefersReducedMotion();
{ const dpr = Math.min(devicePixelRatio || 1, 2); cc.width = CW * dpr; cc.height = CH * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0); }

// Character-grid drawing helpers.
const G = {
  clear() { setInks(); cx.clearRect(0, 0, CW, CH); cx.font = `500 10.5px ${MONO}`; cx.textAlign = "center"; cx.textBaseline = "middle"; },
  text(c, r, str, color) { cx.fillStyle = color; for (let i = 0; i < str.length; i++) if (str[i] !== " ") cx.fillText(str[i], OX + (c + i + 0.5) * GW, OY + (r + 0.5) * GH + 1); },
  tile(c, r, color, w = 1) { cx.fillStyle = color; cx.fillRect(OX + c * GW + 0.5, OY + r * GH + 1, w * GW - 1, GH - 2); },
};

const sims = {
  // regret matching self-play on a toy 3-action game whose equilibrium is tuned to a plausible
  // btn-vs-bb c-bet mix on Kc Jd 7d (check .35 / bet 33% .55 / bet 75% .10). illustrative, not solved.
  gto: {
    tag: "rust· wasm · regret matching", note: "",
    board: [["K", "c"], ["J", "d"], ["7", "d"]],
    suit: { c: "#3f8f4a", d: "#3d6fb8", h: "#d1495b", s: "#2b2b2b" },
    reset() {
      // skew-symmetric A with A·x* = 0 at x* ∝ (3.5, 5.5, 1)
      this.A = [[0, -1, 5.5], [1, 0, -3.5], [-5.5, 3.5, 0]];
      this.r = [Math.random() * 4, Math.random() * 4, Math.random() * 4]; this.avg = [0, 0, 0]; this.it = 0; this.hist = []; this.acc = 0;
    },
    sigma() { const p = this.r.map(x => Math.max(0, x)), s = p[0] + p[1] + p[2]; return s > 0 ? p.map(x => x / s) : [1 / 3, 1 / 3, 1 / 3]; },
    tick(dt) {
      this.acc += dt;
      while (this.acc > 0.03) {
        this.acc -= 0.03;
        const s = this.sigma(), u = this.A.map(row => row[0] * s[0] + row[1] * s[1] + row[2] * s[2]);
        const ev = s[0] * u[0] + s[1] * u[1] + s[2] * u[2];
        // regret matching+ with linear averaging: converges much faster than vanilla
        this.it++;
        for (let i = 0; i < 3; i++) { this.r[i] = Math.max(0, this.r[i] + u[i] - ev); this.avg[i] += this.it * s[i]; }
        this.cur = s;
        if (this.it % 4 === 0) this.hist.push(this.expl());
        if (this.it > 1800) this.reset();
      }
    },
    mean() { const t = this.avg[0] + this.avg[1] + this.avg[2] || 1; return this.avg.map(x => x / t); },
    expl() { const m = this.mean(); return Math.max(...this.A.map(row => row[0] * m[0] + row[1] * m[1] + row[2] * m[2])); },
    // suits drawn as shapes: neither site font has the ♣♦♥♠ glyphs
    drawSuit(s, x, y, r) {
      cx.beginPath();
      if (s === "d") { cx.moveTo(x, y - r * 1.25); cx.lineTo(x + r * 0.9, y); cx.lineTo(x, y + r * 1.25); cx.lineTo(x - r * 0.9, y); cx.closePath(); }
      else if (s === "h" || s === "s") {
        const k = s === "h" ? 1 : -1, ty = y + k * r * 0.05; // spade is a heart turned over
        cx.moveTo(x, ty + k * r * 1.1);
        cx.bezierCurveTo(x - r * 1.6, ty + k * r * 0.1, x - r * 0.9, ty - k * r * 1.3, x, ty - k * r * 0.5);
        cx.bezierCurveTo(x + r * 0.9, ty - k * r * 1.3, x + r * 1.6, ty + k * r * 0.1, x, ty + k * r * 1.1);
        cx.closePath();
      } else {
        for (const [dx, dy] of [[0, -0.55], [-0.6, 0.25], [0.6, 0.25]]) { cx.moveTo(x + dx * r + r * 0.52, y + dy * r); cx.arc(x + dx * r, y + dy * r, r * 0.52, 0, TAU); }
      }
      cx.fill();
      if (s === "s" || s === "c") { cx.beginPath(); cx.moveTo(x, y + r * 0.1); cx.lineTo(x + r * 0.45, y + r * 1.25); cx.lineTo(x - r * 0.45, y + r * 1.25); cx.closePath(); cx.fill(); }
    },
    drawCard(x, y, rank, s) {
      const w = 30, h = 42, d = isDark(), suitColor = this.suit[s];
      const color = d && s === "s" ? "#d8d6d0" : suitColor;
      cx.fillStyle = d ? "#201f1d" : "#fff"; cx.strokeStyle = d ? "#3a3834" : "#d9d5cc"; cx.lineWidth = 1;
      cx.beginPath(); cx.roundRect(x + 0.5, y + 0.5, w, h, 4); cx.fill(); cx.stroke();
      cx.fillStyle = color; cx.textAlign = "center"; cx.textBaseline = "middle";
      cx.font = `600 16px ${MONO}`; cx.fillText(rank, x + w / 2 + 0.5, y + 14);
      this.drawSuit(s, x + w / 2 + 0.5, y + 30, 5.5);
    },
    draw() {
      G.clear();
      // left: the flop and spot
      this.board.forEach(([r, s], i) => this.drawCard(OX + 1 + i * 32, OY + 15, r, s));
      cx.font = `500 10.5px ${MONO}`;
      G.text(0, 0, "flop", DIM);
      G.text(0, 6, "btn vs bb", INK);
      G.text(0, 7, "srp · 100bb", MID);
      G.text(0, 8, "pot 5.5bb", MID);
      G.text(0, 10, "btn to act", DIM);
      for (let r = 0; r < GR; r++) G.text(14, r, "│", "rgba(56,56,56,.12)");

      // right: strategy converging
      const m = this.mean(), cur = this.cur || [1 / 3, 1 / 3, 1 / 3];
      const names = ["check", "b 33%", "b 75%"], cols = [C[4], C[1], C[0]], BAR = 17, X = 16;
      G.text(X, 0, "btn strategy", MID);
      names.forEach((nm, i) => {
        const row = 2 + i * 2, filled = Math.round(m[i] * BAR);
        G.text(X, row, nm, INK);
        for (let b = 0; b < BAR; b++) b < filled ? G.tile(X + 6 + b, row, cols[i] + "dd") : G.text(X + 6 + b, row, "·", DIM);
        G.text(X + 6 + Math.min(BAR - 1, Math.round(cur[i] * BAR)), row + 1, "^", cols[i]);
        G.text(X + 24, row, m[i].toFixed(2).slice(1), INK);
      });
      G.text(X, 9, `iter ${String(this.it).padStart(4)}`, MID);
      G.text(X + 11, 9, `expl ${this.expl().toFixed(3)}`, MID);
      // whole run squeezed into 27 columns, log scale, so the drop from iter 0 stays visible
      const sp = "▁▂▃▄▅▆▇█", full = this.hist, N = Math.min(27, full.length);
      const h = Array.from({ length: N }, (_, i) => full[Math.floor(i * full.length / N)]);
      const hi = Math.log(Math.max(...h, 1e-6)), lo = Math.log(Math.max(1e-6, Math.min(...h)) * 0.8);
      for (let i = 0; i < h.length; i++) {
        const v = Math.max(0, Math.min(1, (Math.log(Math.max(h[i], 1e-6)) - lo) / (hi - lo || 1)));
        G.text(X + i, 11, sp[Math.min(7, Math.floor(v * 7.99))], rgba(lerpRGB(COOL, WARM, v), 0.9));
      }
      G.text(X, 13, "^ now   █ average", DIM);
    },
  },

  // alfredzimmer/go-microservices: a GraphQL gateway in front of account, catalog and order
  // services over gRPC (mTLS), backed by postgres and elasticsearch. Each request plays out on
  // the topology above while its OpenTelemetry trace fills in below, Jaeger style.
  micro: {
    tag: "go · grpc · graphql", note: "",
    nodes: { graphql: [22, 1], account: [7, 4], catalog: [22, 4], order: [37, 4] },
    dbs: { pgA: [7, "postgres"], es: [22, "elastic"], pgO: [37, "postgres"] },
    edges: { gA: [[22, 2], [7, 2], [7, 3]], gC: [[22, 2], [22, 3]], gO: [[22, 2], [37, 2], [37, 3]],
             oA: [[37, 5], [7, 5]], oC: [[37, 5], [22, 5]],
             pgA: [[7, 5], [7, 6]], es: [[22, 5], [22, 6]], pgO: [[37, 5], [37, 6]] },
    // [span label, what lights up, start ms, end ms, edge the call travels, depth]
    ops: [
      { q: "query { accounts(id) { orders } }", spans: [
        ["accounts", "graphql", 0, 24, null, 0], ["GetAccount", "account", 2, 9, "gA", 1], ["pg select", "pgA", 3, 8, "pgA", 2],
        ["GetOrdersForAccount", "order", 11, 22, "gO", 1], ["pg select", "pgO", 12, 21, "pgO", 2]] },
      { q: 'query { products(query: "mug") }', spans: [
        ["products", "graphql", 0, 15, null, 0], ["GetProducts", "catalog", 2, 14, "gC", 1], ["es match", "es", 3, 13, "es", 2]] },
      { q: "mutation { createOrder(order) }", spans: [
        ["createOrder", "graphql", 0, 32, null, 0], ["PostOrder", "order", 2, 31, "gO", 1], ["GetAccount", "account", 4, 10, "oA", 2],
        ["GetProducts", "catalog", 11, 19, "oC", 2], ["pg insert", "pgO", 21, 29, "pgO", 2]] },
    ],
    colorOf(svc) { return { graphql: C[3], account: C[0], catalog: C[1], order: C[2], pgA: C[0], es: C[1], pgO: C[2] }[svc]; },
    cells(e) { const out = [], w = this.edges[e]; for (let i = 0; i + 1 < w.length; i++) { let [c, r] = w[i]; const [c2, r2] = w[i + 1];
      while (c !== c2 || r !== r2) { out.push([c, r]); c += Math.sign(c2 - c); r += Math.sign(r2 - r); } } out.push(w[w.length - 1]); return out; },
    reset() {
      this.paths = {}; for (const e in this.edges) this.paths[e] = this.cells(e);
      this.oi = ((this.oi ?? -1) + 1) % this.ops.length; this.t = 0; this.hold = 0;
      const k = 0.8 + Math.random() * 0.5; // a little latency jitter per request
      this.spans = this.ops[this.oi].spans.map(([l, svc, a, b, e, d]) => ({ l, svc, a: a * k, b: b * k, e, d }));
      this.total = this.spans[0].b;
      this.trace = Array.from({ length: 6 }, () => "0123456789abcdef"[(Math.random() * 16) | 0]).join("");
    },
    tick(dt) {
      if (this.t >= this.total) { if ((this.hold += dt) > 2.2) this.reset(); return; }
      this.t = Math.min(this.total, this.t + dt * this.total / 3.2); // every request plays in ~3.2s
    },
    draw() {
      G.clear();
      const ms = this.total / 3.2; // simulated ms per real second
      G.text(0, 0, this.ops[this.oi].q, INK);
      const active = new Set(this.spans.filter(s => this.t >= s.a && this.t < s.b).map(s => s.svc));
      for (const e in this.paths) for (const [c, r] of this.paths[e]) G.text(c, r, "·", DIM);
      for (const [name, [c, r]] of Object.entries(this.nodes)) {
        const on = active.has(name), col = on ? this.colorOf(name) : MID;
        if (on) G.tile(c - 5, r, this.colorOf(name) + "22", 11);
        G.text(c - 5, r, "[", col); G.text(c + 5, r, "]", col);
        G.text(c - Math.floor(name.length / 2), r, name, on ? this.colorOf(name) : INK);
      }
      for (const [key, [c, label]] of Object.entries(this.dbs))
        G.text(c - Math.floor(label.length / 2), 7, label, active.has(key) ? this.colorOf(key) : MID);
      // each call travels its edge in the first 0.3s (real time) after its span opens
      for (const sp of this.spans) {
        if (!sp.e || this.t < sp.a) continue;
        const f = (this.t - sp.a) / (0.3 * ms);
        if (f >= 1) continue;
        const path = this.paths[sp.e], [c, r] = path[Math.min(path.length - 1, Math.floor(f * path.length))];
        G.tile(c, r, this.colorOf(sp.svc));
      }
      // trace waterfall
      const X = 21, W = GC - X, tot = `${Math.round(this.total)}ms`;
      G.text(0, 8.1, `trace ${this.trace}…`, DIM);
      G.text(GC - tot.length, 8.1, tot, DIM);
      this.spans.forEach((sp, i) => {
        if (this.t < sp.a) return;
        const r = 9.05 + i, col = this.colorOf(sp.svc);
        G.text(sp.d, r, sp.l, col);
        const c0 = Math.floor(sp.a / this.total * W), c1 = Math.max(c0 + 1, Math.round(Math.min(this.t, sp.b) / this.total * W));
        G.tile(X + c0, r, col + (this.t < sp.b ? "77" : "cc"), c1 - c0);
      });
      G.text(0, GR - 1, this.t >= this.total ? `200 ok · ${this.spans.length} spans · mTLS on every hop` : "otel → jaeger · mTLS on every hop", MID);
    },
  },

  // pick a range, the asset walks, settle inside it and get paid. fair value = digital call spread under black-scholes
  bracket: {
    tag: "react · rust", note: "",
    ncdf(x) { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2);
      const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; },
    // P(lo < S_T < hi) for driftless GBM = N(d2(lo)) - N(d2(hi))
    fair(S, lo, hi, tLeft) {
      if (tLeft <= 1e-6) return S > lo && S < hi ? 1 : 0;
      const sd = this.vol * Math.sqrt(tLeft), d2 = K => (Math.log(S / K) - sd * sd / 2) / sd;
      return Math.max(0, this.ncdf(d2(lo)) - this.ncdf(d2(hi)));
    },
    reset() {
      this.S0 = 100; this.vol = 0.18; this.T = 1; this.N = 31;
      const sd = this.vol * Math.sqrt(this.T);
      this.top = this.S0 * Math.exp(1.7 * sd); this.bot = this.S0 * Math.exp(-1.7 * sd);
      // The range is a whole band of grid rows, so "the dot landed in the band" and
      // "it paid" are the same thing. Prices shown are rounded to integers.
      const rows = 2 + ((Math.random() * 3) | 0), first = 4 + ((Math.random() * (8 - rows)) | 0);
      this.rHi = first; this.rLo = first + rows - 1;
      this.hi = this.edge(this.rHi); this.lo = this.edge(this.rLo + 1);
      this.price0 = this.fair(this.S0, this.lo, this.hi, this.T);
      this.path = [this.S0]; this.clock = 0.5; this.hold = 0; this.color = C[(Math.random() * 8) | 0];
    },
    tick(dt) {
      if (this.hold > 0) { this.hold -= dt; if (this.hold <= 0) this.reset(); return; }
      this.clock -= dt; if (this.clock > 0) return;
      this.clock = 0.11;
      const h = this.T / this.N, S = this.path[this.path.length - 1];
      const z = Math.sqrt(-2 * Math.log(Math.random() || 1e-9)) * Math.cos(TAU * Math.random());
      this.path.push(S * Math.exp(-this.vol * this.vol * h / 2 + this.vol * Math.sqrt(h) * z));
      if (this.path.length > this.N) this.hold = 2.4;
    },
    // price at the top edge of grid row r (row r covers edge(r + 1)..edge(r))
    edge(r) { return Math.exp(Math.log(this.top) - (r - 1.5) / 10 * (Math.log(this.top) - Math.log(this.bot))); },
    paid() { const r = this.row(this.path[this.path.length - 1]); return r >= this.rHi && r <= this.rLo; },
    row(p) { return 1 + Math.round((Math.log(this.top) - Math.log(p)) / (Math.log(this.top) - Math.log(this.bot)) * 10); },
    draw() {
      G.clear();
      const X0 = 4, rLo = this.rLo, rHi = this.rHi, done = this.path.length > this.N;
      const S = this.path[this.path.length - 1], tLeft = this.T * (1 - (this.path.length - 1) / this.N);
      // range band
      for (let r = rHi; r <= rLo; r++) for (let c = X0; c < X0 + this.N; c++) G.tile(c, r, this.color + "1c");
      G.text(0, rHi, String(Math.floor(this.hi)), this.color);
      G.text(0, rLo, String(Math.ceil(this.lo)), this.color);
      for (let r = 1; r <= 11; r++) G.text(X0 - 1, r, "│", DIM);
      // terminal distribution on the right: probability mass per row under the lognormal
      const sd = this.vol * Math.sqrt(this.T), edge = r => this.edge(r);
      const mass = []; for (let r = 1; r <= 11; r++) { const a = edge(r + 1), b = edge(r);
        mass.push(this.ncdf((Math.log(b / this.S0) + sd * sd / 2) / sd) - this.ncdf((Math.log(a / this.S0) + sd * sd / 2) / sd)); }
      const mm = Math.max(...mass);
      mass.forEach((m, i) => { const r = i + 1, w = Math.round(m / mm * 7);
        for (let b = 0; b < w; b++) G.text(X0 + this.N + 2 + b, r, "▪", r >= rHi && r <= rLo ? this.color : DIM); });
      // price path
      for (let i = 0; i < this.path.length; i++) {
        const r = Math.max(1, Math.min(11, this.row(this.path[i])));
        G.text(X0 + i, r, i === this.path.length - 1 ? "●" : "•", i === this.path.length - 1 ? INK : MID);
      }
      const now = this.fair(S, this.lo, this.hi, tLeft), lo = Math.ceil(this.lo), hi = Math.floor(this.hi);
      // keep the settled number on the same side of the range as the dot
      const shown = !done ? Math.round(S) : this.paid() ? Math.min(hi, Math.max(lo, Math.round(S)))
        : S >= this.hi ? Math.max(hi + 1, Math.round(S)) : Math.min(lo - 1, Math.round(S));
      G.text(0, 12.6, `range ${lo}–${hi}  cost ${this.price0.toFixed(2)}  pays ${(1 / this.price0).toFixed(1)}x`, MID);
      if (!done) G.text(0, 13.6, `spot ${shown}  fair now ${now.toFixed(2)}  t-${Math.ceil(tLeft * this.N)}`, DIM);
      else if (this.paid()) G.text(0, 13.6, `settled ${shown} · paid ${(1 / this.price0).toFixed(1)}x`, C[4]);
      else G.text(0, 13.6, `settled ${shown} · or not`, C[0]);
    },
  },

  // UWFlow schedule import (PR #173): scan a pasted Quest schedule line by line. Class numbers
  // and rooms are found by regex; each room is attached to the nearest class number above it,
  // and repeats are dropped. No tree is built, just positions in the text.
  parser: {
    tag: "go · sql", note: "",
    samples: [
      { term: 1261, lines: ["Winter 2026", "CS 341 - Algorithms", "Status  Enrolled", "4896", "001  LEC",
        "TTh 10:00AM-11:20AM", "MC 2038", "4897", "101  TUT", "M 2:30PM-3:20PM", "MC 4064", "W 2:30PM-3:20PM",
        "DWE 2527", "F 2:30PM-3:20PM", "MC 4064", "CO 250 - Opt.", "Status  Enrolled", "(5003)", "001  LEC",
        "MWF 9:30AM-10:20AM", "TBA", "STAT 230 - Prob.", "(7993)", "002  LEC", "ONLN - Online"] },
      { term: 1259, lines: ["Fall 2025", "MATH 239 - Combin.", "Status  Enrolled", "4669", "001  LEC",
        "MWF 11:30AM-12:20PM", "E5 3102", "TTh 4:00PM-4:50PM", "E5 3101", "4850", "101  TUT", "W 8:30AM-9:20AM",
        "E3 3164", "CS 246 - OOP", "Status  Enrolled", "(7634)", "001  LEC", "TTh 1:00PM-2:20PM", "TBA"] },
    ],
    // same shapes as termRegexp, classNumberRegexp and classroomRegexp in schedule.go
    kindOf(line) {
      if (/^(Spring|Fall|Winter)\s+\d{4}$/.test(line)) return "term";
      if (/^\(?\d{4,8}\)?$/.test(line)) return "cn";
      if (/^([A-Z0-9]*[A-Z][A-Z0-9]*\s+\d+|TBA|ONLN - Online)$/.test(line)) return "room";
      return "";
    },
    reset() {
      this.si = ((this.si ?? -1) + 1) % this.samples.length;
      this.cur = -1; this.t = 0; this.done = false; this.hold = 0;
      this.kinds = []; this.out = []; this.status = ["", ""];
    },
    step() {
      const s = this.samples[this.si], line = s.lines[++this.cur], cls = this.out.at(-1);
      let kind = this.kindOf(line);
      if (kind === "term") { this.out.push({ term: s.term }); this.status = [`term regex → ${s.term}`, C[3]]; }
      else if (kind === "cn") { const n = line.replace(/\D/g, ""); this.out.push({ n, rooms: [] }); this.status = [`class number → new class ${n}`, C[1]]; }
      else if (kind === "room" && cls && cls.rooms) {
        if (cls.rooms.includes(line)) { kind = "dup"; this.status = [`${line} already on ${cls.n} → skip`, DIM]; }
        else { cls.rooms.push(line); this.status = [`room → attach to ${cls.n}`, C[2]]; }
      } else { kind = ""; this.status = ["no match", DIM]; }
      this.kinds[this.cur] = kind;
    },
    tick(dt) {
      const s = this.samples[this.si];
      if (this.done) { if ((this.hold += dt) > 7) this.reset(); return; }
      this.t -= dt;
      if (this.t > 0) return;
      if (this.cur + 1 >= s.lines.length) {
        const classes = this.out.filter(o => o.rooms), rooms = classes.reduce((a, o) => a + o.rooms.length, 0);
        this.done = true; this.status = [`${classes.length} classes · ${rooms} rooms`, MID]; return;
      }
      this.step();
      this.t = this.kinds[this.cur] ? 0.55 : 0.22;
    },
    draw() {
      G.clear();
      const s = this.samples[this.si], VIS = 13, L = 22, R = 25;
      const colorOf = { term: C[3], cn: C[1], room: C[2], dup: DIM };
      G.text(0, 0, "pasted schedule", DIM);
      G.text(R, 0, "classes", DIM);
      for (let r = 0; r < GR - 1; r++) G.text(L + 1, r, "│", DIM);
      const top = Math.max(0, Math.min(this.cur - 8, s.lines.length - VIS));
      for (let i = top; i < Math.min(s.lines.length, top + VIS); i++) {
        const r = 1 + i - top, line = s.lines[i], k = this.kinds[i];
        if (i === this.cur && !this.done) G.tile(0, r, (k && k !== "dup" ? colorOf[k] : C[1]) + "26", L);
        G.text(0, r, line, i > this.cur ? DIM : k ? colorOf[k] : MID);
        if (k === "dup") G.text(line.length + 1, r, "dup", DIM);
      }
      let r = 1;
      for (const o of this.out) {
        if (r > VIS) break;
        if (o.term) { G.text(R, r++, "term", DIM); G.text(R + 5, r - 1, String(o.term), C[3]); continue; }
        G.text(R, r, o.n, C[1]);
        if (!o.rooms.length) r++;
        o.rooms.forEach(room => { if (r <= VIS) G.text(R + 6, r++, room, C[2]); });
      }
      G.text(0, GR - 1, this.status[0], this.status[1] || DIM);
    },
  },
};


const title = card.querySelector("[data-card-title]"), tag = card.querySelector("[data-card-tag]"), note = card.querySelector("[data-card-note]");
let active = null, raf = 0, last = 0;

function loop(now) {
  if (!active) return;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  active.tick(dt);
  active.draw();
  raf = requestAnimationFrame(loop);
}

function place(e) {
  const pad = 18, w = card.offsetWidth, h = card.offsetHeight;
  let x = e.clientX + pad, y = e.clientY + pad;
  if (x + w > innerWidth - 8) x = e.clientX - w - pad;
  if (y + h > innerHeight - 8) y = e.clientY - h - pad;
  card.style.left = `${x}px`;
  card.style.top = `${y}px`;
}

function open(row, e) {
  const sim = sims[row.dataset.sim];
  if (!sim) return;
  active = sim;
  title.textContent = row.dataset.title;
  tag.textContent = sim.tag;
  note.textContent = sim.note || "";
  sim.reset();
  place(e);
  card.classList.add("is-open");
  cancelAnimationFrame(raf);
  if (reduce) { for (let i = 0; i < 300; i++) sim.tick(0.05); sim.draw(); }
  else { last = performance.now(); raf = requestAnimationFrame(loop); }
}

function close() {
  card.classList.remove("is-open");
  active = null;
  cancelAnimationFrame(raf);
}

document.querySelectorAll("[data-sim]").forEach(row => {
  row.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") open(row, e); });
  row.addEventListener("pointermove", e => { if (active) place(e); });
  row.addEventListener("pointerleave", close);
});
}
