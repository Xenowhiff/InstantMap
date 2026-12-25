// Grid detection. Pure functions (no DOM) so they run in a Web Worker or inline.
//
// Methods, scored and ranked:
//   lines    – find printed grid lines (dark or light) via line-response profiles,
//              autocorrelation for candidate periods, fold scoring, then sub-pixel regression.
//   filename – "Map_30x20.jpg" style sizes, checked against the image aspect ratio.
//   gridless – image dimensions that divide evenly into common creator cell sizes.

export function detectAll({ data, w, h, sx, sy, imgW, imgH, filename }) {
  const g = gray(data, w, h);
  const ln = detectLines(g, w, h);
  const opts = [];
  let lines = null;
  if (ln) {
    lines = norm({
      originX: ln.x.a * sx, originY: ln.y.a * sy, cellW: ln.x.p * sx, cellH: ln.y.p * sy,
      method: 'lines', confidence: ln.conf, polarity: ln.pol,
    });
    lines.label = `${fmt(imgW / lines.cellW)} × ${fmt(imgH / lines.cellH)} (printed grid)`;
  }
  const fn = fromFilename(filename, imgW, imgH);
  const gl = guessGridless(imgW, imgH);
  if (lines && fn && Math.abs(lines.cellW - fn.cellW) / fn.cellW < 0.02) lines.confidence = Math.max(lines.confidence, 0.97);
  if (lines && lines.confidence >= 0.12) opts.push(lines);
  if (fn) opts.push(fn);
  opts.push(...gl);
  opts.sort((a, b) => b.confidence - a.confidence);
  // drop near-duplicates (same cell size), keep the most confident
  const out = [];
  for (const o of opts) if (!out.some((p) => Math.abs(p.cellW - o.cellW) / o.cellW < 0.01)) out.push(o);
  if (!out.length) {
    const c = imgW / 30;
    out.push({ originX: 0, originY: 0, cellW: c, cellH: c, method: 'default', confidence: 0, label: '30 squares across (guess)' });
  }
  return { best: out[0], options: out.slice(0, 5), debug: ln && { x: ln.x, y: ln.y, conf: ln.conf, pol: ln.pol } };
}

const fmt = (v) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));
const clamp01 = (v) => Math.max(0, Math.min(1, v));

function norm(r) {
  r.originX = ((r.originX % r.cellW) + r.cellW) % r.cellW;
  r.originY = ((r.originY % r.cellH) + r.cellH) % r.cellH;
  return r;
}

function gray(d, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  return g;
}

/** Column/row profiles of thin dark-line and light-line responses, capped so art edges don't dominate. */
function profiles(g, w, h) {
  const cD = new Float64Array(w), cL = new Float64Array(w), rD = new Float64Array(h), rL = new Float64Array(h);
  const CAP = 48;
  for (let y = 3; y < h - 3; y++) {
    const o = y * w;
    for (let x = 3; x < w - 3; x++) {
      const i = o + x, v = g[i];
      // vertical lines: compare with left/right neighbours at 1..3 px
      const a1 = (g[i - 1] + g[i + 1]) * 0.5 - v, a2 = (g[i - 2] + g[i + 2]) * 0.5 - v, a3 = (g[i - 3] + g[i + 3]) * 0.5 - v;
      let dk = a1 > a2 ? a1 : a2; if (a3 > dk) dk = a3;
      let lt = -(a1 < a2 ? a1 : a2); if (-a3 > lt) lt = -a3;
      if (dk > 0) cD[x] += dk > CAP ? CAP : dk;
      if (lt > 0) cL[x] += lt > CAP ? CAP : lt;
      // horizontal lines: compare with up/down neighbours
      const b1 = (g[i - w] + g[i + w]) * 0.5 - v, b2 = (g[i - 2 * w] + g[i + 2 * w]) * 0.5 - v, b3 = (g[i - 3 * w] + g[i + 3 * w]) * 0.5 - v;
      dk = b1 > b2 ? b1 : b2; if (b3 > dk) dk = b3;
      lt = -(b1 < b2 ? b1 : b2); if (-b3 > lt) lt = -b3;
      if (dk > 0) rD[y] += dk > CAP ? CAP : dk;
      if (lt > 0) rL[y] += lt > CAP ? CAP : lt;
    }
  }
  return { cD, cL, rD, rL };
}

