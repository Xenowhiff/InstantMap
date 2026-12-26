// Boot: decide GM vs player, wire modules together.
import { store, newState } from './state.js';
import { view } from './view.js';
import { initInput, onEph, setTool } from './tools.js';
import { net, hostGame, joinGame } from './net.js';
import * as ui from './ui.js';
import { openAlign } from './grid/alignUI.js';
import { detectGrid } from './grid/run.js';
import { openFind, wallsFromVtt } from './walls/ui.js';
import { isVtt, readVtt, VTT_ACCEPT } from './walls/uvtt.js';
import { prepareImage, toast, uid, lsGet, lsSet, lsDel, pickFile, timeAgo, h } from './util.js';
import { idbGet, saveFile, readSaveFile, startAutosave, isSaveFile } from './persist.js';
import { updateApp, refreshPage, justUpdated } from './update.js';

const params = new URLSearchParams(location.search);
const room = new URLSearchParams(location.hash.slice(1)).get('r');

function boot() {
  if (params.has('selftest')) {
    if (params.get('selftest') === 'walls') { import('./walls/selftest.js').then((m) => m.run(+params.get('n') || 12)); return; }
    import('./selftest.js').then((m) => m.run(+params.get('n') || 60, +params.get('g') || 20));
    return;
  }
  view.init(document.getElementById('board'));
  initInput(view.cv);
  net.onEph = onEph;
  net.onStatus = (st) => ui.setStatus(st);
  store.on((kind, d) => {
    view.dirty = true;
    if ((kind === 'reset' || kind === 'setMap') && view.mode === 'game') view.setMap(store.s?.map?.image || null, true);
    ui.onStateChange(kind, d);
  });
  if (typeof Peer === 'undefined') {
    ui.showMessage('Could not load the networking library', 'Check your internet connection and reload the page.');
  } else if (room && room.toLowerCase() !== lsGet(HOST_ROOM)) startPlayer(room.toLowerCase());
  else startGM();
}

// ================= GM =================
const randomRoom = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
let hosting = false;

/** This host's permanent room id, so their invite link never changes. Created once per browser. */
const HOST_ROOM = 'im:host-room';
function hostRoom(fallback) {
  let id = lsGet(HOST_ROOM);
  if (!id) lsSet(HOST_ROOM, id = fallback || randomRoom());
  return id;
}

const gmHooks = {
  importMap: () => pickFile(`image/*,${VTT_ACCEPT}`, (f) => importMap(f)),
  importFile: importMap,
  realign,
  save: () => saveFile(store.s, view.snapshot()),
  load: () => pickFile('.png,.json,image/png,application/json', loadSave),
  loadFile: loadSave,
  update: async () => {
    ui.busy('Updating…');
    try { const msg = await updateApp(); if (msg) { ui.busy(null); toast(msg); } }
    catch (e) { ui.busy(null); console.error(e); toast(`Could not update: ${e.message}`, 6000); }
  },
};

async function startGM() {
  store.isGM = true; store.me = 'gm';
  if (room) history.replaceState(null, '', location.pathname + location.search); // opened their own invite link
  const saved = await idbGet('autosave');
  store.set(newState(hostRoom(saved?.state?.roomId))); // first run after 0.1: keep the room players already know
  showStart(saved);
}

function showStart(saved) {
  const resume = (updated) => { for (const p of Object.values(saved.state.players)) p.online = false; saved.state.roomId = store.s.roomId; store.set(saved.state); enterGame(updated); };
  if (justUpdated() && saved?.state?.map) { resume(true); toast('InstantMap is up to date'); return; }
  ui.showStart({
    onFile: (f) => importMap(f),
    onLoadSave: loadSave,
    resume: saved?.state?.map ? { when: timeAgo(saved.at), go: () => resume() } : null,
  });
}

function enterGame(updated) {
  view.mode = 'game';
  view.setMap(store.s.map.image, true);
  ui.showGame(gmHooks);
  setTool('move');
  if (!hosting) {
    hosting = true;
    hostGame(store.s.roomId);
    startAutosave();
    if (!updated) ui.copyInvite(true); // players already have the link
  }
}

