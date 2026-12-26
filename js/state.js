// Shared game state, the operations that change it, permissions and undo.
import { clone, uid } from './util.js';

// One state object is one scene: a map with everything on it. A game can have several (GM only, in store.scenes).
// They all share the same `players` and `settings` objects. Players are only ever sent the live scene.
export function newState(roomId) {
  return { version: 1, roomId, sceneId: uid(), map: null, tokens: {}, shapes: {}, strokes: {}, targets: {}, props: {}, assets: {}, walls: {}, players: {}, settings: { showEnemyHp: false } };
}

/** Bring a state from a file, autosave or older GM up to date, and drop prop images nothing uses any more. */
export function normalize(s) {
  s.props ||= {}; s.assets ||= {}; s.walls ||= {};
  const used = new Set(Object.values(s.props).map((p) => p.asset));
  for (const id of Object.keys(s.assets)) if (!used.has(id)) delete s.assets[id];
  return s;
}

export const sceneName = (s) => s.sceneName || s.map?.name || 'Scene';

/** A scene without the parts all scenes share. */
export function sceneOnly(s) {
  const { version, roomId, players, settings, ...own } = s;
  return own;
}
/**
 * The whole game as one object for save files: the live scene on top, exactly like a save from before scenes, and the
 * others in `scenes` (where the live one is only a { sceneId } that marks its place).
 */
export function pack(scenes, live) {
  return scenes.length > 1 ? { ...live, scenes: scenes.map((s) => (s === live ? { sceneId: s.sceneId } : sceneOnly(s))) } : live;
}
/** Every scene in a saved game or in the state a player was sent. The live one is the one with the same sceneId as `state`. */
export function unpack(state) {
  const { scenes = [], ...live } = state;
  normalize(live);
  const all = scenes.filter((e) => e.sceneId === live.sceneId || e.map)
    .map((e) => (e.sceneId === live.sceneId ? live : normalize({ ...newState(live.roomId), ...e, players: live.players, settings: live.settings })));
  if (!all.includes(live)) all.unshift(live);
  return { live, all };
}

export function tokenCenter(g, t) {
  return { x: g.originX + (t.col + t.size / 2) * g.cellW, y: g.originY + (t.row + t.size / 2) * g.cellH };
}
export const cellAt = (g, x, y) => ({ col: Math.floor((x - g.originX) / g.cellW), row: Math.floor((y - g.originY) / g.cellH) });
export const cellSize = (g) => (g.cellW + g.cellH) / 2;

/** Squares between two units, counted from their nearest squares. Diagonals count as 1, like movement. */
export function cellDistance(a, b) {
  const gap = (p, ps, q, qs) => Math.max(0, q - (p + ps - 1), p - (q + qs - 1));
  return Math.max(gap(a.col, a.size, b.col, b.size), gap(a.row, a.size, b.row, b.size));
}

