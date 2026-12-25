// Dev-only: open the app with ?selftest. Generates synthetic maps with known grids
// (faint, dashed, neon, thick, covered by art, JPEG-compressed, gridless) and scores detection.
import { detectAll } from './grid/detect.js';
import { analysisInput } from './grid/run.js';
import { loadImage, h } from './util.js';

function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function synth(R, gridded) {
  const W = Math.round(1200 + R() * 2800);
  const cols = 10 + R() * 45, cell = W / cols;
  const H = Math.round(cell * (8 + R() * 30));
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  const hue = R() * 360, dark = R() < 0.6;
  x.fillStyle = `hsl(${hue},${20 + R() * 40}%,${dark ? 8 + R() * 15 : 35 + R() * 30}%)`;
  x.fillRect(0, 0, W, H);
  const col = () => `hsla(${(hue + R() * 140 - 70 + 360) % 360},${R() * 80}%,${R() * 80 + 10}%,${0.15 + R() * 0.6})`;
  for (let i = 0; i < 350; i++) { // art blobs
    x.fillStyle = col();
    const s = 5 + R() ** 2 * 400;
    if (R() < 0.5) x.fillRect(R() * W, R() * H, s, s * (0.3 + R()));
    else { x.beginPath(); x.arc(R() * W, R() * H, s / 2, 0, 7); x.fill(); }
  }
  for (let i = 0; i < 40; i++) { // art edges / walls at random angles
    x.strokeStyle = col(); x.lineWidth = 1 + R() * 8;
    x.beginPath(); x.moveTo(R() * W, R() * H); x.lineTo(R() * W, R() * H); x.stroke();
  }
  const truth = { cell, ox: R() * cell, oy: R() * cell, W, H };
  if (gridded) {
    const light = R() < 0.4;
    const alpha = 0.12 + R() * 0.6;
    x.strokeStyle = light ? `rgba(${R() < 0.5 ? '0,229,255' : '255,255,255'},${alpha})` : `rgba(0,0,0,${alpha})`;
    x.lineWidth = Math.max(1, (W / 2048) * (1 + R() * 2));
    if (R() < 0.25) x.setLineDash([cell * 0.15, cell * 0.1]);
    x.beginPath();
    for (let gx = truth.ox; gx < W; gx += cell) { x.moveTo(gx, 0); x.lineTo(gx, H); }
    for (let gy = truth.oy; gy < H; gy += cell) { x.moveTo(0, gy); x.lineTo(W, gy); }
    x.stroke();
    x.setLineDash([]);
    truth.desc = `${light ? 'light' : 'dark'} a=${alpha.toFixed(2)} lw=${x.lineWidth.toFixed(1)}`;
    for (let i = 0; i < 18; i++) { // art drawn over the grid
      x.fillStyle = col().replace(/[\d.]+\)$/, '1)');
      x.beginPath(); x.arc(R() * W, R() * H, cell * (0.5 + R() * 2.5), 0, 7); x.fill();
    }
  }
  return { url: c.toDataURL('image/jpeg', 0.75), truth };
}

/** Worst misalignment (image px) between true and detected grid lines along one axis. */
function axisErr(o1, c1, o2, c2, len) {
  let worst = 0;
  for (const p of [0, len / 2, len]) {
    const d = ((p - o2) / c2) - ((p - o1) / c1);
    const f = Math.abs(d - Math.round(d));
    worst = Math.max(worst, f * c1);
  }
  return worst;
}

export async function run(N = 60, NG = 20) {
  document.body.innerHTML = '';
  const out = h('pre', { style: { color: '#e8ecf4', font: '12px ui-monospace,monospace', padding: '16px', whiteSpace: 'pre-wrap' } });
  document.body.append(out);
  const log = (s) => { out.textContent += s + '\n'; };
  log(`InstantMap grid self-test: ${N} gridded + ${NG} gridless synthetic maps\n`);
  const R = rng(12345);
  let pass = 0, fp = 0, t = 0;
  const confs = [];
  for (let i = 0; i < N + NG; i++) {
    const gridded = i < N;
    const { url, truth } = synth(R, gridded);
    const img = await loadImage(url);
    const t0 = performance.now();
    const res = detectAll(analysisInput(img, null));
    t += performance.now() - t0;
    const b = res.best;
    if (gridded) {
      const ex = axisErr(truth.ox, truth.cell, b.originX, b.cellW, truth.W);
      const ey = axisErr(truth.oy, truth.cell, b.originY, b.cellH, truth.H);
      const ok = b.method === 'lines' && Math.abs(b.cellW / truth.cell - 1) < 0.01 && ex < 2.5 && ey < 2.5;
      if (ok) pass++;
      confs.push([ok, b.confidence]);
      log(`${ok ? 'PASS' : 'FAIL'} #${i} ${truth.W}x${truth.H} cell=${truth.cell.toFixed(2)} → ${b.method} ${b.cellW.toFixed(2)}x${b.cellH.toFixed(2)} err=${ex.toFixed(1)}/${ey.toFixed(1)}px conf=${b.confidence.toFixed(2)} [${truth.desc}]`);
    } else {
      const lines = res.options.find((o) => o.method === 'lines');
      const bad = lines && lines.confidence >= 0.45;
      if (bad) fp++;
      log(`${bad ? 'FALSE+' : 'ok    '} #${i} gridless → best=${b.method} lineConf=${lines ? lines.confidence.toFixed(2) : '-'}`);
    }
    await new Promise((r) => setTimeout(r));
  }
  const okC = confs.filter((c) => c[0]).map((c) => c[1]), badC = confs.filter((c) => !c[0]).map((c) => c[1]);
  const avg = (a) => (a.length ? (a.reduce((s, v) => s + v, 0) / a.length).toFixed(2) : '-');
  log(`\nGridded pass: ${pass}/${N} (${((pass / N) * 100).toFixed(0)}%)   avg conf pass=${avg(okC)} fail=${avg(badC)}`);
  log(`Gridless false positives: ${fp}/${NG}`);
  log(`Avg detection time: ${(t / (N + NG)).toFixed(0)} ms`);
  window.selftestResult = { pass, N, fp, NG };
  console.log(out.textContent);
}
