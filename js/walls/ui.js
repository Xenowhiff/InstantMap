// GM side of walls: the Walls tool, the Map tab section and the "Find walls" panel.
import { h, uid, toast, pickFile, loadImage, fileToDataURL } from '../util.js';
import { UI, svg } from '../icons.js';
import { store, cellSize } from '../state.js';
import { view } from '../view.js';
import { tools, setTool } from '../tools.js';
import { placeMenu, closeMenus } from '../ui.js';
import { wallsOf, nearestOn, cutFor } from './geom.js';
import { wallView } from './draw.js';
import { detectWalls } from './detect.js';

const MODES = [
  ['wall', 'Wall', 'Drag to draw a wall, or click from corner to corner. Esc or right-click ends the chain.'],
  ['room', 'Room', 'Drag a box to wall in a room.'],
  ['door', 'Door', 'Drag along a wall to put a door in it. With the Move tool, click a door to open or close it.'],
  ['window', 'Window', 'Drag along a wall to put a window in it. Windows can be seen through but not walked through.'],
  ['edit', 'Edit', 'Drag a corner or a wall to move it. Right-click a wall to change or delete it.'],
  ['erase', 'Erase', 'Drag over walls to remove them.'],
];
let mode = 'wall', snap = true, chain = null;
const r1 = (v) => Math.round(v * 10) / 10;
const mk = (x1, y1, x2, y2, kind = 'wall', open = false) => ({ id: uid() + uid().slice(0, 4), x1: r1(x1), y1: r1(y1), x2: r1(x2), y2: r1(y2), kind, ...(kind === 'door' ? { open } : {}) });
const edit = (add, remove = []) => { if (add.length || remove.length) store.act('editWalls', { add, remove }); view.dirty = true; };
export const editWall = (w, patch) => edit([{ ...w, ...patch }], [w.id]);
const list = () => Object.values(wallsOf(store.s));

export function hitWall(w, px = 9, only = null) {
  let best = null, bd = px / view.cam.z;
  for (const q of list()) { if (only && q.kind !== only) continue; const n = nearestOn(q, w); if (n.d < bd) { bd = n.d; best = q; } }
  return best;
}
/** The door whose round handle is under a point. */
export function hitDoor(w) {
  return list().find((q) => q.kind === 'door' && Math.hypot((q.x1 + q.x2) / 2 - w.x, (q.y1 + q.y2) / 2 - w.y) * view.cam.z < 12) || null;
}

/** Existing corners pull hardest, then grid lines, then the walls themselves. */
function snapTo(w, { onWall = false, skip = null } = {}) {
  const z = view.cam.z, g = store.s.map.grid;
  let best = null, bd = 11 / z;
  if (!onWall) for (const q of list()) {
    if (skip?.has(q.id)) continue;
    for (const [x, y] of [[q.x1, q.y1], [q.x2, q.y2]]) { const d = Math.hypot(x - w.x, y - w.y); if (d < bd) { bd = d; best = { x, y }; } }
  }
  if (best) return best;
  const grid = { x: g.originX + (Math.round(((w.x - g.originX) / g.cellW) * 2) / 2) * g.cellW, y: g.originY + (Math.round(((w.y - g.originY) / g.cellH) * 2) / 2) * g.cellH };
  bd = Math.max(11 / z, onWall ? cellSize(g) * 0.4 : 0);
  let on = null;
  for (const q of list()) { if (skip?.has(q.id)) continue; const n = nearestOn(q, snap && onWall ? grid : w); if (n.d < bd) { bd = n.d; on = n; } }
  if (onWall) return on || (snap ? grid : w);
  return snap ? grid : on || w;
}

const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) > cellSize(store.s.map.grid) * 0.1;
const roomWalls = (a, b) => (Math.abs(a.x - b.x) < 2 || Math.abs(a.y - b.y) < 2 ? [] : [mk(a.x, a.y, b.x, a.y), mk(b.x, a.y, b.x, b.y), mk(b.x, b.y, a.x, b.y), mk(a.x, b.y, a.x, a.y)]);
const draft = (walls, hide) => { wallView.draft = walls ? { walls, hide } : null; view.dirty = true; };

/** Put a door or window in: any wall along it is cut first. */
function addOpening(a, b, kind) {
  const d = mk(a.x, a.y, b.x, b.y, kind), c = cutFor(list(), d, cellSize(store.s.map.grid) * 0.3);
  edit([d, ...c.add.map((p) => mk(...p))], c.remove);
}