async function importMap(file) {
  if (await isSaveFile(file)) return loadSave(file);
  ui.busy('Loading map…');
  try {
    const vtt = isVtt(file) ? await readVtt(file) : null; // brings its own grid and walls
    const im = await prepareImage(vtt ? vtt.file : file);
    ui.busy('Finding the grid…');
    const name = file.name.replace(/\.[^.]+$/, '');
    const detect = async () => (vtt ? vttGrid(vtt, im) : detectGrid(im.img, file.name));
    const result = await detect();
    console.info('[grid]', result);
    ui.busy(null);
    const inGame = !!store.s.map;
    openAlign({
      url: im.url, name, imgW: im.w, imgH: im.h, result,
      scale0: store.s.map?.scale,
      detect,
      onDone: (grid, scale) => {
        store.act('setMap', { map: { image: im.url, name, imgW: im.w, imgH: im.h, grid, scale }, walls: vtt ? wallsFromVtt(vtt.segs, im.w / vtt.across, im.h / vtt.down) : {} });
        enterGame();
        if (vtt) toast(`${vtt.segs.length} walls and doors came with this map`, 4500); else openFind();
      },
      onCancel: () => { if (inGame) { view.setMap(store.s.map.image, true); } },
    });
  } catch (e) {
    ui.busy(null);
    console.error(e);
    toast('Could not read that image');
  }
}

function vttGrid(v, im) {
  const best = { originX: 0, originY: 0, cellW: im.w / v.across, cellH: im.h / v.down, method: 'file', confidence: 1, label: 'From the map file' };
  return { best, options: [best] };
}

function realign() {
  const m = store.s.map;
  let img = null;
  openAlign({
    url: m.image, name: m.name, imgW: m.imgW, imgH: m.imgH, grid0: m.grid, scale0: m.scale,
    detect: async () => { img ||= await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = m.image; }); return detectGrid(img, m.name); },
    onDone: (grid, scale) => { store.act('setGrid', { grid, scale }); view.fit(); },
    onCancel: () => view.fit(),
  });
}

async function loadSave(file) {
  try {
    const s = await readSaveFile(file);
    s.roomId = store.s.roomId; // the link belongs to this host, not to the save file
    if (hosting) {
      for (const [id, p] of Object.entries(store.s.players)) if (p.online && s.players[id]) s.players[id].online = true;
      store.set(s);
      net.syncAll();
      view.setMap(s.map?.image, true);
      toast('Encounter loaded');
    } else {
      store.set(s);
      if (s.map) enterGame(); else toast('That save has no map');
    }
  } catch (e) {
    console.error(e);
    toast('That file is not an InstantMap save');
  }
}

// ================= Player =================
function startPlayer(roomId) {
  store.isGM = false;
  const key = `im:p:${roomId}`;
  const saveIdentity = (patch) => { const cur = lsGet(key); if (cur) lsSet(key, { ...cur, ...patch }); lsSet('im:me', { ...(lsGet('im:me') || {}), ...patch, playerId: undefined }); };
  const playerHooks = {
    saveIdentity,
    leave: () => { lsDel(key); net.peer?.destroy(); ui.showMessage('You left the game', 'Open the invite link again to rejoin.'); },
  };
  let inGame = false;
  net.onWelcome = () => {
    if (!inGame) { inGame = true; ui.showGame(playerHooks); setTool('move'); }
    view.setMap(store.s.map?.image || null, true);
    ui.setStatus(net.status);
  };
  net.onUpdate = refreshPage;
  net.onKicked = () => { lsDel(key); net.peer?.destroy(); ui.showMessage('The GM removed you from the game', null); };

  const go = (ident) => {
    lsSet(key, ident);
    lsSet('im:me', { name: ident.name, color: ident.color, image: ident.image });
    store.me = ident.playerId;
    ui.showMessage('Connecting to the game…', 'Waiting for the GM. Their browser tab needs to be open.', h('div', { class: 'spinner' }));
    joinGame(roomId, () => ({ ...(lsGet(key) || ident) }));
  };
  const me = lsGet(key);
  if (me?.playerId) go(me);
  else ui.showJoin({ defaults: lsGet('im:me') || {}, onJoin: ({ name, color, image }) => go({ playerId: uid() + uid(), name, color, image }) });
}

boot();
