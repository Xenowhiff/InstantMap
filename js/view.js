// Canvas renderer + camera. World coordinates are map-image pixels.
import { store, tokenCenter, cellSize, cellDistance } from './state.js';
import { iconPath, STATUS_EMOJI } from './icons.js';
import { hexA } from './util.js';
import { route, collides, canSee } from './walls/geom.js';
import { drawWalls, drawFog } from './walls/draw.js';

const TAU = Math.PI * 2;
export const CONE_HALF = Math.atan(0.5); // 5e cone: width at the end equals its length

const imgCache = new Map();
function cachedImage(src) {
  let im = imgCache.get(src);
  if (!im) { im = new Image(); im.onload = () => { view.dirty = true; }; im.src = src; imgCache.set(src, im); }
  return im.complete && im.naturalWidth ? im : null;
}

export function fmtNum(v) { return Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1); }
export function distLabel(cells) {
  const sc = store.s?.map?.scale || { perCell: 5, unit: 'ft' };
  return `${fmtNum(cells * sc.perCell)} ${sc.unit}`;
}

export function pointInShape(sh, w) {
  const dx = w.x - sh.x, dy = w.y - sh.y;
  switch (sh.type) {
    case 'circle': return dx * dx + dy * dy <= sh.size * sh.size;
    case 'square': return dx >= 0 && dy >= 0 && dx <= sh.size && dy <= sh.size;
    case 'cone': {
      if (dx * dx + dy * dy > sh.size * sh.size) return false;
      let d = Math.atan2(dy, dx) - sh.angle;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      return Math.abs(d) <= CONE_HALF;
    }
    case 'line': {
      const c = Math.cos(sh.angle), s = Math.sin(sh.angle);
      const along = dx * c + dy * s, across = -dx * s + dy * c;
      return along >= 0 && along <= sh.size && Math.abs(across) <= sh.width / 2;
    }
  }
  return false;
}

export function tokenRadius(g, t) { return (t.size * Math.min(g.cellW, g.cellH)) / 2 * 0.9; }

/** Prop corners in world coordinates, clockwise from its own top left. */
export function propCorners(p) {
  const c = Math.cos(p.angle), s = Math.sin(p.angle);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
    const dx = (i * p.w) / 2, dy = (j * p.h) / 2;
    return { x: p.x + dx * c - dy * s, y: p.y + dx * s + dy * c };
  });
}
export function pointInProp(p, w) {
  const c = Math.cos(p.angle), s = Math.sin(p.angle), dx = w.x - p.x, dy = w.y - p.y;
  return Math.abs(dx * c + dy * s) <= p.w / 2 && Math.abs(-dx * s + dy * c) <= p.h / 2;
}
/** Where the turn handle of a selected prop sits, `gap` world pixels above its top edge. */
export function propTurnHandle(p, gap) {
  const r = p.h / 2 + gap;
  return { x: p.x + Math.sin(p.angle) * r, y: p.y - Math.cos(p.angle) * r };
}
export const TURN_GAP = 26; // screen pixels