function detectLines(g, w, h) {
  const pr = profiles(g, w, h);
  let best = null;
  for (const [cx, ry, pol] of [[pr.cD, pr.rD, 'dark'], [pr.cL, pr.rL, 'light']]) {
    const X = prep(cx), Y = prep(ry);
    const res = reconcile(X, Y, analyze(X), analyze(Y));
    if (!res) continue;
    res.score = res.conf + 0.002 * Math.min(200, res.x.z + res.y.z); // tie-break: stronger line evidence
    if (!best || res.score > best.score) best = { ...res, pol };
  }
  return best;
}

/** High-pass the profile (remove slow art trends), keep positive peaks. */
function prep(P0) {
  const n = P0.length, R = 7;
  const ps = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) ps[i + 1] = ps[i] + P0[i];
  const P = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - R), hi = Math.min(n - 1, i + R);
    const v = P0[i] - (ps[hi + 1] - ps[lo]) / (hi - lo + 1);
    P[i] = v > 0 ? v : 0;
    sum += P[i];
  }
  const mean = sum / n;
  let vs = 0;
  for (let i = 0; i < n; i++) vs += (P[i] - mean) ** 2;
  return { P, n, mean, std: Math.sqrt(vs / n) };
}

/** Fold the profile at period p: how strongly do samples pile up at one phase? Returns z-score + phase. */
function fold(pr, p) {
  const { P, n, std } = pr;
  const B = Math.max(3, Math.floor(p));
  const sum = new Float64Array(B), cnt = new Float64Array(B);
  for (let i = 0; i < n; i++) {
    let b = Math.floor(((i % p) / p) * B);
    if (b >= B) b = B - 1;
    sum[b] += P[i]; cnt[b]++;
  }
  let tot = 0;
  const m = new Float64Array(B);
  for (let b = 0; b < B; b++) { m[b] = cnt[b] ? sum[b] / cnt[b] : 0; tot += m[b]; }
  const avg = tot / B;
  let bestV = -Infinity, bb = 0;
  for (let b = 0; b < B; b++) {
    const v = (m[(b - 1 + B) % B] + m[b] + m[(b + 1) % B]) / 3;
    if (v > bestV) { bestV = v; bb = b; }
  }
  const k = n / p;
  return { z: (bestV - avg) / ((std || 1e-9) / Math.sqrt(3 * k)), phase: ((bb + 0.5) * p) / B };
}

function analyze(pr, forcedP) {
  const { P, n, mean, std } = pr;
  if (std < 1e-9) return null;
  const lo = Math.max(6, n / 130), hi = n / 6;
  if (forcedP) {
    const f = fold(pr, forcedP);
    return refine(pr, forcedP, f.phase, true, f.z);
  }
  // autocorrelation → candidate periods
  const L0 = Math.floor(lo), L1 = Math.ceil(hi);
  const A = new Float64Array(L1 + 2);
  for (let L = L0 - 1; L <= L1 + 1; L++) {
    let s = 0;
    for (let i = 0; i + L < n; i++) s += (P[i] - mean) * (P[i + L] - mean);
    A[L] = s / (n - L);
  }
  const peaks = [];
  for (let L = L0; L <= L1; L++) if (A[L] > 0 && A[L] > A[L - 1] && A[L] >= A[L + 1]) peaks.push([L, A[L]]);
  peaks.sort((a, b) => b[1] - a[1]);
  const cands = new Set();
  for (const [L] of peaks.slice(0, 6)) for (const d of [1, 2, 3]) if (L / d >= lo) cands.add(L / d);
  let best = null;
  for (const c of cands) {
    const span = Math.max(1.2, c * 0.02);
    for (let p = c - span; p <= c + span; p += 0.02) {
      if (p < lo || p > hi) continue;
      const f = fold(pr, p);
      if (!best || f.z > best.z) best = { p, phase: f.phase, z: f.z };
    }
  }
  return best && refine(pr, best.p, best.phase, false, best.z);
}

