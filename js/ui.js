// DOM UI: start/join screens, toolbar, GM drawer, token & shape menus, status pill.
import { h, $, uid, toast, tokenImage, pickFile, clamp } from './util.js';
import { UI, TOKEN_ICONS, STATUSES, svg } from './icons.js';
import { store, cellAt, freeCellNear, sceneName } from './state.js';
import { view } from './view.js';
import { tools, setTool, nextName, duplicateToken, myColor } from './tools.js';
import { net } from './net.js';
import { isSaveFile } from './persist.js';
import { initWalls, onWallTool, wallsPop, wallsSection, closeFind } from './walls/ui.js';
import { VERSION } from './version.js';
import { isVtt, VTT_ACCEPT } from './walls/uvtt.js';
import { scenesTab, sceneBar, sceneTabs, follows } from './scenes.js';
import { propsTab, propMenu, placePropId, dropProps, droppedFiles } from './props.js';

export const KINDS = { enemy: ['Enemy', '#ff3b5c'], npc: ['NPC', '#ffc233'], ally: ['Ally', '#3ddc84'], neutral: ['Neutral', '#9aa3b5'] };
export const PLAYER_COLORS = ['#00e5ff', '#ff2bd6', '#ffd400', '#3ddc84', '#ff7a1a', '#a66bff', '#ff3b5c', '#f2f4f8'];
const DRAW_COLORS = [null, '#ff2bd6', '#00e5ff', '#ffd400', '#3ddc84', '#ff3b5c', '#ffffff', '#111111'];

const ui = () => $('#ui');
let hooks = {};
let hud = null; // live references while in game

const SITE = 'https://xenowhiff.github.io/InstantMap/'; // where players join when the GM runs a local copy
export function inviteLink() {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  return `${local ? SITE : location.origin + location.pathname}#r=${store.s.roomId}`;
}
export async function copyInvite(quiet) {
  const link = inviteLink();
  try { await navigator.clipboard.writeText(link); toast(quiet ? 'Invite link copied. Send it to your players.' : 'Invite link copied'); }
  catch { showLinkDialog(link); }
}
function showLinkDialog(link) {
  const input = h('input', { value: link, readonly: true, class: 'grow mono', onfocus: (e) => e.target.select() });
  const close = () => wrap.remove();
  const wrap = h('div', { id: 'busy', onclick: (e) => e.target === wrap && close() },
    h('div', { class: 'panel card' },
      h('h3', { style: { margin: 0 } }, 'Invite your players'),
      h('p', { class: 'hint' }, 'Send them this link. They join in their browser.'),
      h('div', { class: 'row' }, input,
        h('button', { class: 'btn primary', onclick: async () => { input.select(); try { await navigator.clipboard.writeText(link); } catch { document.execCommand?.('copy'); } toast('Invite link copied'); close(); } }, 'Copy')),
      h('button', { class: 'btn ghost', onclick: close }, 'Close')));
  document.body.append(wrap);
  input.focus();
}

/** Ask a question with buttons: [[value, label, class]]. Resolves to the value, or null when closed. */
export function choose(title, text, options) {
  return new Promise((res) => {
    const done = (v) => { wrap.remove(); removeEventListener('keydown', esc); res(v); };
    const esc = (e) => { if (e.key === 'Escape') done(null); };
    const wrap = h('div', { class: 'ask', onclick: (e) => e.target === wrap && done(null) },
      h('div', { class: 'panel card' },
        h('h3', { style: { margin: 0 } }, title), h('p', { class: 'hint' }, text),
        options.map(([v, label, cls = 'primary']) => h('button', { class: `btn ${cls}`, onclick: () => done(v) }, label)),
        h('button', { class: 'btn ghost', onclick: () => done(null) }, 'Cancel')));
    addEventListener('keydown', esc);
    document.body.append(wrap);
    wrap.querySelector('button').focus();
  });
}

// ---------------- busy overlay ----------------
export function busy(msg) {
  let el = $('#busy');
  if (!msg) { el?.remove(); return; }
  if (!el) { el = h('div', { id: 'busy' }, h('div', { class: 'spinner' }), h('div', { class: 'busy-msg' })); document.body.append(el); }
  el.querySelector('.busy-msg').textContent = msg;
}

