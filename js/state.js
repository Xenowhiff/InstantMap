// Shared game state, the operations that change it, permissions and undo.
import { clone } from './util.js';

export function newState(roomId) {
  return { version: 1, roomId, map: null, tokens: {}, shapes: {}, strokes: {}, props: {}, assets: {}, players: {}, settings: { showEnemyHp: false } };
}

/** Bring a state from a file, autosave or older GM up to date, and drop prop images nothing uses any more. */
export function normalize(s) {
  s.props ||= {}; s.assets ||= {};
  const used = new Set(Object.values(s.props).map((p) => p.asset));
  for (const id of Object.keys(s.assets)) if (!used.has(id)) delete s.assets[id];
  return s;
}

export function tokenCenter(g, t) {
  return { x: g.originX + (t.col + t.size / 2) * g.cellW, y: g.originY + (t.row + t.size / 2) * g.cellH };
}
export const cellAt = (g, x, y) => ({ col: Math.floor((x - g.originX) / g.cellW), row: Math.floor((y - g.originY) / g.cellH) });
export const cellSize = (g) => (g.cellW + g.cellH) / 2;

/** Nearest cell (spiral search) not covered by any token. */
export function freeCellNear(s, col, row) {
  const taken = new Set();
  for (const t of Object.values(s.tokens)) for (let i = 0; i < t.size; i++) for (let j = 0; j < t.size; j++) taken.add(`${t.col + i},${t.row + j}`);
  for (let r = 0; r < 40; r++) {
    for (let dc = -r; dc <= r; dc++) for (let dr = -r; dr <= r; dr++) {
      if (Math.max(Math.abs(dc), Math.abs(dr)) === r && !taken.has(`${col + dc},${row + dr}`)) return { col: col + dc, row: row + dr };
    }
  }
  return { col, row };
}

/** Apply an operation. Deterministic: GM and every player run the same code. */
export function applyOp(s, op, d) {
  switch (op) {
    case 'setMap': {
      s.map = d.map; s.shapes = {}; s.strokes = {}; s.props = {}; s.assets = {};
      let row = 0;
      for (const id of Object.keys(s.tokens)) {
        const t = s.tokens[id];
        if (t.kind !== 'pc') { delete s.tokens[id]; continue; }
        t.col = 0; t.row = row; row += t.size;
      }
      break;
    }
    case 'setGrid': { // keep tokens on the same spot of the image
      const og = s.map.grid, ng = d.grid;
      for (const t of Object.values(s.tokens)) {
        const c = tokenCenter(og, t);
        t.col = Math.round((c.x - ng.originX) / ng.cellW - t.size / 2);
        t.row = Math.round((c.y - ng.originY) / ng.cellH - t.size / 2);
      }
      s.map.grid = d.grid;
      if (d.scale) s.map.scale = d.scale;
      break;
    }
    case 'setGridView': Object.assign(s.map.grid, d.patch); break;
    case 'setScale': s.map.scale = d.scale; break;
    case 'addToken': s.tokens[d.token.id] = d.token; break;
    case 'updateToken': if (s.tokens[d.id]) Object.assign(s.tokens[d.id], d.patch); break;
    case 'removeToken': delete s.tokens[d.id]; break;
    case 'addAsset': s.assets[d.id] = d.asset; break; // prop image, stored once however many copies are placed
    case 'addProp': s.props[d.prop.id] = d.prop; break;
    case 'updateProp': if (s.props[d.id]) Object.assign(s.props[d.id], d.patch); break;
    case 'removeProp': delete s.props[d.id]; break;
    case 'addShape': s.shapes[d.shape.id] = d.shape; break;
    case 'updateShape': if (s.shapes[d.id]) Object.assign(s.shapes[d.id], d.patch); break;
    case 'removeShape': delete s.shapes[d.id]; break;
    case 'addStroke': s.strokes[d.stroke.id] = d.stroke; break;
    case 'removeStroke': delete s.strokes[d.id]; break;
    case 'clearStrokes': s.strokes = {}; break;
    case 'clearShapes': s.shapes = {}; break;
    case 'setPlayer': s.players[d.id] = d.player; break;
    case 'removePlayer': delete s.players[d.id]; break;
    case 'setSettings': Object.assign(s.settings, d.patch); break;
  }
}

