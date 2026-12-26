// Scenes: several maps in one game. The GM prepares them out of sight and moves the players from one to the next.
//
// Each scene is a full state object (see state.js). `store.s` is the one on the GM's screen, `store.live` the one the
// players are in. A scene also has, for the GM only:
//   start  { x, y } where players arrive, in map pixels
//   party  { tokenId: { x, y } } where the units that left with the players were standing, for when they come back
import { h, uid, toast, loadImage, pickFile } from './util.js';
import { UI, svg } from './icons.js';
import { store, newState, unpack, applyOp, tokenCenter, sceneName } from './state.js';
import { view } from './view.js';
import { tools } from './tools.js';
import { net } from './net.js';
import { dropZone, closeDrawer } from './ui.js';
import { route } from './walls/geom.js';
import { VTT_ACCEPT } from './walls/uvtt.js';

// ---------------- moving the party ----------------
/** Does this unit go along when the players change scene? Player units always do, allies that a player controls unless told not to. */
export const follows = (t) => !!t.owner || (t.follow ?? (t.kind === 'pc' || (t.kind === 'ally' && (t.controllers || []).length > 0)));

/** The free squares nearest to a spot for a unit of this size, on the map and on the same side of the walls. */
function openCell(s, p, size) {
  const { grid: g, imgW, imgH } = s.map;
  const at = { col: Math.round((p.x - g.originX) / g.cellW - size / 2), row: Math.round((p.y - g.originY) / g.cellH - size / 2), size };
  const taken = new Set();
  for (const t of Object.values(s.tokens)) for (let i = 0; i < t.size; i++) for (let j = 0; j < t.size; j++) taken.add(`${t.col + i},${t.row + j}`);
  const fits = (col, row) => {
    const c = tokenCenter(g, { col, row, size });
    if (c.x < 0 || c.y < 0 || c.x > imgW || c.y > imgH) return false;
    for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) if (taken.has(`${col + i},${row + j}`)) return false;
    return true;
  };
  let best = null, near = null; // by walking distance, and as the crow flies in case the spot is walled in
  for (let r = 0; r < 40 && !(best && best.dist <= r); r++) {
    for (let dc = -r; dc <= r; dc++) for (let dr = -r; dr <= r; dr++) {
      if (Math.max(Math.abs(dc), Math.abs(dr)) !== r || !fits(at.col + dc, at.row + dr)) continue;
      const cell = { col: at.col + dc, row: at.row + dr }, way = route(s, at, cell.col, cell.row);
      near ||= cell;
      if (way && (!best || way.dist < best.dist)) best = { cell, dist: way.dist };
    }
  }
  return best?.cell || near || { col: at.col, row: at.row };
}

/** Where a unit arrives in a scene: the arrival spot, or the middle of the map. */
export const arrival = (s, size = 1) => openCell(s, s.start || { x: s.map.imgW / 2, y: s.map.imgH / 2 }, size);

/** Move the players, their units and everyone's screen to a scene. */
export function bringPlayers(to) {
  const from = store.live;
  if (to === from || !to.map) return;
  const party = Object.values(from.tokens).filter(follows), back = to.party || {};
  from.party = {};
  for (const t of party) { from.party[t.id] = tokenCenter(from.map.grid, t); applyOp(from, 'removeToken', { id: t.id }); }
  for (const t of party.sort((a, b) => !!back[b.id] - !!back[a.id])) { // those who were here before get their places first
    delete to.tokens[t.id];
    to.tokens[t.id] = { ...t, ...(back[t.id] ? openCell(to, back[t.id], t.size) : arrival(to, t.size)) };
  }
  delete to.party;
  store.undos.delete(from.sceneId); store.undos.delete(to.sceneId); // steps from before the move no longer fit
  store.live = to;
  store.unsaved.add(from);
  net.syncAll();
  store.look(to);
  toast(`Players are now in "${sceneName(to)}"`);
}

// ---------------- the list ----------------
const blank = () => ({ ...newState(store.s.roomId), players: store.s.players, settings: store.s.settings });

/** Add a map as a new scene and show it to the GM. `d` is the same as for the setMap op. */
export function addScene(d) {
  const s = blank();
  applyOp(s, 'setMap', d);
  store.scenes.push(s);
  store.look(s);
}

/** Add the scenes of a save file. Player units stay out, because the players bring their own. Returns how many were added. */
export function addSaved(state) {
  state.sceneId ||= uid();
  const added = unpack(state).all.filter((s) => s.map);
  for (const s of added) {
    const b = blank();
    Object.assign(s, { roomId: b.roomId, players: b.players, settings: b.settings });
    if (store.scenes.some((x) => x.sceneId === s.sceneId)) s.sceneId = uid();
    delete s.party;
    for (const t of Object.values(s.tokens).filter((x) => x.owner)) {
      s.start ||= tokenCenter(s.map.grid, t); // the party arrives where it was
      applyOp(s, 'removeToken', { id: t.id });
    }
    store.scenes.push(s);
    store.unsaved.add(s);
  }
  if (added.length) store.look(added[0]);
  return added.length;
}

function removeScene(s) {
  if (s === store.live || !confirm(`Delete the scene "${sceneName(s)}" with everything on it? This can't be undone.`)) return;
  store.scenes = store.scenes.filter((x) => x !== s);
  store.undos.delete(s.sceneId);
  store.look(store.s === s ? store.live : store.s);
  store.unsaved.delete(s);
}