// ---------------- screens ----------------
export function dropZone({ title, sub, accept, onFiles, big, multiple, readDrop }) {
  const input = h('input', { type: 'file', accept, multiple, hidden: true, onchange: (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) onFiles(files); } });
  const dz = h('div', { class: `dropzone ${big ? 'big' : ''}`, tabindex: 0, onclick: () => input.click(), onkeydown: (e) => e.key === 'Enter' && input.click() },
    svg(UI.upload, big ? 40 : 22), h('div', { class: 'dz-title' }, title), sub && h('div', { class: 'dz-sub' }, sub), input);
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', async (e) => {
    e.preventDefault(); dz.classList.remove('over');
    const files = readDrop ? await readDrop(e.dataTransfer) : [...e.dataTransfer.files];
    if (files.length) onFiles(files);
  });
  return dz;
}

export function showStart({ onFile, onLoadSave, resume }) {
  hud = null;
  const route = async (files) => {
    const f = files[0];
    if (await isSaveFile(f)) onLoadSave(f);
    else if (isVtt(f) || f.type.startsWith('image/') || /\.(png|jpe?g|webp|avif|gif|bmp)$/i.test(f.name)) onFile(f);
    else toast('That file is not an image or an InstantMap save');
  };
  ui().replaceChildren(h('div', { class: 'screen start' },
    h('div', { class: 'brand' }, h('span', { class: 'logo' }, '◢◤'), 'InstantMap'),
    h('p', { class: 'tag' }, 'Drop a battle map. Share a link. Play.'),
    dropZone({ big: true, title: 'Drop a battle map here', sub: 'or click to choose an image (PNG, JPG, WebP). The grid lines up automatically.', accept: `image/*,.json,${VTT_ACCEPT}`, onFiles: route }),
    h('div', { class: 'start-links' },
      resume && h('button', { class: 'btn primary', onclick: resume.go }, svg(UI.undo, 18), 'Resume last encounter', h('span', { class: 'dim' }, ` · ${resume.when}`)),
      h('button', { class: 'btn ghost', onclick: () => pickFile('.png,.json,image/png,application/json', onLoadSave) }, svg(UI.folder, 18), 'Load save file'))));
}

export function showJoin({ defaults, onJoin }) {
  let color = defaults.color || PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)], image = defaults.image || null;
  const name = h('input', { class: 'big-input', placeholder: 'Your character name', value: defaults.name || '', maxlength: 40, autofocus: true });
  const go = () => { const n = name.value.trim(); if (!n) { name.focus(); return; } onJoin({ name: n, color, image }); };
  name.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  const sw = h('div', { class: 'swatches' });
  const drawSw = () => sw.replaceChildren(...PLAYER_COLORS.map((c) => h('button', { class: `sw ${c === color ? 'on' : ''}`, style: { background: c }, title: c, onclick: () => { color = c; drawSw(); } })));
  drawSw();
  const prev = h('div', { class: 'tok-prev' });
  const drawPrev = () => prev.replaceChildren(image ? h('img', { src: image }) : h('span', {}, 'No image'));
  drawPrev();
  ui().replaceChildren(h('div', { class: 'screen join' },
    h('div', { class: 'brand' }, h('span', { class: 'logo' }, '◢◤'), 'InstantMap'),
    h('p', { class: 'tag' }, "You've been invited to a game."),
    h('div', { class: 'panel card' },
      h('label', { class: 'al-label' }, 'Name'), name,
      h('label', { class: 'al-label' }, 'Color'), sw,
      h('label', { class: 'al-label' }, 'Token image (optional)'),
      h('div', { class: 'row' }, prev, dropZone({ title: 'Drop or choose an image', accept: 'image/*', onFiles: async (f) => { image = await tokenImage(f[0]); drawPrev(); } })),
      h('button', { class: 'btn primary wide', onclick: go }, 'Join game'))));
  name.focus();
}

export function showMessage(title, sub, action) {
  hud = null;
  ui().replaceChildren(h('div', { class: 'screen start' },
    h('div', { class: 'brand' }, h('span', { class: 'logo' }, '◢◤'), 'InstantMap'),
    h('h2', {}, title), sub && h('p', { class: 'tag' }, sub), action));
}

