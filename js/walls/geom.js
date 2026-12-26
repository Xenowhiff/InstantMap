// Walls, doors and windows: movement collision and line of sight. No DOM, used by the GM and players.
//
// s.walls maps id → { id, x1, y1, x2, y2, kind: 'wall' | 'door' | 'window', open? } in map-image pixels.
// Every change replaces the s.walls object, so it doubles as the cache key.

export const wallsOf = (s) => s.walls || NONE;
const NONE = {};
const EPS = 1e-6;
const blocksMove = (w) => !(w.kind === 'door' && w.open);
const blocksSight = (w) => w.kind !== 'window' && !(w.kind === 'door' && w.open);

const cache = new WeakMap();
function index(s) {
  const key = wallsOf(s);
  let c = cache.get(key);
  if (!c) {
    const all = Object.values(key);
    c = { move: all.filter(blocksMove), sight: all.filter(blocksSight), buckets: null, grid: null, polys: new Map() };
    cache.set(key, c);
  }
  return c;
}
/** Walls that stop movement, listed by the grid squares they pass. */
function buckets(s) {
  const c = index(s), g = s.map.grid;
  if (c.grid !== g) {
    c.grid = g; c.buckets = new Map();
    for (const w of c.move) {
      const c0 = Math.floor((Math.min(w.x1, w.x2) - g.originX) / g.cellW - 0.01), c1 = Math.floor((Math.max(w.x1, w.x2) - g.originX) / g.cellW + 0.01);
      const r0 = Math.floor((Math.min(w.y1, w.y2) - g.originY) / g.cellH - 0.01), r1 = Math.floor((Math.max(w.y1, w.y2) - g.originY) / g.cellH + 0.01);
      for (let i = c0; i <= c1; i++) for (let j = r0; j <= r1; j++) { const k = `${i},${j}`; if (!c.buckets.has(k)) c.buckets.set(k, []); c.buckets.get(k).push(w); }
    }
  }
  return c.buckets;
}

function crosses(ax, ay, bx, by, w) {
  const rx = bx - ax, ry = by - ay, sx = w.x2 - w.x1, sy = w.y2 - w.y1, d = rx * sy - ry * sx;
  if (Math.abs(d) < EPS) return false;
  const t = ((w.x1 - ax) * sy - (w.y1 - ay) * sx) / d, u = ((w.x1 - ax) * ry - (w.y1 - ay) * rx) / d;
  return t > EPS && t < 1 - EPS && u >= -EPS && u <= 1 + EPS;
}
const clearOf = (list, ax, ay, bx, by) => { for (const w of list) if (crosses(ax, ay, bx, by, w)) return false; return true; };

/** Can a and b see each other? */
export const canSee = (s, a, b) => clearOf(index(s).sight, a.x, a.y, b.x, b.y);

// ---------------- movement ----------------
export const collides = (s) => !!s.map && s.settings.collide !== false && index(s).move.length > 0;

/**
 * Shortest walk for token t to (col, row) that goes around walls, or null if there is no way.
 * Diagonal steps count as one square, like the drag label. Returns { dist, pts: [{x, y}, …] }.
 */
export function route(s, t, col, row) {
  const g = s.map.grid, half = t.size / 2;
  const at = (c, r) => ({ x: g.originX + (c + half) * g.cellW, y: g.originY + (r + half) * g.cellH });
  const flat = Math.max(Math.abs(col - t.col), Math.abs(row - t.row));
  const a = at(t.col, t.row), b = at(col, row), move = index(s).move;
  if (!flat || clearOf(move, a.x, a.y, b.x, b.y)) return { dist: flat, pts: [a, b] };
  const f = flood(s, t), key = `${col},${row}`;
  if (!f.has(key)) return null;
  const cells = [];
  for (let k = key; k; k = f.get(k).prev) cells.push(k.split(',').map(Number));
  const p = cells.reverse().map(([c, r]) => at(c, r)), pts = [p[0]];
  for (let i = 0; i < p.length - 1;) { // pull the path tight for drawing
    let j = Math.min(p.length - 1, i + 60);
    while (j > i + 1 && !clearOf(move, p[i].x, p[i].y, p[j].x, p[j].y)) j--;
    pts.push(p[j]); i = j;
  }
  return { dist: f.get(key).dist, pts };
}

