import { detectAll } from './detect.js';

self.onmessage = (e) => {
  try { self.postMessage({ ok: true, result: detectAll(e.data) }); }
  catch (err) { self.postMessage({ ok: false, error: String(err) }); }
};