// ---------------- game HUD ----------------
export function showGame(h_) {
  hooks = h_;
  tools.hooks.tokenMenu = tokenMenu;
  tools.hooks.shapeMenu = shapeMenu;
  tools.hooks.propMenu = (p, sx, sy) => { propMenu(p, sx, sy); openMenuFor = p.id; };
  tools.hooks.closeMenus = closeMenus;
  tools.hooks.onTool = onTool;
  tools.hooks.onDrop = onDrop;
  if (store.isGM) initWalls();

  const status = h('div', { class: 'status panel' }, h('span', { class: 'dot' }), h('span', { class: 'st-text' }), h('span', { class: 'st-map dim' }));
  const toolbar = buildToolbar();
  const menuBtn = h('button', { class: 'icon-btn panel corner', title: store.isGM ? 'GM tools' : 'Menu', onclick: () => toggleDrawer() }, svg(UI.menu, 22));
  const drawer = h('div', { class: 'drawer panel' });
  const pop = h('div', { class: 'pop panel hidden' }), bar = h('div', { class: 'scene-bar panel hidden' }), maps = store.isGM && h('div', { class: 'map-tabs panel', role: 'tablist', 'aria-label': 'Maps' });
  ui().replaceChildren(h('div', { id: 'hud' }, h('div', { class: 'topbar' }, status, maps), menuBtn, bar, toolbar, pop, drawer));
  hud = { status, toolbar, drawer, pop, bar, maps, tab: store.isGM ? 'tokens' : 'me' };
  onTool(tools.tool);
  setStatus(net.status);
  drawBar();
}

