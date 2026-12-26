// Pointer/keyboard input: pan & zoom, token dragging, drawing, AoE, ping/laser, erase.
import { view, pointInShape, tokenRadius, pointInProp, propCorners, propTurnHandle, TURN_GAP } from './view.js';
import { store, tokenCenter, cellSize } from './state.js';
import { net } from './net.js';
import { uid, throttle, clone, toast } from './util.js';
import { duplicateProp, rememberSize } from './props.js';
import { collides, route } from './walls/geom.js';

export const tools = {
  tool: 'move',
  drawColor: null, // null = my color
  drawWidth: 1,    // 0 thin, 1 medium, 2 thick
  aoe: 'circle',
  hooks: {},       // set by ui.js / alignUI.js
};

export const GM_COLOR = '#ff2bd6';
export const myColor = () => (store.isGM ? GM_COLOR : store.s?.players[store.me]?.color || '#00e5ff');
export const canMove = (t) => store.me === 'gm' || t.owner === store.me || (t.controllers || []).includes(store.me);
export const canEdit = (o) => store.me === 'gm' || o.owner === store.me;

export function setTool(t) {
  tools.tool = t;
  view.local.selected = null;
  view.local.aim = null;
  tools.hooks.onTool?.(t);
  view.cv.style.cursor = t === 'move' ? 'default' : 'crosshair';
  view.dirty = true;
}

/** Point the aim at a spot, locking on to the unit under it. */
function aimAt(w) {
  const aim = view.local.aim, t = hitToken(w);
  Object.assign(aim, { x: w.x, y: w.y, to: t && t.id !== aim.from ? t.id : null });
  view.dirty = true;
}
function commitAim() {
  const { from, to } = view.local.aim;
  store.act('setTarget', { from, to });
  setTool('move');
}

export function hitToken(w) {
  const s = store.s, g = s.map.grid;
  const list = Object.values(s.tokens).sort((a, b) => (a.kind === 'pc') - (b.kind === 'pc'));
  for (let i = list.length - 1; i >= 0; i--) {
    const t = list[i], c = tokenCenter(g, t), r = tokenRadius(g, t);
    if ((w.x - c.x) ** 2 + (w.y - c.y) ** 2 <= r * r) return t;
  }
  return null;
}
export function hitShape(w) {
  const list = Object.values(store.s.shapes);
  for (let i = list.length - 1; i >= 0; i--) if (pointInShape(list[i], w)) return list[i];
  return null;
}

/** Topmost prop under a point. Locked ones only answer to the right-click menu. */
export function hitProp(w, withLocked = false) {
  const list = Object.values(store.s.props).sort((a, b) => b.z - a.z);
  return list.find((p) => (withLocked || !p.locked) && pointInProp(p, w)) || null;
}
/** The resize or turn handle of the selected prop under a point: a corner index, 'turn' or null. */
function propHandle(w, touch) {
  const sel = view.local.selected, p = sel?.kind === 'prop' && store.s.props[sel.id];
  if (!p || p.locked) return null;
  const z = view.cam.z, near = (q) => Math.hypot(w.x - q.x, w.y - q.y) * z;
  if (near(propTurnHandle(p, TURN_GAP / z)) < (touch ? 20 : 12)) return 'turn';
  // on a prop that is tiny on screen, leave its middle free for moving it
  const reach = Math.min(touch ? 20 : 11, Math.max(6, Math.min(p.w, p.h) * z * 0.3));
  const d = propCorners(p).map(near), i = d.indexOf(Math.min(...d));
  return d[i] < Math.max(reach, 6) ? i : null;
}
/** New position, size or angle of a prop for the current pointer position. */
function dragProp(o, w, shift) {
  const p = o.from;
  if (o.how === 'move') {
    let x = w.x - o.offX, y = w.y - o.offY;
    if (shift) { // line its top left corner up with the grid
      const [q] = propCorners({ ...p, x, y, angle: 0 }), s = snap(q, 0.5);
      x += s.x - q.x; y += s.y - q.y;
    }
    return { x: r1(x), y: r1(y) };
  }
  if (o.how === 'turn') {
    const step = Math.PI / (shift ? 12 : 4), a = Math.atan2(w.y - p.y, w.x - p.x) + Math.PI / 2, near = Math.round(a / step) * step;
    return { angle: shift || Math.abs(a - near) < 0.06 ? near : a };
  }
  // resize: the opposite corner stays put, proportions are kept
  const k = propCorners(p), from = k[(o.how + 2) % 4], to = k[o.how];
  const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy), min = (cellSize(store.s.map.grid) * 0.1) / Math.max(p.w, p.h);
  const f = Math.max(min, ((w.x - o.offX - from.x) * dx + (w.y - o.offY - from.y) * dy) / (len * len));
  return { x: r1(from.x + (dx * f) / 2), y: r1(from.y + (dy * f) / 2), w: r1(p.w * f), h: r1(p.h * f) };
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** "Ganger" → "Ganger 2" (or next free number). */
export function nextName(name) {
  const base = (name || 'Token').replace(/\s+\d+$/, '').trim() || 'Token';
  const re = new RegExp(`^${esc(base)}(?:\\s+(\\d+))?$`);
  let max = 0;
  for (const t of Object.values(store.s.tokens)) {
    const m = re.exec(t.name || '');
    if (m) max = Math.max(max, m[1] ? +m[1] : 1);
  }
  return max === 0 ? base : `${base} ${max + 1}`;
}