export const view = {
  cv: null, ctx: null, dpr: 1, W: 0, H: 0,
  cam: { x: 0, y: 0, z: 1 },
  dirty: true,
  mapSrc: null, mapImg: null,
  mode: 'game', // 'game' | 'align'
  alignGrid: null,
  insetRight: 0, insetBottom: 0, // space covered by the align panel
  eph: { pings: [], lasers: new Map(), ghosts: new Map(), live: new Map(), props: new Map() },
  local: { drag: null, stroke: null, aoe: null, shapeMove: null, prop: null, box: null, selected: null, aim: null },

  init(cv) {
    this.cv = cv;
    this.ctx = cv.getContext('2d');
    addEventListener('resize', () => this.resize());
    this.resize();
    const loop = () => {
      requestAnimationFrame(loop);
      if (innerWidth !== this.W || innerHeight !== this.H) this.resize();
      if (this.dirty || this.animating()) { this.dirty = false; this.draw(); }
    };
    loop();
  },
  resize() {
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.W = innerWidth; this.H = innerHeight;
    this.cv.width = Math.round(this.W * this.dpr);
    this.cv.height = Math.round(this.H * this.dpr);
    this.dirty = true;
  },
  setMap(src, fit) {
    if (src === this.mapSrc) { if (fit) this.fit(); return; }
    this.mapSrc = src; this.mapImg = null; this.dirty = true;
    if (!src) return;
    const im = new Image();
    im.onload = () => { if (this.mapSrc !== src) return; this.mapImg = im; if (fit) this.fit(); this.dirty = true; };
    im.src = src;
  },
  mapSize() {
    if (this.mapImg) return { w: this.mapImg.naturalWidth, h: this.mapImg.naturalHeight };
    const m = store.s?.map;
    return m ? { w: m.imgW, h: m.imgH } : { w: 1000, h: 1000 };
  },
  fit() {
    const { w, h } = this.mapSize();
    const aw = this.W - this.insetRight, ah = this.H - this.insetBottom;
    const z = Math.min(aw / w, ah / h) * 0.92;
    this.cam = { z, x: w / 2 - aw / (2 * z), y: h / 2 - ah / (2 * z) };
    this.dirty = true;
  },
  lookAt(x, y, z) {
    const aw = this.W - this.insetRight, ah = this.H - this.insetBottom;
    this.cam = { z, x: x - aw / (2 * z), y: y - ah / (2 * z) };
    this.dirty = true;
  },
  center() { return this.toWorld((this.W - this.insetRight) / 2, (this.H - this.insetBottom) / 2); },
  toWorld(sx, sy) { return { x: sx / this.cam.z + this.cam.x, y: sy / this.cam.z + this.cam.y }; },
  toScreen(x, y) { return { x: (x - this.cam.x) * this.cam.z, y: (y - this.cam.y) * this.cam.z }; },
  zoomAt(sx, sy, z) {
    const w = this.toWorld(sx, sy);
    z = Math.max(0.03, Math.min(10, z));
    this.cam = { z, x: w.x - sx / z, y: w.y - sy / z };
    this.dirty = true;
  },
  grid() { return this.mode === 'align' ? this.alignGrid : store.s?.map?.grid; },
  animating() {
    const e = this.eph;
    return e.pings.length || e.lasers.size || e.ghosts.size || e.live.size || e.props.size;
  },

  /** Render the whole map with drawings and tokens (no selection/live effects) to a new canvas. */
  snapshot(maxSide = 2560) {
    if (!this.mapImg || this.mode !== 'game') return null;
    const { w, h } = this.mapSize();
    const z = Math.min(1, maxSide / Math.max(w, h));
    const cv = document.createElement('canvas');
    cv.width = Math.round(w * z); cv.height = Math.round(h * z);
    const keep = { ctx: this.ctx, cam: this.cam, dpr: this.dpr, W: this.W, H: this.H, eph: this.eph, local: this.local };
    Object.assign(this, {
      ctx: cv.getContext('2d'), cam: { x: 0, y: 0, z }, dpr: 1, W: cv.width, H: cv.height,
      eph: { pings: [], lasers: new Map(), ghosts: new Map(), live: new Map(), props: new Map() },
      local: { drag: null, stroke: null, aoe: null, shapeMove: null, prop: null, box: null, selected: null, aim: null },
    });
    try { this.draw(); } finally { Object.assign(this, keep); this.dirty = true; }
    return cv;
  },

  // ---------------- drawing ----------------
  draw() {
    const c = this.ctx, z = this.cam.z, d = this.dpr;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.fillStyle = '#07080c';
    c.fillRect(0, 0, this.W, this.H);
    c.setTransform(d * z, 0, 0, d * z, -this.cam.x * z * d, -this.cam.y * z * d);
    const { w: mw, h: mh } = this.mapSize();
    if (this.mapImg) {
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = z < 1 ? 'high' : 'medium';
      c.drawImage(this.mapImg, 0, 0);
    }
    if (this.mode === 'game' && store.s?.map) this.drawProps(c, performance.now()); // under the grid lines
    const g = this.grid();
    if (g && (this.mode === 'align' || g.visible)) this.drawGrid(c, g, mw, mh);
    if (this.mode === 'align') { this.drawBox(c); return; }
    const s = store.s;
    if (!s?.map) return;
    const now = performance.now();

    for (const st of Object.values(s.strokes)) this.drawStroke(c, st.points, st.color, st.width);
    for (const [id, L] of this.eph.live) {
      if (now - L.t > 4000) { this.eph.live.delete(id); continue; }
      this.drawStroke(c, L.points, L.color, L.width);
    }
    if (this.local.stroke) this.drawStroke(c, this.local.stroke.points, this.local.stroke.color, this.local.stroke.width);

    const sel = this.local.selected;
    for (const sh of Object.values(s.shapes)) {
      const mv = this.local.shapeMove;
      const shape = mv && mv.id === sh.id ? { ...sh, x: mv.x, y: mv.y } : sh;
      this.drawShape(c, shape, g, sel?.kind === 'shape' && sel.id === sh.id);
    }
    if (this.local.aoe) this.drawShape(c, this.local.aoe, g, true);

    const lines = this.targetLines(now);
    for (const l of lines) this.drawTargetLine(c, l);
    drawWalls(c, this, s, drawFog(c, this, s));
    if (store.isGM && s !== store.live && s.start) this.drawStart(c, s.start);

    const toks = Object.values(s.tokens).sort((a, b) => (a.kind === 'pc') - (b.kind === 'pc'));
    const drag = this.local.drag;
    for (const t of toks) {
      if (drag?.id === t.id) continue;
      const gh = this.eph.ghosts.get(t.id);
      if (gh && now - gh.t > 2000) this.eph.ghosts.delete(t.id);
      const p = gh && now - gh.t <= 2000 ? gh : tokenCenter(g, t);
      this.drawToken(c, t, p.x, p.y, g, sel?.kind === 'token' && sel.id === t.id);
    }
    if (drag && s.tokens[drag.id]) this.drawDrag(c, s.tokens[drag.id], drag, g);
    if (sel?.kind === 'prop' && s.props[sel.id]) this.drawPropHandles(c, this.propNow(s.props[sel.id]), g);

    for (const l of lines) if (l.text) this.label(c, l.text, l.x0 + (l.x1 - l.x0) * 0.62, l.y0 + (l.y1 - l.y0) * 0.62, 'middle', l.color);

    this.drawPings(c, now);
  },

  /** Where players will arrive in a scene that is being prepared. */
  drawStart(c, p) {
    const z = this.cam.z;
    c.beginPath(); c.arc(p.x, p.y, 11 / z, 0, TAU);
    c.fillStyle = 'rgba(61,220,132,.3)'; c.fill();
    c.lineWidth = 3 / z; c.strokeStyle = '#3ddc84'; c.stroke();
    this.label(c, 'Players arrive here', p.x, p.y + 17 / z, 'top', '#3ddc84');
  },

  /** A prop as it looks right now, including a move or resize in progress here or at the GM's. */
  propNow(p) {
    if (this.local.prop?.id === p.id) return { ...p, ...this.local.prop };
    const e = this.eph.props.get(p.id);
    return e ? { ...p, ...e.at } : p;
  },

  drawProps(c, now) {
    const s = store.s, z = this.cam.z;
    for (const [id, e] of this.eph.props) if (now - e.t > 2000) this.eph.props.delete(id);
    for (const p0 of Object.values(s.props).sort((a, b) => a.z - b.z)) {
      const p = this.propNow(p0), src = s.assets[p.asset]?.image, im = src && cachedImage(src);
      c.save();
      c.translate(p.x, p.y); c.rotate(p.angle);
      if (p.hidden) c.globalAlpha = 0.42;
      if (im) c.drawImage(im, -p.w / 2, -p.h / 2, p.w, p.h);
      if (p.hidden) { // only the GM ever has hidden props
        c.globalAlpha = 1; c.setLineDash([5 / z, 5 / z]); c.lineWidth = 1.5 / z; c.strokeStyle = '#ff2bd6';
        c.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      c.restore();
    }
  },

  drawPropHandles(c, p, g) {
    const z = this.cam.z, k = propCorners(p), t = propTurnHandle(p, TURN_GAP / z);
    c.beginPath();
    k.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath();
    c.moveTo((k[0].x + k[1].x) / 2, (k[0].y + k[1].y) / 2); c.lineTo(t.x, t.y);
    c.lineWidth = 3.5 / z; c.strokeStyle = 'rgba(0,0,0,.5)'; c.stroke();
    c.lineWidth = 1.5 / z; c.strokeStyle = '#00e5ff'; c.stroke();
    c.fillStyle = '#07080c'; c.lineWidth = 2 / z;
    for (const q of k) { c.beginPath(); c.rect(q.x - 5 / z, q.y - 5 / z, 10 / z, 10 / z); c.fill(); c.stroke(); }
    c.beginPath(); c.arc(t.x, t.y, 6 / z, 0, TAU); c.fill(); c.stroke();
    if (this.local.prop) {
      const cs = cellSize(g);
      this.label(c, `${fmtNum(p.w / cs)} × ${fmtNum(p.h / cs)} squares`, p.x, Math.max(...k.map((q) => q.y)) + 12 / z, 'top', '#00e5ff');
    }
  },

  /** Where a unit is on screen right now (it may be mid-drag), and the squares it would snap to. */
  livePlace(t, now) {
    const g = this.grid(), gh = this.eph.ghosts.get(t.id);
    const p = this.local.drag?.id === t.id ? this.local.drag : gh && now - gh.t <= 2000 ? gh : null;
    if (!p) return { ...tokenCenter(g, t), col: t.col, row: t.row, size: t.size };
    return { x: p.x, y: p.y, size: t.size, col: Math.round((p.x - g.originX) / g.cellW - t.size / 2), row: Math.round((p.y - g.originY) / g.cellH - t.size / 2) };
  },
  /** Target lines from rim to rim, plus the one being aimed. */
  targetLines(now = performance.now()) {
    const s = store.s, g = this.grid(), aim = this.local.aim, out = [];
    const add = (from, to, aiming) => {
      const a = s.tokens[from], b = s.tokens[to];
      if (!a || (!b && !aiming)) return;
      const p = this.livePlace(a, now), q = b ? this.livePlace(b, now) : aim;
      const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1, ra = tokenRadius(g, a), rb = b ? tokenRadius(g, b) : 0;
      if (!b && len <= ra) return;
      const k0 = Math.min(ra, len / 2) / len, k1 = 1 - Math.min(rb, len / 2) / len;
      out.push({
        from, x0: p.x + dx * k0, y0: p.y + dy * k0, x1: p.x + dx * k1, y1: p.y + dy * k1,
        color: a.color || '#9aa3b5', aiming, text: b ? distLabel(cellDistance(p, q)) + (canSee(s, p, q) ? '' : ' · blocked') : '',
      });
    };
    for (const [from, to] of Object.entries(s.targets || {})) if (aim?.from !== from) add(from, to, false);
    if (aim) add(aim.from, aim.to, true);
    return out;
  },
  drawTargetLine(c, l) {
    const z = this.cam.z, len = Math.hypot(l.x1 - l.x0, l.y1 - l.y0);
    if (len * z < 2) return;
    const ux = (l.x1 - l.x0) / len, uy = (l.y1 - l.y0) / len, a = Math.min(12 / z, len);
    const path = () => {
      c.beginPath(); c.moveTo(l.x0, l.y0); c.lineTo(l.x1, l.y1);
      c.moveTo(l.x1 - ux * a - uy * a * 0.6, l.y1 - uy * a + ux * a * 0.6); c.lineTo(l.x1, l.y1);
      c.lineTo(l.x1 - ux * a + uy * a * 0.6, l.y1 - uy * a - ux * a * 0.6);
    };
    c.save();
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (l.aiming) c.setLineDash([8 / z, 7 / z]);
    path(); c.lineWidth = 6 / z; c.strokeStyle = 'rgba(7,8,12,.7)'; c.stroke();
    path(); c.lineWidth = 3 / z; c.strokeStyle = l.color; c.stroke();
    c.restore();
  },

  drawGrid(c, g, mw, mh) {
    const z = this.cam.z, align = this.mode === 'align';
    if (Math.min(g.cellW, g.cellH) * z < 4) return;
    const v0 = this.toWorld(0, 0), v1 = this.toWorld(this.W, this.H);
    const x0 = Math.max(0, v0.x), x1 = Math.min(mw, v1.x), y0 = Math.max(0, v0.y), y1 = Math.min(mh, v1.y);
    if (x1 <= x0 || y1 <= y0) return;
    c.beginPath();
    for (let k = Math.ceil((x0 - g.originX) / g.cellW); ; k++) {
      const x = g.originX + k * g.cellW;
      if (x > x1) break;
      c.moveTo(x, y0); c.lineTo(x, y1);
    }
    for (let k = Math.ceil((y0 - g.originY) / g.cellH); ; k++) {
      const y = g.originY + k * g.cellH;
      if (y > y1) break;
      c.moveTo(x0, y); c.lineTo(x1, y);
    }
    if (align) {
      c.lineWidth = 3 / z; c.strokeStyle = 'rgba(0,0,0,.55)'; c.stroke();
      c.lineWidth = 1.25 / z; c.strokeStyle = 'rgba(0,229,255,.95)'; c.stroke();
    } else {
      c.lineWidth = 1 / z;
      c.strokeStyle = hexA(g.color || '#00e5ff', g.opacity ?? 0.35);
      c.stroke();
    }
  },

  drawBox(c) {
    const b = this.local.box;
    if (!b) return;
    const z = this.cam.z;
    const x = Math.min(b.x0, b.x1), y = Math.min(b.y0, b.y1), w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
    c.fillStyle = 'rgba(255,43,214,.12)'; c.fillRect(x, y, w, h);
    c.setLineDash([6 / z, 4 / z]); c.lineWidth = 2 / z; c.strokeStyle = '#ff2bd6'; c.strokeRect(x, y, w, h); c.setLineDash([]);
    if (b.n > 1) {
      c.beginPath();
      for (let i = 1; i < b.n; i++) { c.moveTo(x + (w * i) / b.n, y); c.lineTo(x + (w * i) / b.n, y + h); c.moveTo(x, y + (h * i) / b.n); c.lineTo(x + w, y + (h * i) / b.n); }
      c.lineWidth = 1 / z; c.stroke();
    }
  },

  drawStroke(c, pts, color, width) {
    if (!pts || pts.length < 2) return;
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    if (pts.length === 2) c.lineTo(pts[0] + 0.01, pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.lineWidth = width; c.strokeStyle = color;
    c.stroke();
  },

  drawShape(c, sh, g, selected) {
    const z = this.cam.z, cs = cellSize(g);
    c.beginPath();
    let lx = sh.x, ly = sh.y, text = '';
    switch (sh.type) {
      case 'circle': c.arc(sh.x, sh.y, sh.size, 0, TAU); text = `${distLabel(sh.size / cs)} radius`; break;
      case 'square': c.rect(sh.x, sh.y, sh.size, sh.size); lx = sh.x + sh.size / 2; ly = sh.y + sh.size / 2; text = `${distLabel(sh.size / cs)} square`; break;
      case 'cone':
        c.moveTo(sh.x, sh.y); c.arc(sh.x, sh.y, sh.size, sh.angle - CONE_HALF, sh.angle + CONE_HALF); c.closePath();
        lx = sh.x + Math.cos(sh.angle) * sh.size * 0.6; ly = sh.y + Math.sin(sh.angle) * sh.size * 0.6;
        text = `${distLabel(sh.size / cs)} cone`; break;
      case 'line': {
        const ca = Math.cos(sh.angle), sa = Math.sin(sh.angle), px = (-sa * sh.width) / 2, py = (ca * sh.width) / 2;
        const ex = sh.x + ca * sh.size, ey = sh.y + sa * sh.size;
        c.moveTo(sh.x + px, sh.y + py); c.lineTo(ex + px, ey + py); c.lineTo(ex - px, ey - py); c.lineTo(sh.x - px, sh.y - py); c.closePath();
        lx = sh.x + ca * sh.size * 0.5; ly = sh.y + sa * sh.size * 0.5;
        text = `${distLabel(sh.size / cs)} line`; break;
      }
    }
    c.fillStyle = hexA(sh.color, selected ? 0.3 : 0.2); c.fill();
    c.lineWidth = (selected ? 3 : 2) / z; c.strokeStyle = sh.color;
    if (selected) c.setLineDash([8 / z, 5 / z]);
    c.stroke(); c.setLineDash([]);
    if (sh.type === 'circle' || sh.type === 'cone' || sh.type === 'line') {
      c.beginPath(); c.arc(sh.x, sh.y, 3 / z, 0, TAU); c.fillStyle = sh.color; c.fill();
    }
    this.label(c, text, lx, ly, 'middle');
  },

  label(c, text, x, y, baseline = 'top', color = '#e8ecf4') {
    const z = this.cam.z, fs = 12 / z;
    c.font = `600 ${fs}px system-ui, sans-serif`;
    c.textAlign = 'center'; c.textBaseline = baseline;
    const w = c.measureText(text).width, pad = 4 / z;
    const top = baseline === 'top' ? y : y - fs / 2 - 1 / z;
    c.fillStyle = 'rgba(7,8,12,.78)';
    c.beginPath(); c.roundRect(x - w / 2 - pad, top - 2 / z, w + pad * 2, fs + 4 / z, 4 / z); c.fill();
    c.fillStyle = color; c.fillText(text, x, baseline === 'top' ? y : y);
  },

  drawToken(c, t, x, y, g, selected) {
    const z = this.cam.z, r = tokenRadius(g, t), d = this.dpr;
    const ring = t.color || '#9aa3b5';
    c.save();
    if (t.hidden) c.globalAlpha = 0.42;
    c.shadowColor = 'rgba(0,0,0,.65)'; c.shadowBlur = r * 0.35 * z * d; c.shadowOffsetY = r * 0.08 * z * d;
    c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = '#12141b'; c.fill();
    c.shadowColor = 'transparent';
    const im = t.image && cachedImage(t.image);
    if (im) {
      c.save(); c.beginPath(); c.arc(x, y, r * 0.94, 0, TAU); c.clip();
      c.drawImage(im, x - r, y - r, r * 2, r * 2); c.restore();
    } else {
      const gr = c.createRadialGradient(x, y - r * 0.3, r * 0.1, x, y, r);
      gr.addColorStop(0, hexA(ring, 0.35)); gr.addColorStop(1, hexA(ring, 0.08));
      c.fillStyle = gr; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
      const p = t.icon && iconPath(t.icon);
      if (p) {
        c.save(); c.translate(x - r * 0.62, y - r * 0.62); c.scale((r * 1.24) / 24, (r * 1.24) / 24);
        c.lineWidth = 2; c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = ring;
        c.shadowColor = ring; c.shadowBlur = 6 * z * d * (r / 30);
        c.stroke(p); c.restore();
      } else {
        const letters = (t.name || '?').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
        const num = /\s(\d+)$/.exec(t.name || '')?.[1];
        c.fillStyle = ring; c.font = `700 ${r * (letters.length > 1 ? 0.75 : 0.95)}px system-ui, sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(num && letters.length < 2 ? letters + num : letters, x, y + r * 0.04);
      }
    }
    c.beginPath(); c.arc(x, y, r, 0, TAU);
    c.lineWidth = Math.max(r * 0.11, 2 / z); c.strokeStyle = ring; c.stroke();
    if (selected) {
      c.beginPath(); c.arc(x, y, r + 5 / z, 0, TAU);
      c.setLineDash([6 / z, 4 / z]); c.lineWidth = 2 / z; c.strokeStyle = '#00e5ff'; c.stroke(); c.setLineDash([]);
    }
    if (t.hidden) { // eye-slash badge
      const bx = x - r * 0.75, by = y - r * 0.75, br = Math.max(r * 0.26, 7 / z);
      c.globalAlpha = 1; c.beginPath(); c.arc(bx, by, br, 0, TAU); c.fillStyle = '#ff2bd6'; c.fill();
      c.beginPath(); c.moveTo(bx - br * 0.5, by - br * 0.5); c.lineTo(bx + br * 0.5, by + br * 0.5);
      c.lineWidth = br * 0.25; c.strokeStyle = '#fff'; c.stroke();
    }
    c.restore();
    if (r * z < 9) return;
    // status icons around the rim
    const st = t.status || [];
    if (st.length) {
      const es = Math.max(r * 0.42, 11 / z);
      c.font = `${es}px system-ui, "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      st.forEach((k, i) => {
        const a = -Math.PI / 4 + i * 0.62;
        c.fillText(STATUS_EMOJI[k] || '•', x + Math.cos(a) * r, y + Math.sin(a) * r);
      });
    }
    // HP bar
    const s = store.s;
    if (t.hp && t.hp.max > 0 && (store.isGM || t.kind === 'pc' || s.settings.showEnemyHp || t.owner === store.me)) {
      const bw = r * 1.6, bh = Math.max(r * 0.13, 4 / z), bx = x - bw / 2, by = y - r - bh - 3 / z;
      const f = Math.max(0, Math.min(1, t.hp.cur / t.hp.max));
      c.fillStyle = 'rgba(7,8,12,.85)'; c.fillRect(bx - 1 / z, by - 1 / z, bw + 2 / z, bh + 2 / z);
      c.fillStyle = f > 0.5 ? '#3ddc84' : f > 0.25 ? '#ffb020' : '#ff3b5c';
      c.fillRect(bx, by, bw * f, bh);
    }
    this.label(c, t.name || '', x, y + r + 3 / z);
  },

  drawDrag(c, t, d, g) {
    const z = this.cam.z;
    const start = tokenCenter(g, { ...t, col: d.startCol, row: d.startRow });
    const col = Math.round((d.x - g.originX) / g.cellW - t.size / 2), row = Math.round((d.y - g.originY) / g.cellH - t.size / 2);
    const snap = tokenCenter(g, { ...t, col, row });
    const way = collides(store.s) ? route(store.s, { ...t, col: d.startCol, row: d.startRow }, col, row) : null;
    const stuck = collides(store.s) && !way, cells = way ? way.dist : Math.max(Math.abs(col - d.startCol), Math.abs(row - d.startRow));
    const color = stuck ? (store.isGM ? '#ffb020' : '#ff4d6d') : '#00e5ff';
    // snapped target footprint
    c.fillStyle = 'rgba(0,229,255,.14)'; c.strokeStyle = 'rgba(0,229,255,.7)'; c.lineWidth = 1.5 / z;
    c.fillRect(snap.x - (t.size * g.cellW) / 2, snap.y - (t.size * g.cellH) / 2, t.size * g.cellW, t.size * g.cellH);
    c.strokeRect(snap.x - (t.size * g.cellW) / 2, snap.y - (t.size * g.cellH) / 2, t.size * g.cellW, t.size * g.cellH);
    c.beginPath();
    for (const p of way ? way.pts : [start, snap]) c.lineTo(p.x, p.y);
    c.setLineDash([6 / z, 5 / z]); c.lineWidth = 2 / z; c.strokeStyle = color; c.stroke(); c.setLineDash([]);
    c.save(); c.globalAlpha = 0.9; this.drawToken(c, t, d.x, d.y, g, false); c.restore();
    this.label(c, stuck ? (store.isGM ? `${distLabel(cells)} · through a wall` : 'No way through') : distLabel(cells), d.x, d.y - tokenRadius(g, t) - 28 / z, 'top', color);
  },

  drawPings(c, now) {
    const z = this.cam.z;
    this.eph.pings = this.eph.pings.filter((p) => now - p.t0 < 1800);
    for (const p of this.eph.pings) {
      const a = (now - p.t0) / 1800;
      for (const k of [0, 0.3]) {
        const f = a - k;
        if (f < 0) continue;
        c.beginPath(); c.arc(p.x, p.y, (10 + 70 * f) / z, 0, TAU);
        c.lineWidth = 3 / z; c.strokeStyle = hexA(p.color, Math.max(0, 1 - f)); c.stroke();
      }
      c.beginPath(); c.arc(p.x, p.y, 6 / z, 0, TAU); c.fillStyle = hexA(p.color, 1 - a); c.fill();
    }
    for (const [id, L] of this.eph.lasers) {
      L.pts = L.pts.filter((p) => now - p.t < 900);
      if (!L.pts.length) { this.eph.lasers.delete(id); continue; }
      c.lineCap = 'round';
      for (let i = 1; i < L.pts.length; i++) {
        const p0 = L.pts[i - 1], p1 = L.pts[i], f = 1 - (now - p1.t) / 900;
        c.beginPath(); c.moveTo(p0.x, p0.y); c.lineTo(p1.x, p1.y);
        c.lineWidth = (2 + 4 * f) / z; c.strokeStyle = hexA(L.color, f); c.stroke();
      }
      const last = L.pts[L.pts.length - 1];
      c.beginPath(); c.arc(last.x, last.y, 5 / z, 0, TAU); c.fillStyle = L.color; c.fill();
    }
  },
};