function down(w, e, sx, sy) {
  const base = { k: 'ext', sx, sy, cancel: () => draft(null) };
  switch (mode) {
    case 'wall': {
      const a = chain || snapTo(w);
      return { ...base, move: (p) => draft([mk(a.x, a.y, ...xy(snapTo(p)))]), up: (p, o) => {
        draft(null);
        const b = snapTo(p);
        if (far(a, b)) { edit([mk(a.x, a.y, b.x, b.y)]); chain = o.moved && !chain ? null : b; } else if (!o.moved) chain = chain ? null : a;
      } };
    }
    case 'room': {
      const a = snapTo(w);
      return { ...base, move: (p) => draft(roomWalls(a, snapTo(p))), up: (p) => { draft(null); edit(roomWalls(a, snapTo(p))); } };
    }
    case 'door': case 'window': {
      const a = snapTo(w, { onWall: true }), kind = mode;
      return { ...base, move: (p) => draft([mk(a.x, a.y, ...xy(snapTo(p, { onWall: true })), kind)]), up: (p) => { draft(null); const b = snapTo(p, { onWall: true }); if (far(a, b)) addOpening(a, b, kind); else toast(`Drag along the wall to size the ${kind}`); } };
    }
    case 'erase': {
      const rub = (p) => { const q = hitWall(p, 8); if (q) edit([], [q.id]); };
      rub(w); let was = w;
      return { ...base, move: (p) => { const n = Math.ceil((Math.hypot(p.x - was.x, p.y - was.y) * view.cam.z) / 6); for (let i = 1; i <= n; i++) rub({ x: was.x + ((p.x - was.x) * i) / n, y: was.y + ((p.y - was.y) * i) / n }); was = p; }, up: () => {} };
    }
    case 'edit': {
      const q = hitWall(w);
      view.local.selected = q ? { kind: 'wall', id: q.id } : null; view.dirty = true;
      if (!q) return null; // pan
      const z = view.cam.z, end = Math.hypot(q.x1 - w.x, q.y1 - w.y) * z < 11 ? 1 : Math.hypot(q.x2 - w.x, q.y2 - w.y) * z < 11 ? 2 : 0;
      const same = (x, y, X, Y) => Math.hypot(x - X, y - Y) < 0.6;
      const [cx, cy] = end === 2 ? [q.x2, q.y2] : [q.x1, q.y1];
      const group = end ? list().filter((t) => same(t.x1, t.y1, cx, cy) || same(t.x2, t.y2, cx, cy)) : [q], ids = new Set(group.map((t) => t.id));
      const at = (p) => {
        if (!end) return [{ ...q, x1: r1(q.x1 + p.x - w.x), y1: r1(q.y1 + p.y - w.y), x2: r1(q.x2 + p.x - w.x), y2: r1(q.y2 + p.y - w.y) }];
        const s = snapTo(p, { skip: ids });
        return group.map((t) => ({ ...t, ...(same(t.x1, t.y1, cx, cy) ? { x1: r1(s.x), y1: r1(s.y) } : { x2: r1(s.x), y2: r1(s.y) }) }));
      };
      return { ...base, move: (p, o) => o.moved && draft(at(p), ids), up: (p, o) => { draft(null); if (o.moved) edit(at(p), [...ids]); } };
    }
  }
}
const xy = (p) => [p.x, p.y];

function hover(w) {
  if (mode === 'wall' && chain) draft([mk(chain.x, chain.y, ...xy(snapTo(w)))]);
  const hot = mode === 'edit' || mode === 'erase' ? hitWall(w)?.id || null : null;
  if (hot !== wallView.hot) { wallView.hot = hot; view.dirty = true; }
}
function cancel() { const had = !!chain; chain = null; draft(null); return had; }

function menu(w, sx, sy) {
  if (cancel()) return;
  const q = hitWall(w);
  if (!q) return;
  closeMenus();
  const b = (label, fn, cls = '') => h('button', { class: `btn small ${cls}`, onclick: () => { fn(); closeMenus(); } }, label);
  placeMenu(h('div', { class: 'menu panel', onpointerdown: (e) => e.stopPropagation() },
    h('div', { class: 'seg' }, ['wall', 'door', 'window'].map((k) => h('button', { class: q.kind === k ? 'on' : '', onclick: () => { editWall(q, { kind: k, open: k === 'door' ? !!q.open : undefined }); closeMenus(); } }, k[0].toUpperCase() + k.slice(1)))),
    h('div', { class: 'm-actions' }, q.kind === 'door' && b(q.open ? 'Close door' : 'Open door', () => editWall(q, { open: !q.open })), b('Delete', () => edit([], [q.id]), 'danger'))), sx, sy);
}

export function initWalls() {
  Object.assign(tools.hooks, { wallDown: down, wallHover: hover, wallCancel: cancel, wallMenu: menu, wallDoor: hitDoor, wallToggle: (q) => editWall(q, { open: !q.open }) });
}
export function onWallTool(on) { wallView.tool = on; wallView.hot = null; cancel(); }