export function duplicateToken(t, dx = 0) {
  const n = { ...clone(t), id: uid(), name: nextName(t.name), col: t.col + dx, owner: null };
  if (n.kind === 'pc') n.kind = 'ally';
  store.act('addToken', { token: n });
  return n;
}

// ---- ephemeral (not stored) effects ----
export function onEph(e) {
  const now = performance.now();
  switch (e.k) {
    case 'ping': view.eph.pings.push({ x: e.x, y: e.y, color: e.color, t0: now }); break;
    case 'laser': {
      let L = view.eph.lasers.get(e.id);
      if (!L) { L = { pts: [], color: e.color }; view.eph.lasers.set(e.id, L); }
      L.pts.push({ x: e.x, y: e.y, t: now });
      break;
    }
    case 'drag': view.eph.ghosts.set(e.id, { x: e.x, y: e.y, t: now }); break;
    case 'dragEnd': view.eph.ghosts.delete(e.id); break;
    case 'prop': view.eph.props.set(e.id, { at: e.at, t: now }); break;
    case 'propEnd': view.eph.props.delete(e.id); break;
    case 'live': {
      let L = view.eph.live.get(e.id);
      if (!L) { L = { points: [], color: e.color, width: e.width }; view.eph.live.set(e.id, L); }
      L.points.push(...e.pts); L.t = now;
      break;
    }
    case 'liveEnd': view.eph.live.delete(e.id); break;
  }
  view.dirty = true;
}
const sendDrag = throttle((e) => net.eph(e), 50);
const sendLaser = throttle((e) => net.eph(e), 30);

// ---- input ----
const ptrs = new Map();
let op = null, lpTimer = null;
const r1 = (v) => Math.round(v * 10) / 10;

function snap(w, step) { // snap to grid lines (step 1) or half cells (step 0.5)
  const g = store.s.map.grid;
  return {
    x: g.originX + Math.round((w.x - g.originX) / (g.cellW * step)) * g.cellW * step,
    y: g.originY + Math.round((w.y - g.originY) / (g.cellH * step)) * g.cellH * step,
  };
}

function makeAoe(o, w) {
  const g = store.s.map.grid, cs = cellSize(g);
  const dx = w.x - o.x0, dy = w.y - o.y0;
  const cells = Math.max(1, Math.round(Math.hypot(dx, dy) / cs)), ang = Math.atan2(dy, dx);
  const base = { id: 'preview', type: tools.aoe, color: myColor(), owner: store.me, x: o.x0, y: o.y0 };
  switch (tools.aoe) {
    case 'circle': return { ...base, size: cells * cs };
    case 'cone': return { ...base, size: cells * cs, angle: ang };
    case 'line': return { ...base, size: cells * cs, width: cs, angle: ang };
    case 'square': {
      const side = Math.max(1, Math.round(Math.max(Math.abs(dx), Math.abs(dy)) / cs)) * cs;
      return { ...base, x: dx < 0 ? o.x0 - side : o.x0, y: dy < 0 ? o.y0 - side : o.y0, size: side };
    }
  }
}