/** Target lines touching a unit, as [from, to] token ids. Older saves have no `targets`. */
export const targetsOf = (s, id) => Object.entries(s.targets || {}).filter(([from, to]) => from === id || to === id);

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
      s.map = d.map; s.shapes = {}; s.strokes = {}; s.targets = {}; s.props = {}; s.assets = {}; s.walls = d.walls || {};
      delete s.start; delete s.party;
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
    case 'removeToken':
      for (const [from] of targetsOf(s, d.id)) delete s.targets[from];
      delete s.tokens[d.id];
      break;
    // targets: { fromTokenId: toTokenId }, so each unit has at most one target
    case 'setTarget': if (s.tokens[d.from] && s.tokens[d.to]) (s.targets ||= {})[d.from] = d.to; break;
    case 'removeTarget': if (s.targets) delete s.targets[d.from]; break;
    case 'clearTargets': s.targets = {}; break;
    case 'addAsset': s.assets[d.id] = d.asset; break; // prop image, stored once however many copies are placed
    case 'addProp': s.props[d.prop.id] = d.prop; break;
    case 'updateProp': if (s.props[d.id]) Object.assign(s.props[d.id], d.patch); break;
    case 'removeProp': delete s.props[d.id]; break;
    case 'editWalls': { // a new object each time: walls/geom.js uses it as a cache key
      const walls = { ...s.walls };
      for (const id of d.remove) delete walls[id];
      for (const w of d.add) walls[w.id] = w;
      s.walls = walls;
      break;
    }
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
    case 'setTarget': case 'removeTarget': {
      const mine = (t) => t && !t.hidden && (t.owner === who || (t.controllers || []).includes(who));
      if (!mine(s.tokens[d.from])) return false;
      return op === 'removeTarget' || (d.to !== d.from && !!s.tokens[d.to] && !s.tokens[d.to].hidden);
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
    case 'removeToken': return s.tokens[d.id] && [['addToken', { token: clone(s.tokens[d.id]) }],
      ...targetsOf(s, d.id).map(([from, to]) => ['setTarget', { from, to }])];
    case 'updateToken': return s.tokens[d.id] && [['updateToken', { id: d.id, patch: prev(s.tokens[d.id], d.patch) }]];
    case 'addProp': return [['removeProp', { id: d.prop.id }]];
    case 'removeProp': return s.props[d.id] && [['addProp', { prop: clone(s.props[d.id]) }]];
    case 'updateProp': return s.props[d.id] && [['updateProp', { id: d.id, patch: prev(s.props[d.id], d.patch) }]];
    case 'setTarget': case 'removeTarget': {
      const to = s.targets?.[d.from];
      return to ? [['setTarget', { from: d.from, to }]] : op === 'setTarget' ? [['removeTarget', { from: d.from }]] : null;
    }
    case 'clearTargets': return Object.entries(s.targets || {}).map(([from, to]) => ['setTarget', { from, to }]);
    case 'editWalls': return [['editWalls', { remove: d.add.map((w) => w.id), add: d.remove.map((id) => clone(s.walls[id])).filter(Boolean) }]];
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
  s: null,      // the scene on this screen
  scenes: [],   // GM: every scene, in list order. Player: just the one they were sent.
  live: null,   // the scene the players are in. The GM can look at another one.
  unsaved: new Set(), // scenes changed since the last autosave
  me: 'gm',
  isGM: true,
  undos: new Map(), // sceneId -> list of undo steps
  subs: new Set(),
  net: null, // set by net.js: { local(op, d) }
  get undo() {
    const id = this.s?.sceneId;
    if (!this.undos.has(id)) this.undos.set(id, []);
    return this.undos.get(id);
  },
  /** Replace the whole game. */
  set(state) {
    if (this.isGM) state.sceneId ||= uid(); // saves from before scenes
    const { live, all } = unpack(state);
    this.s = this.live = live; this.scenes = all; this.unsaved = new Set(all);
    this.undos.clear(); this.emit('reset');
  },
  /** Player: the GM sent everything again. Returns true if it is another scene than before. */
  sync(state) {
    if (state.sceneId !== this.s?.sceneId) { this.set(state); return true; }
    this.s = this.live = normalize(state); this.scenes = [this.s]; this.emit('reset');
    return false;
  },
  /** GM: look at another scene. The players stay where they are. */
  look(scene) { this.s = scene; this.emit('reset'); },
  on(fn) { this.subs.add(fn); return () => this.subs.delete(fn); },
  /** `s` is the scene that changed, which may not be the one on screen. */
  emit(kind, d, s = this.s) { this.unsaved.add(s); for (const f of this.subs) f(kind, d, s); },
  /** Perform a local action: permission check, undo record, apply, network. */
  act(op, d, { undo = true } = {}) {
    if (!this.s || !allowed(this.s, this.me, op, d)) return false;
    const inv = undo ? inverse(this.s, op, d) : null;
    applyOp(this.s, op, d);
    if (inv?.length) { this.undo.push(inv); if (this.undo.length > 200) this.undo.shift(); }
    if (op === 'setMap') this.undos.delete(this.s.sceneId);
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
