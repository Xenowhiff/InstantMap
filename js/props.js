// Props: the GM's art library, image import, placing on the map, the Props tab and the prop menu.
import { h, uid, clone, toast, fileToDataURL, loadImage } from './util.js';
import { UI, svg } from './icons.js';
import { store, cellSize } from './state.js';
import { view } from './view.js';
import { idbAll, idbSet, idbDel } from './persist.js';
import { busy, dropZone, placeMenu, closeMenus } from './ui.js';

// ---------------- library (kept in the GM's browser, shared by all their encounters) ----------------
// Item: { id, name, image, w, h, cells, at }. `cells` is the longest side in grid squares when placed.
const KEY = 'prop:';
const DEFAULT_CELLS = 2;
let lib = null; // Map id -> item, once loaded
async function library() {
  if (!lib) lib = new Map((await idbAll(KEY)).sort((a, b) => a.at - b.at).map((i) => [i.id, i]));
  return lib;
}
const saveItem = (item) => { lib.set(item.id, item); return idbSet(KEY + item.id, item); };

/** The next copy of this prop starts at the size the GM last gave it. */
export async function rememberSize(p) {
  const item = (await library()).get(p.asset);
  if (item && store.s?.map) saveItem({ ...item, cells: Math.max(p.w, p.h) / cellSize(store.s.map.grid) });
}

// ---------------- import ----------------
/** Same image, same id, so copies and re-imports are stored and sent once. */
function hashId(str) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/**
 * Erase a plain backdrop from an image that has no transparency. The backdrop is one colour, or two
 * (the fake "transparent" checkerboard image generators sometimes paint), found on the image border and
 * flood-filled inwards, so the same colour inside the prop survives. Returns true if it changed `px`.
 */
export function eraseBackdrop(px, w, hgt) {
  const n = w * hgt, border = [];
  for (let x = 0; x < w; x++) border.push(x, (hgt - 1) * w + x);
  for (let y = 1; y < hgt - 1; y++) border.push(y * w, y * w + w - 1);
  if (border.some((i) => px[i * 4 + 3] < 250)) return false;
  const near = (i, c) => Math.hypot(px[i * 4] - c[0], px[i * 4 + 1] - c[1], px[i * 4 + 2] - c[2]);
  const dominant = (list) => { // most common colour, averaged over its neighbourhood
    const bins = new Map();
    for (const i of list) {
      const k = (px[i * 4] >> 4) << 8 | (px[i * 4 + 1] >> 4) << 4 | px[i * 4 + 2] >> 4;
      bins.set(k, (bins.get(k) || 0) + 1);
    }
    const k = [...bins].sort((a, b) => b[1] - a[1])[0][0];
    const seed = [(k >> 8) * 16 + 8, (k >> 4 & 15) * 16 + 8, (k & 15) * 16 + 8];
    const hit = list.filter((i) => near(i, seed) < 24);
    return [0, 1, 2].map((ch) => hit.reduce((s, i) => s + px[i * 4 + ch], 0) / hit.length);
  };
  const T0 = 22, T1 = 70; // fully backdrop below T0, fully prop above T1
  const c1 = dominant(border);
  let c2 = c1;
  const rest = border.filter((i) => near(i, c1) > T0);
  if (rest.length > border.length * 0.2) c2 = dominant(rest);
  // distance to the line between the two colours, which also covers the blended checker edges
  const v = [0, 1, 2].map((k) => c2[k] - c1[k]), vv = v[0] ** 2 + v[1] ** 2 + v[2] ** 2;
  const dist = (i) => {
    const o = i * 4, a = px[o] - c1[0], b = px[o + 1] - c1[1], c = px[o + 2] - c1[2];
    const t = vv ? Math.max(0, Math.min(1, (a * v[0] + b * v[1] + c * v[2]) / vv)) : 0;
    return [Math.hypot(a - t * v[0], b - t * v[1], c - t * v[2]), t];
  };
  if (border.filter((i) => dist(i)[0] < T0).length < border.length * 0.9) return false;

  const seen = new Uint8Array(n), stack = [];
  for (const i of border) if (!seen[i]) { seen[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(), [d, t] = dist(i), o = i * 4;
    if (d >= T1) continue;
    const a = Math.max(0, (d - T0) / (T1 - T0));
    if (a > 0) for (let k = 0; k < 3; k++) px[o + k] = (px[o + k] - (c1[k] + t * v[k]) * (1 - a)) / a; // take the backdrop tint out of soft edges
    px[o + 3] = Math.round(a * 255);
    if (d >= T0) continue; // soft edge: stop here
    const x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && !seen[j]) { seen[j] = 1; stack.push(j); }
  }
  return true;
}