function strokeHit(st, w, tol) {
  const p = st.points;
  for (let i = 0; i + 1 < p.length; i += 2) {
    const ax = p[i], ay = p[i + 1], bx = p[i + 2] ?? ax, by = p[i + 3] ?? ay;
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((w.x - ax) * dx + (w.y - ay) * dy) / L)) : 0;
    if ((w.x - ax - t * dx) ** 2 + (w.y - ay - t * dy) ** 2 <= tol * tol) return true;
  }
  return false;
}

function eraseAt(w) {
  const tol = 8 / view.cam.z;
  for (const st of Object.values(store.s.strokes)) {
    if (canEdit(st) && strokeHit(st, w, tol + st.width / 2)) store.act('removeStroke', { id: st.id });
  }
  for (const l of view.targetLines()) {
    if (canMove(store.s.tokens[l.from]) && strokeHit({ points: [l.x0, l.y0, l.x1, l.y1] }, w, tol)) store.act('removeTarget', { from: l.from });
  }
  const sh = hitShape(w);
  if (sh && canEdit(sh)) store.act('removeShape', { id: sh.id });
}

function flushLive(o) {
  if (!o || o.sent >= o.pts.length) return;
  net.eph({ k: 'live', id: o.id, pts: o.pts.slice(o.sent), color: o.color, width: o.width });
  o.sent = o.pts.length;
}
const sendLive = throttle(() => flushLive(op?.k === 'draw' ? op : null), 60);

function pos(e) { const r = view.cv.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; }
const panOp = (sx, sy) => ({ k: 'pan', sx, sy, cx: view.cam.x, cy: view.cam.y });

function abort() {
  if (!op) return;
  if (op.k === 'token') { view.local.drag = null; sendDrag.cancel(); net.eph({ k: 'dragEnd', id: op.id }); }
  if (op.k === 'draw') { view.local.stroke = null; sendLive.cancel(); net.eph({ k: 'liveEnd', id: op.id }); }
  if (op.k === 'aoe') view.local.aoe = null;
  if (op.k === 'target') view.local.aim = null;
  if (op.k === 'shape') view.local.shapeMove = null;
  if (op.k === 'prop') { view.local.prop = null; sendDrag.cancel(); net.eph({ k: 'propEnd', id: op.id }); }
  if (op.k === 'box') view.local.box = null;
  if (op.k === 'ext') op.cancel();
  op = null; view.dirty = true;
}

/** Another scene is on screen: let go of anything that was going on in the old one. */
export function dropInput() {
  abort();
  tools.hooks.wallCancel?.();
  for (const k of Object.keys(view.local)) view.local[k] = null;
  view.eph.pings = [];
  for (const k of ['lasers', 'ghosts', 'live', 'props']) view.eph[k].clear();
  view.dirty = true;
}

function context(sx, sy, w) {
  if (view.mode !== 'game' || !store.s?.map) return;
  if (tools.tool === 'walls') return tools.hooks.wallMenu?.(w, sx, sy);
  const t = hitToken(w);
  if (t) return tools.hooks.tokenMenu?.(t, sx, sy);
  const sh = hitShape(w);
  if (sh && canEdit(sh)) return tools.hooks.shapeMenu?.(sh, sx, sy);
  const p = store.isGM && hitProp(w, true);
  if (p) tools.hooks.propMenu?.(p, sx, sy);
}