/** GM: a tab for every map, and what can be done with the one on screen while the players are in another. */
function drawBar() {
  if (hud.maps) {
    const at = hud.maps.scrollLeft;
    hud.maps.replaceChildren(...sceneTabs(hooks));
    hud.maps.scrollLeft = at;
    hud.maps.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  const parts = store.isGM && store.s !== store.live ? sceneBar() : null;
  hud.bar.classList.toggle('hidden', !parts);
  hud.bar.replaceChildren(...(parts || []));
}

function buildToolbar() {
  const b = (id, icon, title) => h('button', { class: 'tool', 'data-tool': id, title, onclick: () => (tools.tool === id && ['draw', 'aoe', 'walls'].includes(id) ? togglePop(id) : setTool(id)) }, svg(icon, 22));
  return h('div', { class: 'toolbar panel' },
    b('move', UI.move, 'Move tokens / pan the map'),
    b('draw', UI.draw, 'Draw'),
    b('aoe', UI.aoe, 'Area of effect'),
    b('target', UI.aim, 'Target: drag from one unit to another to show the distance'),
    b('ping', UI.ping, 'Ping (click) or laser pointer (hold and drag)'),
    b('erase', UI.erase, 'Erase drawings, areas and target lines'),
    store.isGM && b('walls', UI.wall, 'Walls, doors and windows'),
    h('span', { class: 'sep' }),
    h('button', { class: 'tool', title: 'Undo (Ctrl+Z)', onclick: () => { store.undoLast(); view.dirty = true; } }, svg(UI.undo, 22)));
}

function onTool(t) {
  if (!hud) return;
  for (const el of hud.toolbar.querySelectorAll('[data-tool]')) el.classList.toggle('on', el.dataset.tool === t);
  if (store.isGM) onWallTool(t === 'walls');
  if (['draw', 'aoe', 'target', 'walls'].includes(t)) showPop(t); else hud.pop.classList.add('hidden');
}
function togglePop(t) { if (hud.pop.classList.contains('hidden')) showPop(t); else hud.pop.classList.add('hidden'); }
function showPop(t) {
  const pop = hud.pop;
  if (t === 'draw') {
    pop.replaceChildren(
      h('div', { class: 'swatches' }, DRAW_COLORS.map((c) => h('button', {
        class: `sw ${tools.drawColor === c ? 'on' : ''}`, style: { background: c || myColor() }, title: c ? c : 'My color',
        onclick: () => { tools.drawColor = c; showPop('draw'); },
      }, c ? '' : '★'))),
      h('div', { class: 'seg' }, [0, 1, 2].map((i) => h('button', { class: tools.drawWidth === i ? 'on' : '', title: ['Thin', 'Medium', 'Thick'][i], onclick: () => { tools.drawWidth = i; showPop('draw'); } },
        h('span', { class: 'wdot', style: { width: `${4 + i * 5}px`, height: `${4 + i * 5}px` } })))));
  } else if (t === 'walls') {
    pop.replaceChildren(...wallsPop(() => showPop('walls')));
  } else if (t === 'target') {
    pop.replaceChildren(h('div', { class: 'pop-hint' }, 'Drag from one unit to another, or click one and then the other.'));
  } else {
    pop.replaceChildren(h('div', { class: 'seg' }, [['circle', 'Circle / sphere'], ['cone', 'Cone'], ['line', 'Line'], ['square', 'Square / cube']].map(([k, label]) =>
      h('button', { class: tools.aoe === k ? 'on' : '', title: label, onclick: () => { tools.aoe = k; showPop('aoe'); } }, svg(UI[k], 20), h('span', {}, label.split(' ')[0])))),
    h('div', { class: 'pop-hint' }, 'Press where it starts, drag to size it.'));
  }
  pop.classList.remove('hidden');
}

const STATUS_TEXT = {
  starting: ['Starting…', 'warn'], live: ['Live', 'ok'], claiming: ['Reclaiming room…', 'warn'], reconnecting: ['Reconnecting…', 'warn'], offline: ['Offline', 'bad'],
  connecting: ['Connecting…', 'warn'], connected: ['Connected', 'ok'], waiting: ['Waiting for the GM…', 'warn'],
};
export function setStatus(st) {
  if (!hud) return;
  const [txt, cls] = STATUS_TEXT[st] || [st, 'warn'];
  const online = Object.values(store.s?.players || {}).filter((p) => p.online).length;
  hud.status.className = `status panel ${cls}`;
  hud.status.querySelector('.st-text').textContent = store.isGM && st === 'live' ? `Live · ${online} player${online === 1 ? '' : 's'}` : txt;
  hud.status.querySelector('.st-map').textContent = !store.isGM && store.s?.map ? ` · ${sceneName(store.s)}` : ''; // the GM has the map tabs
}

/** Called by main on every state change. */
export function onStateChange(kind, d, s = store.s) {
  if (!hud) return;
  if (['reset', 'setMap', 'scene'].includes(kind)) { drawBar(); setStatus(net.status); }
  if (kind === 'setMap' && s !== store.s) return;
  if (kind === 'setPlayer' || kind === 'removePlayer' || kind === 'reset') {
    setStatus(net.status);
    if (hud.drawer.classList.contains('open') && hud.tab === 'players') renderDrawer();
  }
  if (((kind === 'removeToken' || kind === 'removeProp') && openMenuFor === d?.id) || kind === 'reset' || kind === 'setMap') closeMenus();
  if (store.isGM && (kind === 'reset' || kind === 'setMap')) closeFind();
  if (kind === 'reset' && hud.drawer.classList.contains('open')) renderDrawer();
}

// ---------------- drawer ----------------
function toggleDrawer(force) {
  const open = force ?? !hud.drawer.classList.contains('open');
  hud.drawer.classList.toggle('open', open);
  if (open) renderDrawer();
}

export const closeDrawer = () => { if (hud) toggleDrawer(false); };

function renderDrawer() {
  const tabs = store.isGM
    ? [['tokens', 'Tokens', UI.token], ['props', 'Props', UI.prop], ['map', 'Map', UI.map], ['scenes', 'Scenes', UI.scenes], ['players', 'Players', UI.users], ['game', 'Game', UI.save]]
    : [['me', 'Me', UI.token]];
  const body = { tokens: tokensTab, props: () => propsTab(refreshProps), map: mapTab, scenes: () => scenesTab(renderDrawer, hooks), players: playersTab, game: gameTab, me: meTab }[hud.tab]();
  hud.drawer.replaceChildren(
    h('div', { class: 'dr-head' },
      h('div', { class: 'tabs' }, tabs.map(([k, label, icon]) => h('button', { class: hud.tab === k ? 'on' : '', onclick: () => { hud.tab = k; renderDrawer(); } }, svg(icon, 16), label))),
      h('button', { class: 'icon-btn', title: 'Close', onclick: () => toggleDrawer(false) }, svg(UI.x, 18))),
    h('div', { class: 'dr-body' }, body));
}

const refreshProps = () => { if (hud?.tab === 'props') renderDrawer(); };

let kind = 'enemy';
function tokensTab() {
  const nameIn = h('input', { placeholder: 'Name (optional)', class: 'grow', id: 'tok-name' });
  const kinds = h('div', { class: 'seg kinds' }, Object.entries(KINDS).map(([k, [label, c]]) =>
    h('button', { class: kind === k ? 'on' : '', style: { '--k': c }, onclick: () => { kind = k; renderDrawer(); } }, h('span', { class: 'kdot', style: { background: c } }), label)));
  const color = KINDS[kind][1];
  const icons = h('div', { class: 'icon-grid' }, TOKEN_ICONS.map(([id, label, d]) => {
    const el = h('button', { class: 'tok-icon', title: `${label}: drag onto the map or click to place`, draggable: true, style: { '--k': color },
      onclick: () => placeToken({ icon: id, name: label }, view.center()) },
    h('span', { class: 'disc' }, svg(d, 26)), h('span', { class: 'tl' }, label));
    el.addEventListener('dragstart', (e) => e.dataTransfer.setData('application/x-instantmap', JSON.stringify({ icon: id, name: label })));
    return el;
  }), (() => {
    const el = h('button', { class: 'tok-icon', title: 'Letter token: uses the name you typed', draggable: true, style: { '--k': color }, onclick: () => placeToken({ name: 'Token' }, view.center()) },
      h('span', { class: 'disc letter' }, 'Aa'), h('span', { class: 'tl' }, 'Letter'));
    el.addEventListener('dragstart', (e) => e.dataTransfer.setData('application/x-instantmap', JSON.stringify({ name: 'Token' })));
    return el;
  })());
  return [
    h('div', { class: 'al-label' }, 'Type'), kinds,
    h('div', { class: 'row' }, nameIn),
    icons,
    h('div', { class: 'al-label' }, 'Your own token art'),
    dropZone({ title: 'Drop images to make tokens', sub: 'They get cropped into circles automatically.', accept: 'image/*', onFiles: (files) => placeImages(files, view.center()) }),
    h('p', { class: 'hint' }, 'Tip: right-click a token (long-press on touch) to set HP, status, size, hide it, or let a player control it. Alt-drag duplicates it.'),
  ];
}

function uniqueName(base) {
  const exists = Object.values(store.s.tokens).some((t) => t.name === base || t.name?.startsWith(base + ' '));
  return exists ? nextName(base) : base;
}

export function placeToken({ icon, image, name }, w, k = kind) {
  const custom = $('#tok-name')?.value.trim();
  const g = store.s.map.grid, c0 = cellAt(g, w.x, w.y), c = freeCellNear(store.s, c0.col, c0.row);
  const t = {
    id: uid(), name: uniqueName(custom || name || 'Token'), col: c.col, row: c.row, size: 1, color: KINDS[k][1],
    icon: icon || null, image: image || null, kind: k, owner: null, controllers: [], hp: null, status: [], hidden: false,
  };
  store.act('addToken', { token: t });
  view.local.selected = { kind: 'token', id: t.id };
  view.dirty = true;
  return t;
}

async function placeImages(files, w) {
  const g = store.s.map.grid;
  let i = 0;
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    const image = await tokenImage(f);
    const name = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 30);
    placeToken({ image, name }, { x: w.x + i * g.cellW, y: w.y });
    i++;
  }
}

