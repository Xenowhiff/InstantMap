// Wall detection. Pure functions (no DOM) so they run in a Web Worker or inline.
//
// Walls on a battle map are usually one material: a colour that forms long, fairly thin bands.
//   1. smooth the image and convert it to Lab colour
//   2. take the colour the GM picked, or score each common colour by how wall-like its bands are
//   3. clean the mask, thin bands to a centre line, take the outline of solid areas
//   4. trace the lines, straighten them, drop short bits

/**
 * data/w/h: RGBA pixels. cell: grid square in those pixels.
 * colors: optional [[r,g,b], …] picked by the GM. tol: colour tolerance. minLen: shortest wall, in squares.
 * strict: how long a straight run must be to count as wall, in squares (0 keeps everything). tol 0 = choose.
 * Returns { segs: [[x1,y1,x2,y2], …], color, score, options: [{ color, score }] }
 */
export function detectWalls({ data, w, h, cell, colors = null, tol = 0, minLen = 2, strict = 1.5 }) {
  const lab = toLab(smooth(data, w, h, Math.max(1, Math.round(cell * 0.05))), w, h), n = w * h;
  const at = (cs, t) => ({ ...trace(maskFor(lab, n, cs, t), w, h, cell, minLen, strict), tol: t });
  const bestTol = (cs) => (tol ? [tol] : [8, 11, 15]).map((t) => at(cs, t)).sort((a, b) => b.score - a.score)[0];
  if (colors?.length) {
    const r = bestTol(colors.map(rgbToLab));
    return { segs: r.segs, color: colors[0], tol: r.tol, score: r.score, clear: r.clear, options: [] };
  }
  const cands = palette(lab, w, h).map((c) => ({ c, ...at([c], tol || 11) })).sort((a, b) => b.score - a.score).slice(0, 5);
  if (!tol) for (const i of [0, 1]) if (cands[i]) Object.assign(cands[i], bestTol([cands[i].c]));
  cands.sort((a, b) => b.score - a.score);
  const best = cands[0];
  return {
    segs: best?.segs || [], color: best ? labToRgb(best.c) : null, tol: best?.tol, score: best?.score || 0, clear: best?.clear || 0,
    options: cands.map(({ c, score, tol: t, stats }) => ({ color: labToRgb(c), score, tol: t, stats })),
  };
}