function down(e) {
  tools.hooks.closeMenus?.();
  view.cv.setPointerCapture(e.pointerId);
  const { sx, sy } = pos(e);
  ptrs.set(e.pointerId, { x: sx, y: sy });
  if (ptrs.size === 2) {
    abort();
    const [a, b] = [...ptrs.values()];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    op = { k: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: view.cam.z, w: view.toWorld(mx, my) };
    return;
  }
  if (ptrs.size > 2) return;
  const w = view.toWorld(sx, sy);
  if (e.button === 1) { op = panOp(sx, sy); return; }
  if (e.button === 2) { context(sx, sy, w); return; }
  if (view.mode === 'align') { op = tools.hooks.alignDown?.(sx, sy, w) || panOp(sx, sy); return; }
  if (!store.s?.map) { op = panOp(sx, sy); return; }
  if (tools.hooks.pick) { op = { ...panOp(sx, sy), pick: true }; return; }
  if (e.pointerType === 'touch') {
    clearTimeout(lpTimer);
    lpTimer = setTimeout(() => { if (op && !op.moved) { abort(); context(sx, sy, w); } }, 550);
  }
  const g = store.s.map.grid;
  switch (tools.tool) {
    case 'move': {
      const how = store.isGM ? propHandle(w, e.pointerType === 'touch') : null;
      if (how != null) {
        const p = store.s.props[view.local.selected.id], q = how === 'turn' ? w : propCorners(p)[how];
        op = { k: 'prop', how, id: p.id, from: { ...p }, offX: w.x - q.x, offY: w.y - q.y, sx, sy };
        return;
      }
      const t = hitToken(w), door = store.isGM && !t && tools.hooks.wallDoor?.(w);
      if (door) { op = { ...panOp(sx, sy), door }; return; }
      if (t && canMove(t)) {
        const tok = e.altKey && store.isGM ? duplicateToken(t) : t;
        const c = tokenCenter(g, tok);
        op = { k: 'token', id: tok.id, offX: w.x - c.x, offY: w.y - c.y, sx, sy };
        view.local.drag = { id: tok.id, x: c.x, y: c.y, startCol: tok.col, startRow: tok.row };
        view.dirty = true;
        return;
      }
      const sh = hitShape(w);
      if (sh && canEdit(sh)) { op = { k: 'shape', id: sh.id, offX: w.x - sh.x, offY: w.y - sh.y, sx, sy }; return; }
      let p = store.isGM && !t && hitProp(w);
      if (p) {
        if (e.altKey) p = duplicateProp(p);
        op = { k: 'prop', how: 'move', id: p.id, from: { ...p }, offX: w.x - p.x, offY: w.y - p.y, sx, sy };
        view.local.selected = { kind: 'prop', id: p.id };
        view.dirty = true;
        return;
      }
      op = { ...panOp(sx, sy), clickToken: t?.id };
      return;
    }
    case 'draw': {
      const color = tools.drawColor || myColor(), width = cellSize(g) * [0.035, 0.07, 0.14][tools.drawWidth];
      op = { k: 'draw', id: uid(), pts: [r1(w.x), r1(w.y)], sent: 0, color, width, sx, sy };
      view.local.stroke = { points: op.pts, color, width };
      view.dirty = true;
      return;
    }
    case 'aoe': {
      const o = snap(w, tools.aoe === 'square' ? 1 : 0.5);
      op = { k: 'aoe', x0: o.x, y0: o.y, sx, sy };
      view.local.aoe = makeAoe(op, w);
      view.dirty = true;
      return;
    }
    case 'target': { // drag from unit to unit, or click one and then the other
      const t = hitToken(w), aim = view.local.aim;
      if (aim && t && t.id !== aim.from) { op = { k: 'target', sx, sy }; aimAt(w); return; }
      if (aim && t) { op = { k: 'target', sx, sy, again: true }; return; }
      if (t && canMove(t)) { view.local.aim = { from: t.id }; op = { k: 'target', sx, sy }; aimAt(w); return; }
      if (t) toast('You can only target from a unit you control');
      op = panOp(sx, sy);
      return;
    }
    case 'ping': op = { k: 'ping', x: w.x, y: w.y, sx, sy, t0: performance.now(), id: uid() }; return;
    case 'erase': op = { k: 'erase', sx, sy }; eraseAt(w); return;
    case 'walls': op = tools.hooks.wallDown?.(w, e, sx, sy) || panOp(sx, sy); return;
  }
}