/** The next click on the map says where players arrive. */
function pickStart() {
  const s = store.s;
  const stop = () => { if (tools.hooks.pick === pick) { tools.hooks.pick = null; view.cv.style.cursor = 'default'; } removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') stop(); };
  const pick = (w) => {
    stop();
    if (store.s !== s) return;
    s.start = { x: Math.round(w.x), y: Math.round(w.y) };
    delete s.party; // from now on this spot counts, not where they stood last time
    store.emit('scene', null, s);
  };
  tools.hooks.pick = pick;
  view.cv.style.cursor = 'crosshair';
  addEventListener('keydown', esc);
  closeDrawer();
  toast('Click the map where the players should arrive', 4000);
}

// ---------------- GM screen ----------------
/** The strip of map tabs at the top. The one the players are in is green and says so, whichever one is open. */
export function sceneTabs(hooks) {
  return [
    ...store.scenes.filter((s) => s.map).map((s) => {
      const live = s === store.live, here = s === store.s, name = sceneName(s);
      return h('button', { class: `map-tab ${here ? 'on' : ''} ${live ? 'live' : ''}`, role: 'tab', 'aria-selected': String(here), title: `${name}${live ? ': your players are on this map' : ': only you can see this map'}`, onclick: () => { if (!here) store.look(s); } },
        live && h('span', { class: 'mt-live' }, svg(UI.users, 13), 'Players'), h('span', { class: 'mt-name' }, name));
    }),
    h('button', { class: 'map-tab mt-add', title: 'Add a map. Only you see it until you bring players there.', 'aria-label': 'Add a map', onclick: () => pickFile(`image/*,.json,${VTT_ACCEPT}`, hooks.addScene) }, svg(UI.plus, 16)),
  ];
}

/** Shown under the tabs while the GM looks at a scene the players are not in. */
export function sceneBar() {
  const s = store.s;
  return [
    h('span', { class: 'sb-text' }, 'Only you see this map'),
    h('button', { class: 'btn small', title: 'Choose where players arrive in this scene', onclick: pickStart }, svg(UI.flag, 14), s.start ? 'Move arrival spot' : 'Set arrival spot'),
    h('button', { class: 'btn small primary', onclick: () => bringPlayers(s) }, svg(UI.users, 14), 'Bring players here'),
  ];
}

const thumbs = new WeakMap(); // map -> promise of a small picture
function thumb(map) {
  if (!thumbs.has(map)) {
    thumbs.set(map, loadImage(map.image).then((im) => {
      const c = document.createElement('canvas'), k = Math.max(160 / im.naturalWidth, 120 / im.naturalHeight);
      c.width = 160; c.height = 120;
      const x = c.getContext('2d'), w = im.naturalWidth * k, hgt = im.naturalHeight * k;
      x.imageSmoothingQuality = 'high';
      x.drawImage(im, (160 - w) / 2, (120 - hgt) / 2, w, hgt);
      return c.toDataURL('image/jpeg', 0.8);
    }));
  }
  return thumbs.get(map);
}

export function scenesTab(refresh, hooks) {
  const cards = store.scenes.filter((s) => s.map).map((s) => {
    const live = s === store.live, here = s === store.s, n = Object.keys(s.tokens).length;
    const pic = h('img', { alt: '' });
    thumb(s.map).then((src) => { pic.src = src; }, () => {});
    return h('div', { class: `scene ${here ? 'on' : ''}` },
      h('button', { class: 'scene-pic', title: here ? 'You are looking at this scene' : 'Open: only you will see it', onclick: () => { if (!here) store.look(s); } }, pic),
      h('div', { class: 'scene-info' },
        h('input', { value: sceneName(s), maxlength: 60, title: 'Rename. Players don\'t see this name.', 'aria-label': 'Scene name', onchange: (e) => { s.sceneName = e.target.value.trim(); e.target.value = sceneName(s); store.emit('scene', null, s); } }),
        h('div', { class: 'row wrap' }, live && h('span', { class: 'chip ok' }, 'Players are here'), h('span', { class: 'dim small' }, `${n} unit${n === 1 ? '' : 's'}`)),
        h('div', { class: 'row' },
          !here && h('button', { class: 'btn small', onclick: () => store.look(s) }, 'Open'),
          !live && h('button', { class: 'btn small primary', onclick: () => bringPlayers(s) }, 'Bring players'),
          !live && h('button', { class: 'icon-btn scene-del', title: 'Delete scene', 'aria-label': `Delete ${sceneName(s)}`, onclick: () => removeScene(s) }, svg(UI.x, 14)))));
  });
  return [
    h('div', { class: 'scene-list' }, cards),
    dropZone({ title: 'Add a scene', sub: 'Drop a map or a save file, or click to choose one. Players don\'t see it until you bring them.', accept: `image/*,.json,${VTT_ACCEPT}`, onFiles: (files) => { if (files.length > 1) toast('One map at a time: using the first'); hooks.addScene(files[0]); } }),
    h('p', { class: 'hint' }, 'Open a scene to set it up while your players stay where they are. "Bring players" moves everyone there with their units. Enemies, props, walls and drawings stay in their own scene.'),
    h('p', { class: 'hint' }, 'If they come back later, they stand where they left off. Other units can go along too: tick it in their right-click menu.'),
  ];
}