/** Downscale, clear a plain backdrop, trim empty edges. Keeps transparency and proportions. */
async function propImage(file, clearBackdrop, maxSide = 1024) {
  const img = await loadImage(await fileToDataURL(file));
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, c.width, c.height);
  const data = x.getImageData(0, 0, c.width, c.height);
  if (clearBackdrop && eraseBackdrop(data.data, c.width, c.height)) x.putImageData(data, 0, 0);
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let i = 3, p = 0; i < data.data.length; i += 4, p++) {
    if (data.data[i] <= 8) continue;
    const px = p % c.width, py = (p / c.width) | 0;
    if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
  }
  if (x1 < 0) throw new Error('Empty image');
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(c, -x0, -y0);
  let image = out.toDataURL('image/webp', 0.9);
  if (!image.startsWith('data:image/webp')) image = out.toDataURL('image/png');
  return { image, w: out.width, h: out.height };
}

/** "wooden_table 2x3.png" → { name: "wooden table", cells: 3 } */
export function parseName(filename) {
  let name = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  const m = /(?<![\d.])(\d{1,2})\s*[x×]\s*(\d{1,2})(?!\d)/i.exec(name);
  const cells = m ? Math.max(+m[1], +m[2]) : 0;
  if (cells) name = name.replace(m[0], ' ');
  if (/^(chatgpt image|dall.?e|image|img)\b/i.test(name)) name = 'Prop'; // generated names say nothing useful
  return { name: name.replace(/\s+/g, ' ').trim().slice(0, 40) || 'Prop', cells: cells || DEFAULT_CELLS };
}

const isImage = (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|avif|gif|bmp|svg)$/i.test(f.name);
let clearBackdrops = true;

/** Import image files into the library. Returns the items, including ones that were already there. */
export async function importProps(files) {
  const images = files.filter(isImage), items = [];
  await library();
  let failed = files.length - images.length, had = 0, unsaved = false;
  for (const [i, f] of images.entries()) {
    busy(`Adding props… ${i + 1} of ${images.length}`);
    try {
      const im = await propImage(f, clearBackdrops), id = hashId(im.image);
      if (lib.has(id)) had++;
      else if (!(await saveItem({ id, ...im, ...parseName(f.name), at: Date.now() + i / 1000 }))) unsaved = true;
      items.push(lib.get(id));
    } catch (e) { console.warn('prop import failed', f.name, e); failed++; }
  }
  busy(null);
  const added = items.length - had;
  toast([added && `Added ${added} prop${added === 1 ? '' : 's'}`, had && `${had} already in your library`, failed && `${failed} could not be read`].filter(Boolean).join(', ') || 'No images found');
  if (unsaved) toast('Your browser is out of storage, so new props will be gone after you close this tab', 6000);
  return items;
}

/** All files in a drop, looking inside dropped folders. */
async function droppedFiles(dt) {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean), plain = [...dt.files]; // read both before any await
  if (!entries.some((e) => e.isDirectory)) return plain;
  const out = [];
  const walk = async (e) => {
    if (e.isFile) out.push(await new Promise((res, rej) => e.file(res, rej)));
    else {
      const r = e.createReader();
      for (;;) { // hands out at most 100 at a time
        const batch = await new Promise((res, rej) => r.readEntries(res, rej));
        if (!batch.length) break;
        for (const b of batch) await walk(b);
      }
    }
  };
  for (const e of entries) await walk(e);
  return out;
}

