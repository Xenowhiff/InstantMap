// Small shared helpers.

export const $ = (sel, root = document) => root.querySelector(sel);

/** Tiny DOM builder: h('div', {class:'x', onclick:fn}, child, 'text', [more]) */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const uid = () => Math.random().toString(36).slice(2, 10);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Throttle with trailing call and cancel(). */
export function throttle(fn, ms) {
  let last = 0, t = null, args = null;
  const run = () => { last = performance.now(); t = null; fn(...args); };
  const f = (...a) => {
    args = a;
    const wait = ms - (performance.now() - last);
    if (wait <= 0) { clearTimeout(t); run(); }
    else if (!t) t = setTimeout(run, wait);
  };
  f.cancel = () => { clearTimeout(t); t = null; };
  return f;
}

export function toast(msg, ms = 2800) {
  let box = $('#toasts');
  if (!box) { box = h('div', { id: 'toasts' }); document.body.append(box); }
  const el = h('div', { class: 'toast' }, msg);
  box.append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, ms);
}

export const fileToDataURL = (file) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(file);
});

export const loadImage = (src) => new Promise((res, rej) => {
  const im = new Image();
  im.onload = () => res(im);
  im.onerror = () => rej(new Error('Image failed to load'));
  im.src = src;
});

/** Load a map image; downscale if huge, re-encode if the file is very large. */
export async function prepareImage(file, maxSide = 8192, maxBytes = 8e6) {
  const url = await fileToDataURL(file);
  const img = await loadImage(url);
  let w = img.naturalWidth, hgt = img.naturalHeight;
  const k = Math.min(1, maxSide / Math.max(w, hgt));
  if (k === 1 && file.size <= maxBytes) return { url, img, w, h: hgt };
  w = Math.round(w * k); hgt = Math.round(hgt * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = hgt;
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, w, hgt);
  const out = c.toDataURL('image/jpeg', 0.9);
  return { url: out, img: await loadImage(out), w, h: hgt };
}

/** Square-crop + downscale a token image (circle clip happens at render). */
export async function tokenImage(file, size = 256) {
  const img = await loadImage(await fileToDataURL(file));
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
  let out = c.toDataURL('image/webp', 0.85);
  if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/png');
  return out;
}

export function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return `rgba(255,255,255,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

export const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
export const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full/blocked */ } };
export const lsDel = (k) => { try { localStorage.removeItem(k); } catch { /* blocked */ } };

export function pickFile(accept, cb, multiple = false) {
  const i = h('input', { type: 'file', accept, multiple });
  i.onchange = () => { if (i.files.length) cb(multiple ? [...i.files] : i.files[0]); };
  i.click();
}

export function timeAgo(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 90) return 'just now';
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}