// ---------------- colour ----------------
function smooth(data, w, h, r) { // box blur, two passes
  const n = w * h, out = new Float32Array(n * 3), tmp = new Float32Array(n);
  for (let ch = 0; ch < 3; ch++) {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = data[i * 4 + ch];
    boxBlur(a, tmp, w, h, r);
    for (let i = 0; i < n; i++) out[i * 3 + ch] = a[i];
  }
  return out;
}
function boxBlur(a, tmp, w, h, r) {
  for (let y = 0; y < h; y++) {
    let s = 0, c = 0; const o = y * w;
    for (let x = 0; x < Math.min(r, w); x++) { s += a[o + x]; c++; }
    for (let x = 0; x < w; x++) {
      if (x + r < w) { s += a[o + x + r]; c++; }
      if (x - r - 1 >= 0) { s -= a[o + x - r - 1]; c--; }
      tmp[o + x] = s / c;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let y = 0; y < Math.min(r, h); y++) { s += tmp[y * w + x]; c++; }
    for (let y = 0; y < h; y++) {
      if (y + r < h) { s += tmp[(y + r) * w + x]; c++; }
      if (y - r - 1 >= 0) { s -= tmp[(y - r - 1) * w + x]; c--; }
      a[y * w + x] = s / c;
    }
  }
}
const lin = new Float32Array(256).map((_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const fl = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
export function rgbToLab([r, g, b]) {
  const R = lin[Math.round(r)], G = lin[Math.round(g)], B = lin[Math.round(b)];
  const x = fl((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), y = fl(0.2126 * R + 0.7152 * G + 0.0722 * B), z = fl((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function labToRgb([L, a, b]) {
  const y = (L + 16) / 116, x = y + a / 500, z = y - b / 200;
  const f = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = f(x) * 0.95047, Y = f(y), Z = f(z) * 1.08883;
  const g = (v) => Math.round(255 * Math.max(0, Math.min(1, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)));
  return [g(3.2406 * X - 1.5372 * Y - 0.4986 * Z), g(-0.9689 * X + 1.8758 * Y + 0.0415 * Z), g(0.0557 * X - 0.204 * Y + 1.057 * Z)];
}
function toLab(rgb, w, h) {
  const n = w * h, out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const l = rgbToLab([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]]); out[i * 3] = l[0]; out[i * 3 + 1] = l[1]; out[i * 3 + 2] = l[2]; }
  return out;
}
/** Common colours of the map (k-means), near-duplicates merged. */
function palette(lab, w, h, k = 12) {
  const step = Math.max(1, Math.floor((w * h) / 12000)), pts = [];
  for (let i = 0; i < w * h; i += step) pts.push([lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]]);
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const cs = [pts[0]];
  while (cs.length < k) { // farthest point, damped so single odd pixels don't win
    let best = null, bd = -1;
    for (let i = 0; i < pts.length; i += 7) { const d = Math.min(...cs.map((c) => d2(c, pts[i]))); if (d > bd) { bd = d; best = pts[i]; } }
    cs.push(best);
  }
  let count;
  for (let it = 0; it < 12; it++) {
    const sum = cs.map(() => [0, 0, 0]); count = cs.map(() => 0);
    for (const p of pts) { let b = 0, bd = Infinity; for (let j = 0; j < cs.length; j++) { const d = d2(p, cs[j]); if (d < bd) { bd = d; b = j; } } count[b]++; for (let q = 0; q < 3; q++) sum[b][q] += p[q]; }
    for (let j = 0; j < cs.length; j++) if (count[j]) cs[j] = sum[j].map((v) => v / count[j]);
  }
  const out = [];
  cs.map((c, j) => [c, count[j]]).sort((a, b) => b[1] - a[1]).forEach(([c, n]) => { if (n > pts.length * 0.01 && !out.some((o) => d2(o, c) < 25)) out.push(c); });
  return out;
}
function maskFor(lab, n, cs, tol) {
  const m = new Uint8Array(n), t2 = tol * tol;
  for (let i = 0; i < n; i++) for (const c of cs) {
    const dL = (lab[i * 3] - c[0]) * 0.8, da = lab[i * 3 + 1] - c[1], db = lab[i * 3 + 2] - c[2];
    if (dL * dL + da * da + db * db < t2) { m[i] = 1; break; }
  }
  return m;
}

// ---------------- mask shape ----------------
/** Distance to the nearest pixel where m === v (chamfer). Outside the image counts as `edge`. */
function distTo(m, v, w, h, edge) {
  const d = new Float32Array(w * h), D = Math.SQRT2, big = 1e6;
  for (let i = 0; i < d.length; i++) d[i] = m[i] === v ? 0 : big;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? (edge ? 0 : big) : d[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + D, at(x + 1, y - 1) + D); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + D, at(x - 1, y + 1) + D); }
  return d;
}
const where = (d, f) => { const o = new Uint8Array(d.length); for (let i = 0; i < d.length; i++) o[i] = f(d[i]) ? 1 : 0; return o; };
const erode = (m, r, w, h) => where(distTo(m, 0, w, h, false), (v) => v > r);
const dilate = (m, r, w, h) => where(distTo(m, 1, w, h, false), (v) => v <= r);

function dropSmall(m, w, h, minSide) {
  const seen = new Uint8Array(w * h), st = [];
  for (let i = 0; i < m.length; i++) {
    if (!m[i] || seen[i]) continue;
    st.length = 0; st.push(i); seen[i] = 1;
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (let q = 0; q < st.length; q++) {
      const p = st[q], x = p % w, y = (p / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, j = Y * w + X;
        if (X >= 0 && Y >= 0 && X < w && Y < h && m[j] && !seen[j]) { seen[j] = 1; st.push(j); }
      }
    }
    if (Math.hypot(x1 - x0, y1 - y0) < minSide) for (const p of st) m[p] = 0;
  }
}

/** Zhang-Suen thinning, in place. */
function thin(m, w, h) {
  let act = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (m[y * w + x]) act.push(y * w + x);
  for (let x = 0; x < w; x++) m[x] = m[(h - 1) * w + x] = 0;
  for (let y = 0; y < h; y++) m[y * w] = m[y * w + w - 1] = 0;
  for (let changed = true; changed;) {
    changed = false;
    for (const pass of [0, 1]) {
      const del = [];
      for (const i of act) {
        if (!m[i]) continue;
        const p = [m[i - w], m[i - w + 1], m[i + 1], m[i + w + 1], m[i + w], m[i + w - 1], m[i - 1], m[i - w - 1]];
        let b = 0, a = 0;
        for (let k = 0; k < 8; k++) { b += p[k]; if (!p[k] && p[(k + 1) & 7]) a++; }
        if (b < 2 || b > 6 || a !== 1) continue;
        if (pass ? (p[0] && p[2] && p[6]) || (p[0] && p[4] && p[6]) : (p[0] && p[2] && p[4]) || (p[2] && p[4] && p[6])) continue;
        del.push(i);
      }
      for (const i of del) m[i] = 0;
      if (del.length) changed = true;
    }
    act = act.filter((i) => m[i]);
  }
}

// ---------------- tracing ----------------
function trace(m0, w, h, cell, minLen, strict) {
  let m = erode(m0, cell * 0.05, w, h);              // printed grid lines and texture go
  m = dilate(m, cell * 0.05 + cell * 0.1, w, h);     // close small breaks
  m = erode(m, cell * 0.1, w, h);
  dropSmall(m, w, h, cell * minLen);
  let area = 0; for (const v of m) area += v;
  const none = { segs: [], score: 0, stats: { area: area / (w * h) } };
  if (!area) return none;
  // solid areas (rock, void) get an outline, bands get a centre line
  const din = distTo(m, 0, w, h, false);
  const core = where(din, (v) => v > cell * 0.6);
  const mass = dilate(core, cell * 0.62, w, h);
  let massArea = 0;
  const lines = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) { mass[i] &= m[i]; massArea += mass[i]; if (m[i] && !mass[i]) lines[i] = 1; }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { // 1 px inner boundary against non-mask
    const i = y * w + x;
    if (mass[i] && (!m[i - 1] || !m[i + 1] || !m[i - w] || !m[i + w])) lines[i] = 1;
  }
  thin(lines, w, h);
  const paths = vectorize(lines, w, h, cell);
  const segs = straighten(paths, cell, minLen, strict);
  // score: long straight bands of even width, over a believable share of the map
  let len = 0, longLen = 0, thick = 0, thickN = 0;
  for (const s of segs) {
    const L = Math.hypot(s[2] - s[0], s[3] - s[1]); len += L; if (L > cell * 1.5) longLen += L;
    for (let t = 0.1; t < 1; t += 0.2) { const v = din[Math.round(s[1] + (s[3] - s[1]) * t) * w + Math.round(s[0] + (s[2] - s[0]) * t)]; if (v > 0) { thick += v; thickN++; } }
  }
  const stats = { area: area / (w * h), mass: massArea / area, len: len / cell, straight: len ? longLen / len : 0, n: segs.length, thick: thickN ? thick / thickN / cell : 0 };
  const share = Math.min(1, stats.area / 0.04) * Math.min(1, Math.max(0, (0.6 - stats.area) / 0.3));
  const clear = stats.straight * share, score = clear * Math.sqrt(longLen / (w + h));
  return { segs, score, clear, stats };
}

