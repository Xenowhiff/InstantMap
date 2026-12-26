// Save/load encounter files and autosave the GM's game to IndexedDB.
import { store } from './state.js';
import { debounce } from './util.js';

const DB = 'instantmap', ST = 'kv';
let dbp = null;
function db() {
  dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(mode, fn) {
  return db().then((d) => new Promise((res, rej) => {
    const q = fn(d.transaction(ST, mode).objectStore(ST));
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  }));
}
export const idbGet = (k) => tx('readonly', (s) => s.get(k)).catch(() => null);
/** Resolves to false if the browser refused to store it. */
export const idbSet = (k, v) => tx('readwrite', (s) => s.put(v, k)).then(() => true, (e) => { console.warn('saving in the browser failed', e); return false; });
export const idbDel = (k) => tx('readwrite', (s) => s.delete(k)).catch(() => {});
/** Every value whose key starts with `prefix`. */
export const idbAll = (prefix) => tx('readonly', (s) => s.getAll(IDBKeyRange.bound(prefix, prefix + '\uffff'))).catch(() => []);

// ---- PNG save files ----
// "Save to file" writes a PNG: its pixels are a preview of the encounter (map, drawings, tokens),
// and an iTXt chunk with keyword "InstantMap" holds the full save JSON (including the original map
// image, untouched). Any image viewer shows the preview; dropping the PNG back in restores the game.
const KEY = 'InstantMap';
const enc = new TextEncoder(), dec = new TextDecoder();
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(bytes) { let c = ~0; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
const isPng = (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

async function zlib(bytes, dir) {
  const S = dir === 'in' ? CompressionStream : DecompressionStream;
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new S('deflate'))).arrayBuffer());
}

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(enc.encode(type), 4); out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Insert a compressed iTXt chunk holding `json` right after IHDR. */
async function embedJson(png, json) {
  const z = await zlib(enc.encode(json), 'in');
  const head = enc.encode(KEY);
  const data = new Uint8Array(head.length + 5 + z.length);
  data.set(head, 0);
  data.set([0, 1, 0, 0, 0], head.length); // NUL, compressed, deflate, empty language, empty translated keyword
  data.set(z, head.length + 5);
  const ihdrEnd = 8 + 12 + new DataView(png.buffer, png.byteOffset).getUint32(8);
  return new Blob([png.subarray(0, ihdrEnd), chunk('iTXt', data), png.subarray(ihdrEnd)], { type: 'image/png' });
}

/** The save JSON embedded in a PNG, or null. */
async function extractJson(bytes) {
  if (!isPng(bytes)) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset);
  for (let i = 8; i + 12 <= bytes.length;) {
    const len = dv.getUint32(i), type = dec.decode(bytes.subarray(i + 4, i + 8)), d = bytes.subarray(i + 8, i + 8 + len);
    if (type === 'iTXt' && d[KEY.length] === 0 && dec.decode(d.subarray(0, KEY.length)) === KEY) {
      let p = KEY.length + 1;
      const compressed = d[p] === 1; p += 2;
      p = d.indexOf(0, p) + 1; p = d.indexOf(0, p) + 1; // skip language + translated keyword
      const body = d.subarray(p);
      return dec.decode(compressed ? await zlib(body, 'out') : body);
    }
    if (type === 'IEND') break;
    i += 12 + len;
  }
  return null;
}

/** Does this file contain an InstantMap save (JSON, or a PNG with one embedded)? */
export async function isSaveFile(file) {
  if (/\.json$/i.test(file.name) || file.type === 'application/json') return true;
  if (!/\.png$/i.test(file.name) && file.type !== 'image/png') return false;
  try { return !!(await extractJson(new Uint8Array(await file.arrayBuffer()))); } catch { return false; }
}

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Save as a PNG preview with the encounter embedded; plain JSON if no preview canvas. */
export async function saveFile(state, preview) {
  const name = (state.map?.name || 'encounter').replace(/[^\w-]+/g, '_').slice(0, 40);
  const date = new Date().toISOString().slice(0, 10);
  const json = JSON.stringify(state);
  if (preview) {
    try {
      const blob = await new Promise((res) => preview.toBlob(res, 'image/png'));
      download(await embedJson(new Uint8Array(await blob.arrayBuffer()), json), `instantmap-${name}-${date}.png`);
      return;
    } catch (e) { console.warn('PNG save failed, saving JSON instead', e); }
  }
  download(new Blob([json], { type: 'application/json' }), `instantmap-${name}-${date}.json`);
}

export async function readSaveFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = isPng(bytes) ? await extractJson(bytes) : dec.decode(bytes);
  if (!text) throw new Error('No InstantMap save in this image');
  const s = JSON.parse(text);
  if (!s || s.version !== 1 || !('tokens' in s)) throw new Error('Not an InstantMap save file');
  for (const p of Object.values(s.players || {})) p.online = false;
  return s;
}

let started = false;
export function startAutosave() {
  if (started) return;
  started = true;
  store.on(debounce(saveNow, 2000));
}
export async function saveNow() { if (store.s?.map) await idbSet('autosave', { state: store.s, at: Date.now() }); }