/** Locate each line peak near its predicted spot, then least-squares fit position = a + k·p. */
function refine(pr, p, phase, fixedP, z) {
  const { P, n } = pr;
  let a = phase, b = p, good = [];
  const fit = (pts) => {
    if (fixedP) {
      let sw = 0, s = 0;
      for (const [k, x, wv] of pts) { s += wv * (x - k * b); sw += wv; }
      return [s / sw, b];
    }
    let Sw = 0, Sk = 0, Sx = 0, Skk = 0, Skx = 0;
    for (const [k, x, wv] of pts) { Sw += wv; Sk += wv * k; Sx += wv * x; Skk += wv * k * k; Skx += wv * k * x; }
    const den = Sw * Skk - Sk * Sk;
    if (Math.abs(den) < 1e-9) return null;
    const bb = (Sw * Skx - Sk * Sx) / den;
    return [(Sx - bb * Sk) / Sw, bb];
  };
  for (let it = 0; it < 4; it++) {
    const r = Math.max(2, b * 0.18);
    const cw = Math.min(4, Math.max(2, Math.round(b * 0.05))); // centroid half-width (handles thick lines)
    const kmin = Math.ceil(-a / b), kmax = Math.floor((n - 1 - a) / b);
    const pts = [];
    for (let k = kmin; k <= kmax; k++) {
      const c = a + k * b;
      const lo = Math.max(1, Math.round(c - r)), hi = Math.min(n - 2, Math.round(c + r));
      let j = -1, mv = 0;
      for (let i = lo; i <= hi; i++) if (P[i] > mv) { mv = P[i]; j = i; }
      if (j < 0) continue;
      let sw = 0, sx = 0;
      for (let i = j - cw; i <= j + cw; i++) if (i >= 0 && i < n) { sw += P[i]; sx += P[i] * i; }
      pts.push([k, sx / sw, mv]);
    }
    if (pts.length < 3) return null;
    const vals = pts.map((q) => q[2]).sort((x, y) => x - y);
    const med = vals[vals.length >> 1];
    good = pts.filter((q) => q[2] >= med * 0.35);
    if (good.length < 3) return null;
    let f = fit(good);
    if (!f) return null;
    // robust pass: drop peaks that don't sit on the fitted grid (art, occlusion) and refit
    const res = good.map(([k, x]) => Math.abs(x - (f[0] + k * f[1])));
    const mad = [...res].sort((x, y) => x - y)[res.length >> 1];
    const thr = Math.max(0.75, 3 * 1.4826 * mad);
    const kept = good.filter((_, i) => res[i] <= thr);
    if (kept.length >= 3 && kept.length < good.length) { const f2 = fit(kept); if (f2) { f = f2; good = kept; } }
    [a, b] = f;
  }
  let rs = 0, ws = 0;
  for (const [k, x, wv] of good) { rs += wv * (x - (a + k * b)) ** 2; ws += wv; }
  const rms = Math.sqrt(rs / ws);
  a = ((a % b) + b) % b;
  return { p: b, a: a + 0.5, z, rms, lines: good.length };
}

function axisConf(r) {
  if (!r) return 0;
  const cz = clamp01((r.z - 6) / 14);
  const cj = clamp01(1 - r.rms / Math.max(1.2, 0.06 * r.p));
  return cz * 0.55 + cj * 0.45;
}