/** Pixel skeleton → polylines between junctions/ends. Short spurs are pruned. */
function vectorize(m, w, h, cell) {
  const N8 = [1, w + 1, w, w - 1, -1, -w - 1, -w, -w + 1];
  const nb = (i) => N8.map((d) => i + d).filter((j) => m[j]);
  // crossing count separates junctions from staircase corners
  const cross = (i) => { let a = 0; for (let k = 0; k < 8; k++) if (!m[i + N8[k]] && m[i + N8[(k + 1) & 7]]) a++; return a; };
  const node = new Map();
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (m[i]) { const c = cross(i); if (c !== 2) node.set(i, c); } }
  const used = new Set(), paths = [];
  const walk = (a, b) => {
    const p = [a, b]; used.add(a * 16384 * 4 + b);
    let prev = a, cur = b;
    while (!node.has(cur)) {
      const nx = nb(cur).filter((j) => (m[j] === 1 || (node.has(j) && p.length > 2)) && j !== prev);
      if (!nx.length) break;
      const nn = nx.find((j) => node.has(j)) ?? nx.sort((q, r) => Math.abs(q - cur) === 1 || Math.abs(q - cur) === w ? -1 : 1)[0];
      p.push(nn); prev = cur; cur = nn; m[prev] = 2;
      if (cur === a || p.length > 1e5) break;
    }
    return p;
  };
  for (const a of node.keys()) for (const b of nb(a)) {
    if (m[b] === 2) continue;
    const p = walk(a, b);
    if (node.has(b)) { const key = Math.min(a, b) * 1e8 + Math.max(a, b); if (used.has(key)) continue; used.add(key); }
    const ends = [node.get(p[0]), node.get(p[p.length - 1])];
    if (p.length < cell * 0.45 && ends.includes(1)) continue; // spur
    paths.push(p);
  }
  for (let i = 0; i < m.length; i++) if (m[i] === 1 && !node.has(i)) { m[i] = 2; const n = nb(i); if (n.length) paths.push(walk(i, n[0])); } // closed loops
  return paths.map((p) => p.map((i) => [i % w, (i / w) | 0]));
}