function onDrop(e, w) {
  if (!store.s?.map) return;
  const data = e.dataTransfer.getData('application/x-instantmap');
  if (data && store.isGM) { const d = JSON.parse(data); if (d.prop) placePropId(d.prop, w); else placeToken(d, w); return; }
  const asProps = store.isGM && hud.tab === 'props' && hud.drawer.classList.contains('open');
  const files = [...e.dataTransfer.files];
  if (!files.length) return;
  if (isVtt(files[0]) || (store.isGM && hud.tab === 'scenes' && hud.drawer.classList.contains('open') && !/\.json$/i.test(files[0].name))) { if (store.isGM) hooks.addScene?.(files[0]); return; }
  if (files.some((f) => /\.json$/i.test(f.name))) { if (store.isGM) hooks.loadFile?.(files.find((f) => /\.json$/i.test(f.name))); return; }
  if (asProps) {
    const all = droppedFiles(e.dataTransfer); // must be read before anything async
    isSaveFile(files[0]).then((save) => (save ? hooks.loadFile?.(files[0]) : all.then((f) => dropProps(f, w)).then(refreshProps)));
    return;
  }
  if (store.isGM) isSaveFile(files[0]).then((save) => (save ? hooks.loadFile?.(files[0]) : placeImages(files, w)));
  else if (files[0].type.startsWith('image/')) tokenImage(files[0]).then((image) => { const p = store.s.players[store.me]; if (p) store.act('updateToken', { id: p.tokenId, patch: { image } }); });
}