// Placeholder art for trying props out before you have your own.
const SAMPLES = {
  'crate 1x1': [100, 100, '<rect x="3" y="3" width="94" height="94" rx="5" fill="#9a6a3a" stroke="#4a2f16" stroke-width="6"/><path d="M14 14 86 86M86 14 14 86" stroke="#6d4722" stroke-width="12"/><rect x="14" y="14" width="72" height="72" fill="none" stroke="#6d4722" stroke-width="7"/>'],
  'barrel 1x1': [100, 100, '<circle cx="50" cy="50" r="46" fill="#7a5230" stroke="#3a3f4a" stroke-width="7"/><circle cx="50" cy="50" r="34" fill="#94683f"/><path d="M50 17v66M33 22v56M67 22v56" stroke="#6b4626" stroke-width="3"/>'],
  'table 3x2': [300, 200, '<rect x="4" y="4" width="292" height="192" rx="16" fill="#8a5a33" stroke="#472c14" stroke-width="7"/><path d="M8 52h284M8 100h284M8 148h284" stroke="#6b4323" stroke-width="4"/>'],
  'car 2x4': [200, 400, '<rect x="14" y="6" width="172" height="388" rx="46" fill="#c2324b" stroke="#4d1420" stroke-width="7"/><path d="M36 122q64-34 128 0l-12 50H48zM48 292h104l12 40q-64 24-128 0z" fill="#16202c"/><rect x="46" y="176" width="108" height="112" rx="10" fill="#d8485f"/><path d="M36 22h34M130 22h34" stroke="#ffe9a8" stroke-width="12" stroke-linecap="round"/>'],
};
const sampleFiles = () => Object.entries(SAMPLES).map(([name, [w, hgt, body]]) =>
  new File([`<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${hgt * 2}" viewBox="0 0 ${w} ${hgt}">${body}</svg>`], `${name}.svg`, { type: 'image/svg+xml' }));

// ---------------- on the map ----------------
const r1 = (v) => Math.round(v * 10) / 10;
const levels = () => Object.values(store.s.props).map((p) => p.z);

export function placeProp(item, w) {
  const longest = item.cells * cellSize(store.s.map.grid), k = longest / Math.max(item.w, item.h);
  if (!store.s.assets[item.id]) store.act('addAsset', { id: item.id, asset: { image: item.image, w: item.w, h: item.h } });
  const p = { id: uid(), asset: item.id, name: item.name, x: r1(w.x), y: r1(w.y), w: r1(item.w * k), h: r1(item.h * k), angle: 0, z: Math.max(0, ...levels()) + 1, hidden: false, locked: false };
  store.act('addProp', { prop: p });
  view.local.selected = { kind: 'prop', id: p.id };
  view.dirty = true;
}
export async function placePropId(id, w) { const item = (await library()).get(id); if (item) placeProp(item, w); }

/** Import files dropped on the map and place them side by side. */
export async function dropProps(dt, w) {
  const items = await importProps(await droppedFiles(dt));
  let x = w.x;
  for (const item of items) {
    const iw = item.cells * cellSize(store.s.map.grid) * Math.min(1, item.w / item.h);
    placeProp(item, { x: x + (item === items[0] ? 0 : iw / 2), y: w.y });
    x += item === items[0] ? iw / 2 : iw;
  }
}

export function duplicateProp(p, offset = 0) {
  const n = { ...clone(p), id: uid(), x: p.x + offset, y: p.y + offset, z: Math.max(0, ...levels()) + 1, locked: false };
  store.act('addProp', { prop: n });
  return n;
}