function simplify(p, eps) { // Douglas-Peucker with its own stack: noisy paths get long
  const keep = new Uint8Array(p.length), st = [[0, p.length - 1]];
  keep[0] = keep[p.length - 1] = 1;
  while (st.length) {
    const [i0, i1] = st.pop(), a = p[i0], b = p[i1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    let worst = eps, wi = 0;
    for (let i = i0 + 1; i < i1; i++) {
      const d = L < 1 ? Math.hypot(p[i][0] - a[0], p[i][1] - a[1]) : Math.abs((p[i][0] - a[0]) * dy - (p[i][1] - a[1]) * dx) / L;
      if (d > worst) { worst = d; wi = i; }
    }
    if (wi) { keep[wi] = 1; st.push([i0, wi], [wi, i1]); }
  }
  return p.filter((_, i) => keep[i]);
}

/**
 * Real walls run straight for a while; furniture and texture make webs of short bits.
 * Keep long runs, the short pieces that join two of them, and close small gaps between them.
 */
function tidy(segs, cell, strict) {
  const len = ([a, b]) => Math.hypot(a.x - b.x, a.y - b.y);
  const at = new Map();
  const index = (list) => { at.clear(); for (const s of list) for (const p of s) { if (!at.has(p)) at.set(p, []); at.get(p).push(s); } };
  // straight neighbours count as one run
  index(segs);
  const run = new Map();
  for (const s of segs) {
    let L = len(s);
    for (const [p, q] of [[s[0], s[1]], [s[1], s[0]]]) {
      let cur = s, a = q, b = p;
      for (let hop = 0; hop < 30; hop++) {
        const ux = (b.x - a.x) / (len(cur) || 1), uy = (b.y - a.y) / (len(cur) || 1);
        const nx = at.get(b).find((t) => { if (t === cur) return false; const o = t[0] === b ? t[1] : t[0], l = len(t) || 1; return ((o.x - b.x) * ux + (o.y - b.y) * uy) / l > 0.97; });
        if (!nx) break;
        L += len(nx); a = b; b = nx[0] === b ? nx[1] : nx[0]; cur = nx;
        if (L > cell * 40) break;
      }
    }
    run.set(s, L);
  }
  const keep = new Set(segs.filter((s) => run.get(s) >= cell * strict));
  const touches = (p) => at.get(p).some((t) => keep.has(t));
  const joins = segs.filter((s) => !keep.has(s) && len(s) < cell && touches(s[0]) && touches(s[1]));
  for (const s of joins) keep.add(s);
  const out = [...keep];
  // loose ends: run on in the same direction to the next wall, up to one square
  index(out);
  const loose = [...at].filter(([, l]) => l.length === 1);
  for (const [p, [s]] of loose) {
    const o = s[0] === p ? s[1] : s[0], l = len(s) || 1, ux = (p.x - o.x) / l, uy = (p.y - o.y) / l;
    let best = null, bd = cell * 1.1;
    for (const t of out) {
      if (t === s) continue;
      for (const e of t) { // a wall end close by, roughly straight ahead
        const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy);
        if (d > 0 && d < bd && (d < cell * 0.4 || (dx * ux + dy * uy) / d > 0.9)) { bd = d; best = e; }
      }
      const ex = t[1].x - t[0].x, ey = t[1].y - t[0].y, den = ux * ey - uy * ex;
      if (Math.abs(den) < 1e-6) continue;
      const k = ((t[0].x - p.x) * ey - (t[0].y - p.y) * ex) / den, v = ((t[0].x - p.x) * uy - (t[0].y - p.y) * ux) / den;
      if (k > 0.5 && k < bd && v >= 0 && v <= 1) { bd = k; best = { x: p.x + ux * k, y: p.y + uy * k }; }
    }
    if (best) out.push([p, best]);
  }
  return out;
}