function mapTab() {
  const m = store.s.map, g = m.grid, sc = m.scale;
  const gv = (patch) => { store.act('setGridView', { patch }); view.dirty = true; };
  return [
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn', onclick: () => hooks.replaceMap() }, svg(UI.upload, 16), 'Replace map'),
      h('button', { class: 'btn', onclick: () => { toggleDrawer(false); hooks.realign(); } }, svg(UI.grid, 16), 'Re-align grid')),
    h('p', { class: 'hint' }, 'Replacing the map keeps player tokens and clears this scene\'s enemies, props, walls, drawings and areas. To add another map, use Scenes.'),
    h('div', { class: 'al-label' }, 'Grid overlay'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: g.visible, onchange: (e) => gv({ visible: e.target.checked }) }), 'Show grid lines'),
    h('div', { class: 'row' }, h('span', { class: 'dim' }, 'Opacity'),
      h('input', { type: 'range', class: 'grow', min: '0.05', max: '1', step: '0.05', value: g.opacity ?? 0.35, onchange: (e) => gv({ opacity: +e.target.value }) })),
    h('div', { class: 'swatches' }, ['#00e5ff', '#ff2bd6', '#ffffff', '#000000'].map((c) => h('button', { class: `sw ${g.color === c ? 'on' : ''}`, style: { background: c }, onclick: () => { gv({ color: c }); renderDrawer(); } }))),
    h('div', { class: 'al-label' }, 'Scale'),
    h('div', { class: 'row' }, h('span', {}, '1 square ='),
      h('input', { type: 'number', class: 'num', value: sc.perCell, min: '0.1', step: '0.5', onchange: (e) => store.act('setScale', { scale: { ...sc, perCell: +e.target.value || 5 } }) }),
      h('select', { onchange: (e) => store.act('setScale', { scale: { ...store.s.map.scale, unit: e.target.value } }) },
        ['ft', 'm', 'yd', 'mi', 'km'].map((u) => h('option', { value: u, selected: u === sc.unit }, u)))),
    ...wallsSection(renderDrawer, () => toggleDrawer(false)),
  ];
}

function playersTab() {
  const ps = Object.entries(store.s.players);
  return [
    h('button', { class: 'btn primary wide', onclick: () => copyInvite() }, svg(UI.link, 18), 'Copy invite link'),
    h('p', { class: 'hint mono small' }, inviteLink()),
    h('p', { class: 'hint' }, 'This is your permanent link. It stays the same every session in this browser.'),
    ps.length ? h('div', { class: 'plist' }, ps.map(([id, p]) => h('div', { class: 'prow' },
      h('span', { class: `dot ${p.online ? 'ok' : ''}` }), h('span', { class: 'kdot', style: { background: p.color } }), h('span', { class: 'grow' }, p.name),
      h('button', { class: 'btn small ghost', title: 'Find their token', onclick: () => { const t = store.s.tokens[p.tokenId]; if (!t && store.s !== store.live) toast(`Players are in "${sceneName(store.live)}"`); if (t) { const c = tokenCenterOf(t); view.lookAt(c.x, c.y, Math.max(view.cam.z, 0.6)); } } }, 'Find'),
      h('button', { class: 'btn small danger', onclick: () => { if (confirm(`Remove ${p.name} from the game?`)) { net.kick(id); renderDrawer(); } } }, 'Kick'))))
      : h('p', { class: 'hint' }, 'No players yet. Send them the invite link. They join in their browser, no account needed.'),
  ];
}
const tokenCenterOf = (t) => { const g = store.s.map.grid; return { x: g.originX + (t.col + t.size / 2) * g.cellW, y: g.originY + (t.row + t.size / 2) * g.cellH }; };