// ---------------- Props tab ----------------
export function propsTab(refresh) {
  const box = h('div', { class: 'prop-lib' });
  const add = async (files) => { if ((await importProps(files)).length) refresh(); };
  library().then(() => {
    const tiles = [...lib.values()].map((item) => {
      const pic = h('button', { class: 'prop-pic', title: `${item.name}: drag onto the map or click to place`, draggable: true, onclick: () => placeProp(lib.get(item.id), view.center()) },
        h('img', { src: item.image, alt: item.name, draggable: 'false' }));
      pic.addEventListener('dragstart', (e) => e.dataTransfer.setData('application/x-instantmap', JSON.stringify({ prop: item.id })));
      return h('div', { class: 'prop-tile', 'data-id': item.id }, pic,
        h('input', { value: item.name, maxlength: 40, title: 'Rename', 'aria-label': 'Prop name', onchange: (e) => saveItem({ ...lib.get(item.id), name: e.target.value.trim() || item.name }) }),
        h('button', { class: 'prop-del', title: 'Remove from library', 'aria-label': `Remove ${item.name} from library`, onclick: () => {
          if (!confirm(`Remove "${lib.get(item.id).name}" from your library? Copies already on the map stay.`)) return;
          lib.delete(item.id); idbDel(KEY + item.id); refresh();
        } }, svg(UI.x, 12)));
    });
    box.replaceChildren(...(tiles.length ? [
      tiles.length > 12 && h('input', { placeholder: `Search ${tiles.length} props`, 'aria-label': 'Search props', oninput: (e) => {
        const q = e.target.value.trim().toLowerCase();
        for (const t of tiles) t.classList.toggle('hidden', !lib.get(t.dataset.id)?.name.toLowerCase().includes(q));
      } }),
      h('div', { class: 'prop-grid' }, tiles),
    ].filter(Boolean) : [
      h('p', { class: 'hint' }, 'Your library is empty. No art yet? Try it with a few placeholders.'),
      h('button', { class: 'btn small', onclick: () => add(sampleFiles()) }, 'Add sample props'),
    ]));
  });
  const dz = dropZone({ title: 'Drop prop images here', sub: 'As many as you like, or a whole folder. Click to choose files.', accept: 'image/*', multiple: true, onFiles: add, readDrop: droppedFiles });
  return [
    dz,
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: clearBackdrops, onchange: (e) => { clearBackdrops = e.target.checked; } }), 'Remove plain backgrounds'),
    box,
    h('p', { class: 'hint' }, 'Tip: on the map, drag a prop to move it, drag a corner to resize it, and drag the round handle to turn it. Right-click it (long-press on touch) to lock, hide or layer it. Alt-drag makes a copy.'),
    h('p', { class: 'hint' }, 'Put the size in the file name, like "table 3x2", and it is placed that many squares big. The library stays in this browser.'),
  ];
}

// ---------------- prop menu ----------------
export function propMenu(p, sx, sy) {
  closeMenus();
  const cs = cellSize(store.s.map.grid);
  const cur = () => store.s.props[p.id];
  const upd = (patch) => { store.act('updateProp', { id: p.id, patch }); view.dirty = true; };
  const act = (label, fn, cls = '') => h('button', { class: `btn small ${cls}`, onclick: () => { if (cur()) fn(); closeMenus(); view.dirty = true; } }, label);
  const resize = (e) => {
    const c = cur(), v = Math.max(0.1, Math.min(100, +e.target.value || 0)), k = (v * cs) / Math.max(c.w, c.h);
    upd({ w: r1(c.w * k), h: r1(c.h * k) });
    rememberSize(cur());
  };
  const keep = act('Add to library', async () => {
    const a = store.s.assets[p.asset], c = cur();
    await saveItem({ id: p.asset, ...a, name: c.name, cells: Math.max(c.w, c.h) / cs, at: Date.now() });
    toast('Added to your prop library');
  });
  keep.classList.add('hidden');
  library().then((l) => keep.classList.toggle('hidden', l.has(p.asset))); // props from someone else's save file
  placeMenu(h('div', { class: 'menu panel', onpointerdown: (e) => e.stopPropagation() },
    h('input', { class: 'menu-name', value: p.name, maxlength: 40, 'aria-label': 'Prop name', onchange: (e) => upd({ name: e.target.value }) }),
    h('div', { class: 'row' }, h('span', { class: 'dim' }, 'Longest side'),
      h('input', { type: 'number', class: 'num', min: '0.1', step: '0.5', value: String(+(Math.max(p.w, p.h) / cs).toFixed(2)), onchange: resize }), 'squares'),
    h('div', { class: 'm-actions' },
      act('Turn 90°', () => upd({ angle: cur().angle + Math.PI / 2 })),
      act('To front', () => upd({ z: Math.max(...levels()) + 1 })),
      act('To back', () => upd({ z: Math.min(...levels()) - 1 })),
      act(p.locked ? 'Unlock' : 'Lock in place', () => {
        upd({ locked: !p.locked });
        view.local.selected = p.locked ? { kind: 'prop', id: p.id } : null;
      }),
      act(p.hidden ? 'Reveal' : 'Hide', () => upd({ hidden: !p.hidden })),
      act('Duplicate', () => { view.local.selected = { kind: 'prop', id: duplicateProp(cur(), cs / 2).id }; }),
      keep,
      act('Delete', () => store.act('removeProp', { id: p.id }), 'danger'))), sx, sy);
}