/** Contents of the bar above the toolbar while the Walls tool is active. */
export function wallsPop(redraw) {
  return [
    h('div', { class: 'seg' }, MODES.map(([k, label]) => h('button', { class: mode === k ? 'on' : '', onclick: () => { mode = k; cancel(); view.local.selected = null; view.dirty = true; redraw(); } }, label))),
    h('div', { class: 'pop-hint' }, MODES.find((m) => m[0] === mode)[2]),
    h('div', { class: 'row' },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: snap, onchange: (e) => { snap = e.target.checked; } }), 'Snap to grid'),
      h('button', { class: 'btn small', onclick: () => openFind() }, svg(UI.wand, 14), 'Find walls')),
  ];
}

/** "Walls and sight" on the Map tab. */
export function wallsSection(redraw, closeDrawer) {
  const st = store.s.settings, set = (patch) => { store.act('setSettings', { patch }); view.dirty = true; redraw(); };
  const n = list().length;
  return [
    h('div', { class: 'al-label' }, 'Walls and sight'),
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn', onclick: () => { closeDrawer(); setTool('walls'); } }, svg(UI.wall, 16), 'Edit walls'),
      h('button', { class: 'btn', onclick: () => { closeDrawer(); openFind(); } }, svg(UI.wand, 16), 'Find walls'),
      n > 0 && h('button', { class: 'btn danger', onclick: () => { edit([], list().map((w) => w.id)); redraw(); } }, 'Clear')),
    h('p', { class: 'hint' }, n ? `${n} walls and doors on this map.` : 'No walls on this map yet.'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.collide !== false, onchange: (e) => set({ collide: e.target.checked }) }), 'Walls stop players'),
    h('div', { class: 'dim' }, 'What players can\'t see is'),
    h('div', { class: 'seg' }, [['off', 'Shown'], ['dim', 'Dimmed'], ['dark', 'Black']].map(([k, label]) => h('button', { class: (st.vision || 'off') === k ? 'on' : '', onclick: () => set({ vision: k }) }, label))),
    h('p', { class: 'hint' }, 'Dimmed and Black also hide enemies and other units that are out of sight.'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!st.shareVision, onchange: (e) => set({ shareVision: e.target.checked }) }), 'Players share what they see'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: wallView.asToken, onchange: (e) => { wallView.asToken = e.target.checked; view.dirty = true; } }), 'Show me what the selected unit sees'),
  ];
}

// ---------------- Find walls ----------------
const SIDE = 1400;
let worker = null, job = 0, panel = null;

