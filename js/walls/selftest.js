// Dev-only: open the app with ?selftest=walls. Draws clean floor plans with known walls, runs "Find walls"
// on each and measures how much of the true wall length was found and how much of the result is real.
import { detectWalls } from './detect.js';
import { nearestOn } from './geom.js';
import { h } from '../util.js';

function rng(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function plan(R) { // split a rectangle into rooms, leave a door gap in each dividing wall
  const cell = Math.round(24 + R() * 16), W = 1400, H = Math.round(900 + R() * 300), cols = Math.floor(W / cell), rows = Math.floor(H / cell);
  const walls = [], add = (a, b, c, d) => walls.push([a * cell, b * cell, c * cell, d * cell]);
  const x0 = 2, y0 = 2, x1 = cols - 2, y1 = rows - 2;
  add(x0, y0, x1, y0); add(x1, y0, x1, y1); add(x1, y1, x0, y1); add(x0, y1, x0, y0);
  const split = (a, b, c, d, n) => {
    const w = c - a, t = d - b;
    if (n === 0 || Math.max(w, t) < 9) return;
    if (w > t) { const x = a + 4 + Math.floor(R() * (w - 7)), g = b + 1 + Math.floor(R() * (t - 2)); if (g > b) add(x, b, x, g); if (g + 1 < d) add(x, g + 1, x, d); split(a, b, x, d, n - 1); split(x, b, c, d, n - 1); }
    else { const y = b + 4 + Math.floor(R() * (t - 7)), g = a + 1 + Math.floor(R() * (w - 2)); if (g > a) add(a, y, g, y); if (g + 1 < c) add(g + 1, y, c, y); split(a, b, c, y, n - 1); split(a, y, c, d, n - 1); }
  };
  split(x0, y0, x1, y1, 4);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d'), dark = R() < 0.65;
  x.fillStyle = `hsl(${R() * 360},${R() * 25}%,${dark ? 60 + R() * 25 : 15 + R() * 15}%)`; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 500; i++) { x.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,255,255'},${R() * 0.07})`; x.fillRect(R() * W, R() * H, R() * 60, R() * 60); } // floor texture
  if (R() < 0.7) { x.strokeStyle = `rgba(0,0,0,${0.15 + R() * 0.3})`; x.lineWidth = 1; x.beginPath(); for (let i = 0; i < W; i += cell) { x.moveTo(i, 0); x.lineTo(i, H); } for (let i = 0; i < H; i += cell) { x.moveTo(0, i); x.lineTo(W, i); } x.stroke(); }
  for (let i = 0; i < 14; i++) { x.fillStyle = `hsl(${R() * 60},${30 + R() * 40}%,${30 + R() * 30}%)`; x.fillRect((3 + Math.floor(R() * (cols - 7))) * cell + 5, (3 + Math.floor(R() * (rows - 7))) * cell + 5, cell * (1 + R()), cell * (1 + R())); } // furniture
  x.strokeStyle = dark ? `hsl(${R() * 360},10%,${5 + R() * 15}%)` : `hsl(${R() * 360},10%,${65 + R() * 25}%)`;
  x.lineWidth = cell * (0.2 + R() * 0.3); x.lineCap = 'square'; x.beginPath();
  for (const w of walls) { x.moveTo(w[0], w[1]); x.lineTo(w[2], w[3]); } x.stroke();
  return { cv, x, walls, cell, W, H };
}

function covered(a, b, tol) { // share of the length of a that lies on b
  const B = b.map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 }));
  let hit = 0, all = 0;
  for (const [x1, y1, x2, y2] of a) { const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 4); for (let i = 0; i <= n; i++) { const p = { x: x1 + ((x2 - x1) * i) / n, y: y1 + ((y2 - y1) * i) / n }; all++; if (B.some((w) => nearestOn(w, p).d <= tol)) hit++; } }
  return all ? hit / all : 0;
}

export async function run(N = 12) {
  const out = h('pre', { style: { color: '#e8ecf4', font: '12px ui-monospace,monospace', padding: '16px' } });
  document.body.replaceChildren(out);
  const R = rng(777), rows = [];
  for (let i = 0; i < N; i++) {
    const m = plan(R), t0 = performance.now();
    const r = detectWalls({ data: m.x.getImageData(0, 0, m.W, m.H).data, w: m.W, h: m.H, cell: m.cell });
    const found = covered(m.walls, r.segs, m.cell * 0.3), real = covered(r.segs, m.walls, m.cell * 0.3);
    rows.push({ found, real, score: r.score, ms: performance.now() - t0 });
    out.textContent += `#${i} found ${(found * 100).toFixed(0)}%  real ${(real * 100).toFixed(0)}%  clear ${r.clear.toFixed(2)}  ${Math.round(rows[i].ms)} ms\n`;
    await new Promise((q) => setTimeout(q));
  }
  const avg = (k) => rows.reduce((s, r) => s + r[k], 0) / N;
  out.textContent += `\nWall length found: ${(avg('found') * 100).toFixed(0)}%   Of the result, real walls: ${(avg('real') * 100).toFixed(0)}%   ${Math.round(avg('ms'))} ms each`;
  window.selftestResult = { text: out.textContent };
}