let last = null;
/** Every square token t can walk to: Map "col,row" → { dist, prev }. */
function flood(s, t) {
  const g = s.map.grid, walls = wallsOf(s);
  if (last && last.walls === walls && last.g === g && last.col === t.col && last.row === t.row && last.size === t.size) return last.f;
  const b = buckets(s), half = t.size / 2, off = 0.3;
  const X = (c) => g.originX + (c + half) * g.cellW, Y = (r) => g.originY + (r + half) * g.cellH;
  // Doors rarely line up with the middle of a square, so a step may also pass a little to either side.
  const open = (c0, r0, c1, r1) => {
    const list = new Set(), ox = Math.floor(half - 0.01), ex = Math.ceil(half);
    for (const [c, r] of [[c0, r0], [c1, r1]]) for (let i = ox - 1; i <= ex; i++) for (let j = ox - 1; j <= ex; j++) for (const w of b.get(`${c + i},${r + j}`) || []) list.add(w);
    if (!list.size) return true;
    const ax = X(c0), ay = Y(r0), bx = X(c1), by = Y(r1);
    if (clearOf(list, ax, ay, bx, by)) return true;
    if (c0 !== c1 && r0 !== r1) return false;
    for (const k of [off, -off]) {
      const px = c0 === c1 ? k * g.cellW : 0, py = r0 === r1 ? k * g.cellH : 0;
      if (clearOf(list, ax, ay, ax + px, ay + py) && clearOf(list, ax + px, ay + py, bx + px, by + py) && clearOf(list, bx + px, by + py, bx, by)) return true;
    }
    return false;
  };
  const m = 3, c0 = Math.min(t.col, Math.floor(-g.originX / g.cellW) - m), c1 = Math.max(t.col, Math.ceil((s.map.imgW - g.originX) / g.cellW) + m);
  const r0 = Math.min(t.row, Math.floor(-g.originY / g.cellH) - m), r1 = Math.max(t.row, Math.ceil((s.map.imgH - g.originY) / g.cellH) + m);
  const f = new Map([[`${t.col},${t.row}`, { dist: 0, prev: null }]]);
  let edge = [[t.col, t.row]];
  for (let dist = 1; edge.length; dist++) {
    const next = [];
    for (const [c, r] of edge) for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const C = c + dc, R = r + dr, k = `${C},${R}`;
      if (C < c0 || C > c1 || R < r0 || R > r1 || f.has(k) || !open(c, r, C, R)) continue;
      f.set(k, { dist, prev: `${c},${r}` }); next.push([C, R]);
    }
    edge = next;
  }
  last = { walls, g, col: t.col, row: t.row, size: t.size, f };
  return f;
}

// ---------------- line of sight ----------------
export const visionOn = (s) => !!s?.map && !!s.settings.vision && s.settings.vision !== 'off';
const center = (g, t) => ({ x: g.originX + (t.col + t.size / 2) * g.cellW, y: g.originY + (t.row + t.size / 2) * g.cellH });

/** Points player `pid` sees from: their own token and any they control, or the whole party's. */
export function eyes(s, pid) {
  const g = s.map.grid;
  return Object.values(s.tokens).filter((t) => t.owner === pid || (t.controllers || []).includes(pid) || (s.settings.shareVision && t.owner)).map((t) => center(g, t));
}