function gameTab() {
  return [
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn', onclick: () => hooks.save() }, svg(UI.save, 16), 'Save to file'),
      h('button', { class: 'btn', onclick: () => hooks.load() }, svg(UI.folder, 16), 'Load file')),
    h('p', { class: 'hint' }, 'Saves are PNG pictures of the map with the whole encounter stored inside. Every scene is in there too. Drop one onto InstantMap to restore it, or to add it to this game. Your game also autosaves in this browser.'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: store.s.settings.showEnemyHp, onchange: (e) => { store.act('setSettings', { patch: { showEnemyHp: e.target.checked } }); view.dirty = true; } }), 'Players can see enemy HP bars'),
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn danger', onclick: () => store.act('clearStrokes', {}) }, svg(UI.erase, 16), 'Clear drawings'),
      h('button', { class: 'btn danger', onclick: () => store.act('clearShapes', {}) }, svg(UI.aoe, 16), 'Clear areas'),
      h('button', { class: 'btn danger', onclick: () => store.act('clearTargets', {}) }, svg(UI.aim, 16), 'Clear targets')),
    h('p', { class: 'hint' }, 'Undo (Ctrl+Z) brings cleared things back.'),
    h('button', { class: 'btn', onclick: () => hooks.update() }, svg(UI.redo, 16), 'Update to latest version'),
    h('p', { class: 'hint' }, `${VERSION ? `You have version ${VERSION}. ` : ''}InstantMap reloads for you and your players, then carries on where you left off.`),
  ];
}

function meTab() {
  const p = store.s.players[store.me], t = p && store.s.tokens[p.tokenId];
  if (!t) return h('p', { class: 'hint' }, 'Your token is not on the map right now.');
  const upd = (patch) => { store.act('updateToken', { id: t.id, patch }); view.dirty = true; };
  return [
    h('div', { class: 'al-label' }, 'Name'),
    h('input', { value: t.name, maxlength: 40, onchange: (e) => { upd({ name: e.target.value }); hooks.saveIdentity?.({ name: e.target.value }); } }),
    h('div', { class: 'al-label' }, 'Color'),
    h('div', { class: 'swatches' }, PLAYER_COLORS.map((c) => h('button', { class: `sw ${t.color === c ? 'on' : ''}`, style: { background: c }, onclick: () => {
      upd({ color: c }); store.act('setPlayer', { id: store.me, player: { ...p, color: c } }); hooks.saveIdentity?.({ color: c }); renderDrawer();
    } }))),
    h('div', { class: 'al-label' }, 'Token image'),
    dropZone({ title: 'Drop or choose an image', accept: 'image/*', onFiles: async (f) => { const image = await tokenImage(f[0]); upd({ image }); hooks.saveIdentity?.({ image }); } }),
    t.image && h('button', { class: 'btn small ghost', onclick: () => { upd({ image: null }); hooks.saveIdentity?.({ image: null }); } }, 'Remove image'),
    h('button', { class: 'btn small', onclick: () => { const c = tokenCenterOf(t); view.lookAt(c.x, c.y, Math.max(view.cam.z, 0.6)); } }, 'Find my token'),
    h('hr'),
    h('button', { class: 'btn danger', onclick: () => hooks.leave?.() }, 'Leave game'),
  ];
}

// ---------------- menus ----------------
let openMenuFor = null;
export function closeMenus() { document.querySelectorAll('.menu').forEach((m) => m.remove()); openMenuFor = null; }