function move(e) {
  const { sx, sy } = pos(e);
  if (!ptrs.has(e.pointerId)) { hover(sx, sy); return; }
  ptrs.set(e.pointerId, { x: sx, y: sy });
  if (!op) return;
  if (op.k === 'pinch') {
    const [a, b] = [...ptrs.values()];
    if (!b) return;
    const z = Math.max(0.03, Math.min(10, (op.z0 * Math.hypot(a.x - b.x, a.y - b.y)) / op.d0));
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    view.cam = { z, x: op.w.x - mx / z, y: op.w.y - my / z };
    view.dirty = true;
    return;
  }
  if (!op.moved && Math.hypot(sx - op.sx, sy - op.sy) > 4) op.moved = true;
  const w = view.toWorld(sx, sy);
  switch (op.k) {
    case 'pan':
      if (!op.moved) return;
      view.cam = { ...view.cam, x: op.cx - (sx - op.sx) / view.cam.z, y: op.cy - (sy - op.sy) / view.cam.z };
      view.dirty = true; break;
    case 'token': {
      const d = view.local.drag;
      d.x = w.x - op.offX; d.y = w.y - op.offY; view.dirty = true;
      const t = store.s.tokens[op.id];
      if (t && !t.hidden) sendDrag({ k: 'drag', id: op.id, x: r1(d.x), y: r1(d.y) });
      break;
    }
    case 'shape': if (op.moved) { view.local.shapeMove = { id: op.id, x: w.x - op.offX, y: w.y - op.offY }; view.dirty = true; } break;
    case 'prop': {
      if (!op.moved) break;
      const at = dragProp(op, w, e.shiftKey), p = store.s.props[op.id];
      view.local.prop = { id: op.id, ...at }; view.dirty = true;
      if (p && !p.hidden) sendDrag({ k: 'prop', id: op.id, at });
      break;
    }
    case 'draw': {
      const n = op.pts.length;
      if (Math.hypot(w.x - op.pts[n - 2], w.y - op.pts[n - 1]) * view.cam.z < 2.5) break;
      op.pts.push(r1(w.x), r1(w.y)); view.dirty = true; sendLive();
      break;
    }
    case 'aoe': view.local.aoe = makeAoe(op, w); view.dirty = true; break;
    case 'target': if (op.moved && view.local.aim) aimAt(w); break;
    case 'ping':
      if (op.moved || performance.now() - op.t0 > 250) {
        op.laser = true;
        const e2 = { k: 'laser', id: op.id, x: r1(w.x), y: r1(w.y), color: myColor() };
        onEph(e2); sendLaser(e2);
      }
      break;
    case 'erase': eraseAt(w); break;
    case 'ext': op.move(w, op); break;
    default: tools.hooks.alignMove?.(op, sx, sy, w);
  }
}

function up(e) {
  ptrs.delete(e.pointerId);
  clearTimeout(lpTimer);
  if (!op) return;
  if (op.k === 'pinch') { if (!ptrs.size) op = null; return; }
  const o = op;
  op = null;
  const { sx, sy } = pos(e);
  const w = view.toWorld(sx, sy);
  switch (o.k) {
    case 'pan':
      if (!o.moved && o.pick) { tools.hooks.pick?.(w); break; }
      if (!o.moved && o.door) { tools.hooks.wallToggle(o.door); break; }
      if (!o.moved) { view.local.aim = null; view.local.selected = o.clickToken && store.isGM ? { kind: 'token', id: o.clickToken } : null; view.dirty = true; }
      break;
    case 'token': {
      const d = view.local.drag, t = store.s.tokens[o.id], g = store.s.map.grid;
      view.local.drag = null; sendDrag.cancel();
      if (t && !t.hidden) net.eph({ k: 'dragEnd', id: o.id });
      if (t && o.moved) {
        const col = Math.round((d.x - g.originX) / g.cellW - t.size / 2), row = Math.round((d.y - g.originY) / g.cellH - t.size / 2);
        if (col === t.col && row === t.row) { /* back where it was */ }
        else if (!store.isGM && collides(store.s) && !route(store.s, t, col, row)) toast('There is no way through');
        else store.act('updateToken', { id: t.id, patch: { col, row } });
      } else if (t) view.local.selected = { kind: 'token', id: t.id };
      view.dirty = true;
      break;
    }
    case 'shape': {
      const m = view.local.shapeMove;
      view.local.shapeMove = null;
      if (o.moved && m) store.act('updateShape', { id: o.id, patch: { x: r1(m.x), y: r1(m.y) } });
      else view.local.selected = { kind: 'shape', id: o.id };
      view.dirty = true;
      break;
    }
    case 'prop': {
      const m = view.local.prop, p = store.s.props[o.id];
      view.local.prop = null; sendDrag.cancel();
      if (m && p) {
        const { id, ...patch } = m;
        store.act('updateProp', { id, patch });
        if (typeof o.how === 'number') rememberSize(p);
      }
      if (p && !p.hidden) net.eph({ k: 'propEnd', id: o.id });
      view.dirty = true;
      break;
    }
    case 'draw': {
      sendLive.cancel();
      view.local.stroke = null;
      if (o.pts.length >= 2) store.act('addStroke', { stroke: { id: o.id, points: o.pts, color: o.color, width: o.width, owner: store.me } });
      net.eph({ k: 'liveEnd', id: o.id });
      view.dirty = true;
      break;
    }
    case 'aoe': {
      const sh = { ...view.local.aoe, id: uid() };
      for (const k of ['x', 'y', 'size', 'width']) if (sh[k] != null) sh[k] = r1(sh[k]);
      view.local.aoe = null;
      store.act('addShape', { shape: sh });
      setTool('move');
      view.local.selected = { kind: 'shape', id: sh.id };
      break;
    }
    case 'target': {
      const aim = view.local.aim;
      if (!aim) break;
      if (aim.to) commitAim();
      else if (o.moved || o.again) { view.local.aim = null; view.dirty = true; } // let go over nothing, or clicked the same unit twice
      break;
    }
    case 'ping':
      if (!o.laser) { const p = { k: 'ping', x: r1(o.x), y: r1(o.y), color: myColor() }; onEph(p); net.eph(p); }
      break;
    case 'erase': break;
    case 'ext': o.up(w, o); break;
    default: tools.hooks.alignUp?.(o, w);
  }
}