/** Can `who` ('gm' or a playerId) perform this op? */
export function allowed(s, who, op, d) {
  if (who === 'gm') return true;
  if (!who || !s) return false;
  switch (op) {
    case 'updateToken': {
      const t = s.tokens[d.id];
      if (!t || t.hidden) return false;
      const own = t.owner === who;
      if (!own && !(t.controllers || []).includes(who)) return false;
      const keys = own ? ['col', 'row', 'name', 'color', 'image', 'status'] : ['col', 'row'];
      return Object.keys(d.patch).every((k) => keys.includes(k));
    }
    case 'addShape': return d.shape?.owner === who;
    case 'addStroke': return d.stroke?.owner === who;
    case 'updateShape': return s.shapes[d.id]?.owner === who && Object.keys(d.patch).every((k) => k === 'x' || k === 'y');
    case 'removeShape': return s.shapes[d.id]?.owner === who;
    case 'removeStroke': return s.strokes[d.id]?.owner === who;
    case 'setPlayer': {
      const p = s.players[d.id];
      return d.id === who && p && d.player.tokenId === p.tokenId && d.player.online === p.online;
    }
    default: return false;
  }
}

/** Ops that undo `op` (computed before it is applied). */
function inverse(s, op, d) {
  const prev = (obj, patch) => Object.fromEntries(Object.keys(patch).map((k) => [k, clone(obj[k]) ?? null]));
  switch (op) {
    case 'addToken': return [['removeToken', { id: d.token.id }]];
    case 'removeToken': return s.tokens[d.id] && [['addToken', { token: clone(s.tokens[d.id]) }]];
    case 'updateToken': return s.tokens[d.id] && [['updateToken', { id: d.id, patch: prev(s.tokens[d.id], d.patch) }]];
    case 'addProp': return [['removeProp', { id: d.prop.id }]];
    case 'removeProp': return s.props[d.id] && [['addProp', { prop: clone(s.props[d.id]) }]];
    case 'updateProp': return s.props[d.id] && [['updateProp', { id: d.id, patch: prev(s.props[d.id], d.patch) }]];
    case 'addShape': return [['removeShape', { id: d.shape.id }]];
    case 'removeShape': return s.shapes[d.id] && [['addShape', { shape: clone(s.shapes[d.id]) }]];
    case 'updateShape': return s.shapes[d.id] && [['updateShape', { id: d.id, patch: prev(s.shapes[d.id], d.patch) }]];
    case 'addStroke': return [['removeStroke', { id: d.stroke.id }]];
    case 'removeStroke': return s.strokes[d.id] && [['addStroke', { stroke: clone(s.strokes[d.id]) }]];
    case 'clearStrokes': return Object.values(s.strokes).map((st) => ['addStroke', { stroke: clone(st) }]);
    case 'clearShapes': return Object.values(s.shapes).map((sh) => ['addShape', { shape: clone(sh) }]);
    case 'setGrid': return [['setGrid', { grid: clone(s.map.grid), scale: clone(s.map.scale) }]];
    case 'setGridView': return [['setGridView', { patch: prev(s.map.grid, d.patch) }]];
    case 'setScale': return [['setScale', { scale: clone(s.map.scale) }]];
    case 'setSettings': return [['setSettings', { patch: prev(s.settings, d.patch) }]];
    default: return null;
  }
}

export const store = {
  s: null,
  me: 'gm',
  isGM: true,
  undo: [],
  subs: new Set(),
  net: null, // set by net.js: { local(op, d) }
  set(state) { this.s = normalize(state); this.undo = []; this.emit('reset'); },
  on(fn) { this.subs.add(fn); return () => this.subs.delete(fn); },
  emit(kind, d) { for (const f of this.subs) f(kind, d); },
  /** Perform a local action: permission check, undo record, apply, network. */
  act(op, d, { undo = true } = {}) {
    if (!this.s || !allowed(this.s, this.me, op, d)) return false;
    const inv = undo ? inverse(this.s, op, d) : null;
    applyOp(this.s, op, d);
    if (inv?.length) { this.undo.push(inv); if (this.undo.length > 200) this.undo.shift(); }
    if (op === 'setMap') this.undo = [];
    this.net?.local(op, d);
    this.emit(op, d);
    return true;
  },
  /** Apply an op received from the network. */
  remote(op, d) { applyOp(this.s, op, d); this.emit(op, d); },
  undoLast() {
    const inv = this.undo.pop();
    if (inv) for (const [op, d] of inv) this.act(op, d, { undo: false });
  },
};