/** Should player `pid` know about token t? */
export function tokenVisible(s, pid, t, from = null) {
  if (t.hidden) return false;
  if (!visionOn(s) || t.owner === pid || (t.controllers || []).includes(pid)) return true;
  const g = s.map.grid, c = center(g, t), rx = t.size * g.cellW * 0.35, ry = t.size * g.cellH * 0.35;
  // from the token's middle, so a rim poking through a thin wall doesn't show it
  const spots = [c, { x: c.x + rx, y: c.y }, { x: c.x - rx, y: c.y }, { x: c.x, y: c.y + ry }, { x: c.x, y: c.y - ry }].filter((p, i) => !i || canSee(s, c, p));
  return (from || eyes(s, pid)).some((e) => spots.some((p) => canSee(s, e, p)));
}

/** Polygon of everything visible from p, as [x, y, x, y, …]. */
export function sightPolygon(s, p) {
  const c = index(s), W = s.map.imgW, H = s.map.imgH, key = `${p.x},${p.y},${W},${H}`;
  if (c.polys.has(key)) return c.polys.get(key);
  const x0 = Math.min(0, p.x) - 5, y0 = Math.min(0, p.y) - 5, x1 = Math.max(W, p.x) + 5, y1 = Math.max(H, p.y) + 5;
  const segs = [...c.sight.map((w) => [w.x1 - p.x, w.y1 - p.y, w.x2 - p.x, w.y2 - p.y]), ...[[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]].map((b) => [b[0] - p.x, b[1] - p.y, b[2] - p.x, b[3] - p.y])];
  const angles = new Set();
  for (const q of segs) for (const [x, y] of [[q[0], q[1]], [q[2], q[3]]]) { const a = Math.atan2(y, x); angles.add(a - 1e-5); angles.add(a); angles.add(a + 1e-5); }
  const out = [];
  for (const a of [...angles].sort((u, v) => u - v)) {
    const dx = Math.cos(a), dy = Math.sin(a);
    let best = Infinity;
    for (const q of segs) {
      const sx = q[2] - q[0], sy = q[3] - q[1], d = dx * sy - dy * sx;
      if (d < EPS && d > -EPS) continue;
      const t = (q[0] * sy - q[1] * sx) / d;
      if (t < 0 || t >= best) continue;
      const u = (q[0] * dy - q[1] * dx) / d;
      if (u >= -EPS && u <= 1 + EPS) best = t;
    }
    if (best < Infinity) out.push(p.x + dx * best, p.y + dy * best);
  }
  if (c.polys.size > 40) c.polys.clear();
  c.polys.set(key, out);
  return out;
}

// ---------------- editing helpers ----------------
export function nearestOn(w, p) {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / L)) : 0;
  const x = w.x1 + t * dx, y = w.y1 + t * dy;
  return { x, y, t, d: Math.hypot(p.x - x, p.y - y) };
}

/** Pieces left of walls that run along segment d (a new door or window) once its span is cut out. */
export function cutFor(walls, d, tol) {
  const L = Math.hypot(d.x2 - d.x1, d.y2 - d.y1), ux = (d.x2 - d.x1) / L, uy = (d.y2 - d.y1) / L;
  const remove = [], add = [];
  for (const w of walls) {
    const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    if (!l || Math.abs(((w.x2 - w.x1) * ux + (w.y2 - w.y1) * uy) / l) < 0.96) continue;
    const along = (x, y) => (x - d.x1) * ux + (y - d.y1) * uy, off = (x, y) => Math.abs(-(x - d.x1) * uy + (y - d.y1) * ux);
    let [a, b] = [[w.x1, w.y1], [w.x2, w.y2]];
    if (along(...a) > along(...b)) [a, b] = [b, a];
    const pa = along(...a), pb = along(...b), lo = Math.max(0, pa), hi = Math.min(L, pb);
    if (hi - lo < 1) continue;
    const pt = (k) => { const f = (k - pa) / (pb - pa); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
    if (off(...pt((lo + hi) / 2)) > tol) continue;
    remove.push(w.id);
    if (lo - pa > 1) add.push([...a, ...pt(lo)].concat(w.kind));
    if (pb - hi > 1) add.push([...pt(hi), ...b].concat(w.kind));
  }
  return { remove, add };
}