function resizeCursor(corner) {
  const p = store.s.props[view.local.selected.id], q = propCorners(p)[corner];
  const a = ((Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI + 360) % 180;
  return a < 22.5 || a >= 157.5 ? 'ew-resize' : a < 67.5 ? 'nwse-resize' : a < 112.5 ? 'ns-resize' : 'nesw-resize';
}

function hover(sx, sy) {
  if (view.mode !== 'game' || !store.s?.map || tools.hooks.pick) return;
  if (tools.tool === 'walls') { tools.hooks.wallHover?.(view.toWorld(sx, sy)); return; }
  if (!['move', 'target'].includes(tools.tool)) return;
  if (tools.tool === 'target') { if (view.local.aim) aimAt(view.toWorld(sx, sy)); return; }
  const w = view.toWorld(sx, sy), how = store.isGM ? propHandle(w) : null;
  if (how != null) { view.cv.style.cursor = how === 'turn' ? 'alias' : resizeCursor(how); return; }
  const t = hitToken(w);
  if (!t && store.isGM && tools.hooks.wallDoor?.(w)) { view.cv.style.cursor = 'pointer'; return; }
  view.cv.style.cursor = (t ? canMove(t) : store.isGM && !hitShape(w) && hitProp(w)) ? 'grab' : 'default';
}

function key(e) {
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault(); store.undoLast(); view.dirty = true; return;
  }
  if (view.mode === 'align') { tools.hooks.alignKey?.(e); return; }
  if (e.key === 'Escape') { tools.hooks.wallCancel?.(); view.local.selected = null; view.local.aim = null; tools.hooks.closeMenus?.(); view.dirty = true; }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    const sel = view.local.selected;
    if (sel?.kind === 'shape') store.act('removeShape', { id: sel.id });
    else if (sel?.kind === 'token' && store.isGM) store.act('removeToken', { id: sel.id });
    else if (sel?.kind === 'prop' && store.isGM) store.act('removeProp', { id: sel.id });
    else if (sel?.kind === 'wall' && store.isGM) store.act('editWalls', { add: [], remove: [sel.id] });
    view.local.selected = null; view.dirty = true;
  }
}

export function initInput(cv) {
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', down);
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); clearTimeout(lpTimer); abort(); });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const { sx, sy } = pos(e);
    const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    view.zoomAt(sx, sy, view.cam.z * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)));
  }, { passive: false });
  addEventListener('keydown', key);
  cv.addEventListener('dragover', (e) => e.preventDefault());
  cv.addEventListener('drop', (e) => {
    e.preventDefault();
    const { sx, sy } = pos(e);
    tools.hooks.onDrop?.(e, view.toWorld(sx, sy));
  });
}
