// Runs grid detection on an image: downscale for analysis, then detect in a worker (inline fallback).
import { detectAll } from './detect.js';

let worker = null;

export function analysisInput(img, filename, maxSide = 2048) {
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  const k = Math.min(1, maxSide / Math.max(W, H));
  const w = Math.round(W * k), h = Math.round(H * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, w, h);
  return { data: x.getImageData(0, 0, w, h).data, w, h, sx: W / w, sy: H / h, imgW: W, imgH: H, filename };
}

export async function detectGrid(img, filename) {
  const msg = analysisInput(img, filename);
  try {
    worker ||= new Worker(new URL('./detect.worker.js', import.meta.url), { type: 'module' });
    const r = await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout')), 15000);
      worker.onmessage = (e) => { clearTimeout(t); e.data.ok ? res(e.data.result) : rej(new Error(e.data.error)); };
      worker.onerror = (e) => { clearTimeout(t); rej(e); };
      worker.postMessage(msg);
    });
    return r;
  } catch (e) {
    console.warn('Grid worker unavailable, detecting inline:', e);
    worker = null;
    return detectAll(msg);
  }
}