function reconcile(prX, prY, X, Y) {
  if (!X && !Y) return null;
  const close = (a, b, t) => Math.abs(a - b) / ((a + b) / 2) < t;
  const cX = axisConf(X), cY = axisConf(Y);
  if (X && Y && close(X.p, Y.p, 0.015)) {
    return { x: X, y: Y, conf: clamp01(0.35 * Math.min(cX, cY) + 0.65 * ((cX + cY) / 2) + 0.08) };
  }
  // Disagreement: force both axes to one period (grids are square in practice).
  let P, pen = 0.8;
  if (X && Y && (close(X.p, 2 * Y.p, 0.03) || close(2 * X.p, Y.p, 0.03))) { P = Math.min(X.p, Y.p); pen = 0.9; }
  else P = (cX >= cY ? X : Y).p;
  const X2 = analyze(prX, P), Y2 = analyze(prY, P);
  if (!X2 || !Y2) return null;
  return { x: X2, y: Y2, conf: Math.min(axisConf(X2), axisConf(Y2)) * pen };
}

export function fromFilename(name, W, H) {
  if (!name) return null;
  const base = name.replace(/\.[a-z0-9]+$/i, '');
  const re = /(?<!\d)(\d{1,3})\s*[x×X]\s*(\d{1,3})(?!\d)/g;
  let m, best = null;
  while ((m = re.exec(base))) {
    const a = +m[1], b = +m[2];
    if (a < 4 || b < 4 || a > 200 || b > 200) continue;
    for (const [n, k] of [[a, b], [b, a]]) {
      const cw = W / n, ch = H / k, err = Math.abs(cw - ch) / ((cw + ch) / 2);
      if (err < 0.03 && (!best || err < best.err)) best = { n, k, cw, ch, err };
    }
  }
  if (!best) return null;
  return {
    originX: 0, originY: 0, cellW: best.cw, cellH: best.ch, method: 'filename',
    confidence: 0.9 - best.err * 3, label: `${best.n} × ${best.k} (from filename)`,
  };
}

export function guessGridless(W, H) {
  const out = new Map();
  const add = (n, conf) => {
    const cw = W / n, m = Math.round(H / cw);
    if (m < 4) return;
    const ch = H / m;
    if (Math.abs(cw - ch) / cw > 0.02) return;
    const prev = out.get(n);
    if (!prev || prev.confidence < conf) {
      out.set(n, { originX: 0, originY: 0, cellW: cw, cellH: ch, method: 'gridless', confidence: conf, label: `${n} × ${m}` });
    }
  };
  // common export sizes (Roll20 70, Foundry 100, Dungeondraft 256, 2x exports…) with a popularity nudge
  const COMMON = { 50: 0, 70: 0.03, 72: 0.01, 100: 0.03, 128: 0.01, 140: 0.02, 150: 0.01, 200: 0.02, 256: 0.02, 280: 0.01, 300: 0.01 };
  for (const [Sk, bonus] of Object.entries(COMMON)) {
    const S = +Sk, nw = W / S, nh = H / S, n = Math.round(nw), m = Math.round(nh);
    if (n < 8 || n > 100) continue;
    const e = Math.abs(nw - n) + Math.abs(nh - m);
    const prior = -Math.max(0, Math.abs(n - 28) - 10) * 0.004;
    if (e < 0.06) add(n, 0.42 - e + bonus + prior);
  }
  for (let n = 8; n <= 100; n++) {
    const c = W / n, m = H / c, e = Math.abs(m - Math.round(m));
    if (e < 0.04) {
      const intBonus = Math.abs(c - Math.round(c)) < 0.02 ? 0.05 : 0;
      const prior = -Math.max(0, Math.abs(n - 28) - 14) * 0.004;
      add(n, 0.28 - e * 2 + intBonus + prior);
    }
  }
  return [...out.values()].sort((a, b) => b.confidence - a.confidence).slice(0, 3);
}