function pixels(img) { // analysis copy, always in the map's proportions so a mask lines up
  const m = store.s.map, k = Math.min(1, SIDE / Math.max(m.imgW, m.imgH));
  const c = document.createElement('canvas');
  c.width = Math.round(m.imgW * k); c.height = Math.round(m.imgH * k);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, c.width, c.height);
  return { data: x.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, k };
}
function runDetect(msg) {
  const id = ++job;
  return new Promise((res, rej) => {
    worker ||= new Worker(new URL('./detect.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { if (e.data.id === id) e.data.ok ? res(e.data.result) : rej(new Error(e.data.error)); };
    worker.onerror = (e) => { worker = null; rej(e); };
    worker.postMessage({ ...msg, id });
  }).catch((e) => { console.warn('Wall worker unavailable, detecting inline:', e); return detectWalls(msg); });
}

export function closeFind() {
  job++;
  if (panel) view.insetRight = 0;
  panel?.remove(); panel = null;
  worker?.terminate(); worker = null;
  tools.hooks.pick = null; wallView.preview = null; view.cv.style.cursor = 'default'; view.dirty = true;
}

/** Look for walls in the map picture and show them for the GM to check before adding. */
export async function openFind() {
  closeFind();
  const map = store.s.map;
  let src = pixels(view.mapImg || await loadImage(map.image)), masked = false, colors = null, tol = 0, strict = 1.5, res = null, picking = false;
  const el = {};
  const cell = () => Math.max(8, cellSize(map.grid) * src.k);
  const mine = () => panel === el.panel;
  const setPick = (on) => { picking = on; tools.hooks.pick = on ? pick : null; view.cv.style.cursor = on ? 'crosshair' : 'default'; el.pick.classList.toggle('on', on); };

  async function run() {
    el.status.textContent = 'Looking for walls…'; el.add.disabled = true;
    const r = await runDetect({ data: src.data, w: src.w, h: src.h, cell: cell(), colors, tol, strict: masked ? Math.min(strict, 0.5) : strict, minLen: Math.max(1, strict) });
    if (!mine()) return;
    res = r;
    if (r.options.length) el.opts = r.options;
    if (!tol && r.tol) el.tol.value = r.tol;
    wallView.preview = r.segs.map((s) => s.map((v) => v / src.k)); view.dirty = true;
    const good = r.clear >= CLEAR;
    el.status.replaceChildren(r.segs.length ? h('div', { class: 'al-method' }, `Found ${r.segs.length} pieces of wall`) : h('div', { class: 'al-method' }, 'No walls found'),
      r.segs.length ? h('span', { class: `chip ${good ? 'ok' : 'warn'}` }, good ? 'Looks clear' : 'Rough: check and correct') : null);
    el.add.disabled = !r.segs.length;
    drawColors(r.color);
  }
  function drawColors(cur) {
    const same = (a, b) => a && b && a.every((v, i) => Math.abs(v - b[i]) < 2);
    const shown = colors && !(el.opts || []).some((o) => same(o.color, colors[0])) ? colors.map((c) => ({ color: c, mine: true })) : [];
    el.colors.replaceChildren(...[...shown, ...(el.opts || [])].map((o) => h('button', { class: `sw ${same(o.color, cur) || o.mine ? 'on' : ''}`, title: 'Use this color as the wall color', style: { background: `rgb(${o.color.map(Math.round).join()})` }, onclick: () => { colors = [o.color]; tol = 0; run(); } })));
  }
  function pick(w) {
    const x = Math.round(w.x * src.k), y = Math.round(w.y * src.k), px = [[], [], []];
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (x + i >= 0 && y + j >= 0 && x + i < src.w && y + j < src.h) for (let q = 0; q < 3; q++) px[q].push(src.data[((y + j) * src.w + x + i) * 4 + q]);
    if (!px[0].length) return;
    const c = px.map((a) => a.sort((p, q) => p - q)[a.length >> 1]);
    colors = el.picked ? [...colors, c].slice(-6) : [c]; el.picked = true; tol = 0;
    run();
  }
  const slow = (fn) => { let t; return (e) => { clearTimeout(t); t = setTimeout(() => fn(e), 250); }; };
  el.status = h('div', { class: 'al-status' });
  el.colors = h('div', { class: 'swatches' });
  el.pick = h('button', { class: 'btn small toggle', onclick: () => { el.picked = false; setPick(!picking); } }, 'Pick from map');
  el.tol = h('input', { type: 'range', class: 'grow', min: '4', max: '30', step: '1', value: 11, oninput: slow((e) => { tol = +e.target.value; if (!colors && res?.color) colors = [res.color]; run(); }) });
  el.strict = h('input', { type: 'range', class: 'grow', min: '0', max: '4', step: '0.25', value: strict, oninput: slow((e) => { strict = +e.target.value; if (!colors && res?.color) colors = [res.color]; run(); }) });
  el.add = h('button', { class: 'btn primary', onclick: () => {
    const add = wallView.preview.map((s) => mk(...s));
    closeFind(); edit(add); mode = 'erase'; setTool('walls');
    toast('Walls added. Erase the wrong ones, then draw what is missing.', 5000);
  } }, 'Add these walls');
  el.panel = h('div', { class: 'align-panel panel walls-panel' },
    h('div', { class: 'al-head' }, h('h2', {}, 'Find walls'), h('button', { class: 'icon-btn', title: 'Close', onclick: closeFind }, svg(UI.x, 18))),
    el.status,
    h('div', { class: 'al-sec' }, h('div', { class: 'al-label' }, 'Wall color'), el.colors,
      h('div', { class: 'row' }, el.pick, h('span', { class: 'al-hint' }, 'Click the walls on the map, a few spots if they vary.'))),
    h('div', { class: 'al-sec' },
      h('div', { class: 'row' }, h('span', { class: 'dim' }, 'Color range'), el.tol),
      h('div', { class: 'row' }, h('span', { class: 'dim' }, 'Skip short bits'), el.strict)),
    h('div', { class: 'al-sec' }, h('button', { class: 'btn small', onclick: () => pickFile('image/*', async (f) => {
      try { src = pixels(await loadImage(await fileToDataURL(f))); masked = true; colors = null; tol = 0; el.opts = null; run(); } catch { toast('Could not read that image'); }
    }) }, svg(UI.upload, 14), 'Use a wall picture'),
    h('div', { class: 'al-hint' }, 'For busy maps: a copy of this map with only the walls, white on black, same size and framing. Image tools like ChatGPT may be able to make one.')),
    h('div', { class: 'al-foot' }, h('button', { class: 'btn ghost', onclick: closeFind }, 'Skip'), el.add));
  panel = el.panel;
  document.getElementById('hud').append(panel);
  if (innerWidth > 760) { view.insetRight = 360; view.fit(); } // keep the whole map beside the panel
  run();
}
const CLEAR = 0.85; // clean test plans score 0.9 and up, painted maps about 0.7

/** Walls that came with a Universal VTT map, in squares → map pixels. */
export const wallsFromVtt = (segs, kx, ky) => Object.fromEntries(segs.map(([a, b, c, d, kind, open]) => { const w = mk(a * kx, b * ky, c * kx, d * ky, kind, open); return [w.id, w]; }));