function straighten(paths, cell, minLen, strict) {
  // shared points, so moving a corner moves every wall that meets there
  const pts = [], find = (x, y) => { for (const p of pts) if (Math.abs(p.x - x) < cell * 0.3 && Math.abs(p.y - y) < cell * 0.3) return p; const p = { x, y }; pts.push(p); return p; };
  let segs = [];
  for (const path of paths) {
    const q = simplify(path, cell * 0.14).map(([x, y]) => find(x, y));
    for (let i = 1; i < q.length; i++) if (q[i] !== q[i - 1]) segs.push([q[i - 1], q[i]]);
  }
  for (let it = 0; it < 4; it++) for (const [a, b] of segs) { // nearly level or upright lines become exactly so
    const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
    if (dy && dy < dx * 0.14) a.y = b.y = (a.y + b.y) / 2;
    else if (dx && dx < dy * 0.14) a.x = b.x = (a.x + b.x) / 2;
  }
  if (strict) segs = tidy(segs, cell, strict);
  // drop groups of connected walls that are too small to matter
  const g = new Map(), root = (p) => { while (g.get(p) && g.get(p) !== p) p = g.get(p); return p; };
  for (const [a, b] of segs) { const x = root(a), y = root(b); if (x !== y) g.set(x, y); }
  const tot = new Map();
  for (const [a, b] of segs) { const r = root(a); tot.set(r, (tot.get(r) || 0) + Math.hypot(a.x - b.x, a.y - b.y)); }
  const seen = new Set(), out = [];
  for (const [a, b] of segs) {
    if (tot.get(root(a)) < cell * minLen || Math.hypot(a.x - b.x, a.y - b.y) < 1) continue;
    const k = [a.x, a.y, b.x, b.y].map(Math.round), key = k[0] < k[2] || (k[0] === k[2] && k[1] < k[3]) ? k.join() : [k[2], k[3], k[0], k[1]].join();
    if (!seen.has(key)) { seen.add(key); out.push([a.x, a.y, b.x, b.y]); }
  }
  return out;
}
