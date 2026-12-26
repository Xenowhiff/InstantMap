// Universal VTT maps (.dd2vtt, .uvtt, .df2vtt): an image with its grid, walls and doors, as exported by
// Dungeondraft, DungeonFog and others. Positions are in grid squares.
export const isVtt = (f) => /\.(dd2vtt|uvtt|df2vtt)$/i.test(f?.name || '');
export const VTT_ACCEPT = '.dd2vtt,.uvtt,.df2vtt';

/** → { file: image File, across: squares across, segs: [[x1,y1,x2,y2,kind,open], …] in squares } */
export async function readVtt(file) {
  const v = JSON.parse(await file.text()), r = v.resolution;
  if (!v.image || !(r?.map_size?.x > 0) || !(r.map_size.y > 0)) throw new Error('Not a Universal VTT map');
  const b64 = v.image.replace(/^data:[^,]*,/, '');
  const type = b64.startsWith('/9j/') ? 'image/jpeg' : b64.startsWith('UklGR') ? 'image/webp' : 'image/png';
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const ox = r.map_origin?.x || 0, oy = r.map_origin?.y || 0, segs = [];
  const add = (a, b, kind, open) => { const s = [a.x - ox, a.y - oy, b.x - ox, b.y - oy]; if (s.every(Number.isFinite)) segs.push([...s, kind, open]); };
  for (const line of [...(v.line_of_sight || []), ...(v.objects_line_of_sight || [])]) for (let i = 1; i < line.length; i++) add(line[i - 1], line[i], 'wall', false);
  // The format has no window type. By convention closed openings are doors and the rest are windows.
  for (const p of v.portals || []) if (p.bounds?.length === 2) add(p.bounds[0], p.bounds[1], p.closed === false ? 'window' : 'door', false);
  return { file: new File([bytes], file.name.replace(/\.[^.]+$/, '') + '.' + type.slice(6), { type }), across: r.map_size.x, down: r.map_size.y, segs };
}