export function placeMenu(menu, sx, sy) {
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${clamp(sx + 8, 8, innerWidth - r.width - 8)}px`;
  menu.style.top = `${clamp(sy + 8, 8, innerHeight - r.height - 8)}px`;
}

function tokenMenu(t, sx, sy) {
  closeMenus();
  const gm = store.isGM, own = t.owner === store.me;
  if (!gm && !own) return;
  openMenuFor = t.id;
  const upd = (patch) => { store.act('updateToken', { id: t.id, patch }); view.dirty = true; };
  const seg = (vals, cur, on) => {
    const wrap = h('div', { class: 'seg' });
    for (const [v, label] of vals) {
      const b = h('button', { class: v === cur ? 'on' : '', onclick: () => { on(v); wrap.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); } }, label);
      wrap.append(b);
    }
    return wrap;
  };
  // HP
  let hpBox = null;
  if (gm) {
    hpBox = h('div', { class: 'row' });
    const drawHp = () => {
      const hp = store.s.tokens[t.id]?.hp;
      if (!hp) { hpBox.replaceChildren(h('button', { class: 'btn small', onclick: () => { upd({ hp: { cur: 10, max: 10 } }); drawHp(); } }, '+ Add HP')); return; }
      const cur = h('input', { type: 'number', class: 'num', value: hp.cur, onchange: (e) => upd({ hp: { ...store.s.tokens[t.id].hp, cur: +e.target.value } }) });
      const max = h('input', { type: 'number', class: 'num', value: hp.max, min: '1', onchange: (e) => upd({ hp: { ...store.s.tokens[t.id].hp, max: Math.max(1, +e.target.value) } }) });
      const bump = (d) => { const hp2 = store.s.tokens[t.id].hp; const v = hp2.cur + d; upd({ hp: { ...hp2, cur: v } }); cur.value = v; };
      hpBox.replaceChildren(
        h('button', { class: 'icon-btn', title: '−1 (Shift −5)', onclick: (e) => bump(e.shiftKey ? -5 : -1) }, svg(UI.minus, 16)), cur,
        h('span', { class: 'dim' }, '/'), max,
        h('button', { class: 'icon-btn', title: '+1 (Shift +5)', onclick: (e) => bump(e.shiftKey ? 5 : 1) }, svg(UI.plus, 16)),
        h('button', { class: 'icon-btn', title: 'Remove HP', onclick: () => { upd({ hp: null }); drawHp(); } }, svg(UI.x, 14)));
    };
    drawHp();
  }
  const status = h('div', { class: 'status-grid' }, STATUSES.map(([k, e, label]) => {
    const b = h('button', { class: (t.status || []).includes(k) ? 'on' : '', title: label, onclick: () => {
      const cur = store.s.tokens[t.id]?.status || [];
      const next = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
      upd({ status: next }); b.classList.toggle('on', next.includes(k));
    } }, e);
    return b;
  }));
  const players = Object.entries(store.s.players).filter(([id]) => id !== t.owner);
  const menu = h('div', { class: 'menu panel', onpointerdown: (e) => e.stopPropagation() },
    h('input', { class: 'menu-name', value: t.name, maxlength: 40, onchange: (e) => upd({ name: e.target.value }) }),
    gm && h('div', { class: 'm-sec' }, h('div', { class: 'al-label' }, 'Size'),
      seg([[1, '1×1'], [2, '2×2'], [3, '3×3'], [4, '4×4']], t.size, (v) => upd({ size: v }))),
    gm && h('div', { class: 'm-sec' }, h('div', { class: 'al-label' }, 'HP'), hpBox),
    h('div', { class: 'm-sec' }, h('div', { class: 'al-label' }, 'Status'), status),
    gm && t.kind !== 'pc' && h('div', { class: 'm-sec' }, h('div', { class: 'al-label' }, 'Type'),
      seg(Object.entries(KINDS).map(([k, [label]]) => [k, label]), t.kind, (k) => upd({ kind: k, color: KINDS[k][1] }))),
    gm && players.length > 0 && h('div', { class: 'm-sec' }, h('div', { class: 'al-label' }, 'Players who can move it'),
      players.map(([id, p]) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: (t.controllers || []).includes(id), onchange: (e) => {
        const cur = store.s.tokens[t.id]?.controllers || [];
        upd({ controllers: e.target.checked ? [...new Set([...cur, id])] : cur.filter((x) => x !== id) });
      } }), h('span', { class: 'kdot', style: { background: p.color } }), p.name))),
    gm && !t.owner && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: follows(t), onchange: (e) => upd({ follow: e.target.checked }) }), 'Goes along when players change scene'),
    store.s.targets?.[t.id] && h('button', { class: 'btn small', onclick: () => { store.act('removeTarget', { from: t.id }); closeMenus(); } }, svg(UI.aim, 14), 'Clear target'),
    gm && h('div', { class: 'm-actions' },
      h('button', { class: 'btn small', onclick: () => { upd({ hidden: !store.s.tokens[t.id].hidden }); closeMenus(); } }, svg(UI.eyeOff, 14), t.hidden ? 'Reveal' : 'Hide'),
      h('button', { class: 'btn small', onclick: () => { duplicateToken(store.s.tokens[t.id], 1); closeMenus(); } }, 'Duplicate'),
      h('button', { class: 'btn small danger', onclick: () => { store.act('removeToken', { id: t.id }); closeMenus(); } }, 'Delete')),
  );
  placeMenu(menu, sx, sy);
}

function shapeMenu(sh, sx, sy) {
  closeMenus();
  const menu = h('div', { class: 'menu panel', onpointerdown: (e) => e.stopPropagation() },
    h('button', { class: 'btn small danger', onclick: () => { store.act('removeShape', { id: sh.id }); closeMenus(); view.dirty = true; } }, 'Delete area'));
  placeMenu(menu, sx, sy);
}

// close menus when clicking outside
addEventListener('pointerdown', (e) => { if (!e.target.closest?.('.menu')) closeMenus(); }, true);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.querySelector('.menu')) { e.target.blur?.(); closeMenus(); } });
