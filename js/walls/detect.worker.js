import { detectWalls } from './detect.js';

self.onmessage = (e) => {
  try { self.postMessage({ ok: true, id: e.data.id, result: detectWalls(e.data) }); }
  catch (err) { self.postMessage({ ok: false, id: e.data.id, error: String(err) }); }
};
