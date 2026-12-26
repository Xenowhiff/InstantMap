// Draws walls and doors, and darkens what the viewer can't see.
import { store, tokenCenter } from '../state.js';
import { wallsOf, visionOn, eyes, sightPolygon, canSee } from './geom.js';

const COLORS = { wall: '#ff9d2e', door: '#3ddc84', window: '#5cc8ff' };
export const wallView = { tool: false, preview: null, draft: null, hot: null, asToken: false }; // GM's own display, not shared

/** Where this screen sees from, or null when nothing is darkened. */
function viewpoints(view, s) {
  if (!store.isGM) return visionOn(s) ? eyes(s, store.me) : null;
  const sel = view.local.selected, t = wallView.asToken && sel?.kind === 'token' && s.tokens[sel.id];
  return t ? [tokenCenter(s.map.grid, t)] : null;
}

let fog = null;
export function drawFog(c, view, s) {
  const pts = viewpoints(view, s);
  if (!pts) return pts;
  fog ||= document.createElement('canvas');
  const cv = view.ctx.canvas, z = view.cam.z, d = view.dpr;
  if (fog.width !== cv.width || fog.height !== cv.height) { fog.width = cv.width; fog.height = cv.height; }
  const f = fog.getContext('2d'), { w, h } = view.mapSize();
  f.setTransform(1, 0, 0, 1, 0, 0);
  f.globalCompositeOperation = 'source-over';
  f.clearRect(0, 0, fog.width, fog.height);
  f.setTransform(d * z, 0, 0, d * z, -view.cam.x * z * d, -view.cam.y * z * d);
  f.fillStyle = s.settings.vision === 'dark' ? '#07080c' : 'rgba(7,8,12,.7)';
  f.fillRect(0, 0, w, h);
  f.globalCompositeOperation = 'destination-out';
  f.fillStyle = '#000';
  for (const p of pts) {
    const q = sightPolygon(s, p);
    f.beginPath();
    for (let i = 0; i < q.length; i += 2) f.lineTo(q[i], q[i + 1]);
    f.fill();
  }
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(fog, 0, 0); c.restore();
  return pts;
}

const line = (c, w) => { c.beginPath(); c.moveTo(w.x1, w.y1); c.lineTo(w.x2, w.y2); };

export function drawWalls(c, view, s, seenFrom) {
  const z = view.cam.z, sel = view.local.selected, edit = store.isGM && wallView.tool;
  c.save();
  c.lineCap = 'round';
  const list = wallView.draft?.hide ? Object.values(wallsOf(s)).filter((w) => !wallView.draft.hide.has(w.id)) : Object.values(wallsOf(s));
  const all = edit ? [...list, ...(wallView.draft?.walls || [])] : list.filter((w) => w.kind === 'door');
  for (const w of all) {
    const mid = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 };
    if (seenFrom && !seenFrom.some((p) => { const k = Math.hypot(p.x - mid.x, p.y - mid.y) || 1; return canSee(s, p, { x: mid.x + ((p.x - mid.x) / k) * 2, y: mid.y + ((p.y - mid.y) / k) * 2 }); })) continue;
    const on = edit && ((sel?.kind === 'wall' && sel.id === w.id) || wallView.hot === w.id);
    line(c, w);
    c.lineWidth = (on ? 9 : 7) / z; c.strokeStyle = on ? '#fff' : 'rgba(7,8,12,.75)'; c.stroke();
    if (w.kind === 'door' && w.open) c.setLineDash([3 / z, 7 / z]);
    line(c, w);
    c.lineWidth = 3.5 / z; c.strokeStyle = COLORS[w.kind]; c.stroke();
    c.setLineDash([]);
    if (w.kind === 'door' && store.isGM) {
      c.beginPath(); c.arc(mid.x, mid.y, 7 / z, 0, 7);
      c.fillStyle = w.open ? '#07080c' : COLORS.door; c.fill(); c.lineWidth = 2 / z; c.strokeStyle = w.open ? COLORS.door : '#07080c'; c.stroke();
    }
    if (edit) {
      c.fillStyle = '#fff';
      for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) c.fillRect(x - 2.5 / z, y - 2.5 / z, 5 / z, 5 / z);
    }
  }
  if (wallView.preview) { // walls found automatically, not added yet
    c.beginPath();
    for (const p of wallView.preview) { c.moveTo(p[0], p[1]); c.lineTo(p[2], p[3]); }
    c.lineWidth = 7 / z; c.strokeStyle = 'rgba(7,8,12,.75)'; c.stroke();
    c.lineWidth = 3.5 / z; c.strokeStyle = '#ff2bd6'; c.stroke();
  }
  c.restore();
}
