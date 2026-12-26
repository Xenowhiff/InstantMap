// The Align screen: shows the detected grid over the map and lets the GM fix it in seconds.
import { h, $, clamp } from '../util.js';
import { svg, UI } from '../icons.js';
import { view, fmtNum } from '../view.js';
import { tools } from '../tools.js';

const METHOD_TEXT = {
  lines: 'Found the printed grid',
  file: 'Grid from the map file',
  filename: 'Size read from the file name',
  gridless: 'No printed grid found: best guess from the image size',
  manual: 'Set by hand',
  default: "Couldn't detect a grid. Set the size below or box a square.",
  current: 'Current alignment',
};

/**
 * opts: { url, name, imgW, imgH, result?, grid0?, scale0?, detect?(): Promise<result>, onDone(grid, scale), onCancel() }
 */
export function openAlign(opts) {
  const { imgW, imgH } = opts;
  const host = $('#align');
  document.body.classList.add('aligning');
  view.mode = 'align';
  const wide = () => innerWidth > 760;
  view.insetRight = wide() ? 360 : 0;
  view.insetBottom = wide() ? 0 : Math.min(innerHeight * 0.5, 380);

  let g, method, conf, result = opts.result;
  let showInGame, scale = { ...(opts.scale0 || { perCell: 5, unit: 'ft' }) };
  let mode = null, boxN = 1, cornerIdx = 0, touched = false;

  function fromResult(r) {
    return { originX: r.originX, originY: r.originY, cellW: r.cellW, cellH: r.cellH };
  }
  if (opts.grid0) {
    g = fromResult(opts.grid0); method = 'current'; conf = null; showInGame = !!opts.grid0.visible;
  } else {
    g = fromResult(result.best); method = result.best.method; conf = result.best.confidence;
    showInGame = method !== 'lines';
  }
  let locked = Math.abs(g.cellW - g.cellH) / g.cellW < 0.004;

  const els = {};
  const apply = (fromUser = true) => {
    g.cellW = clamp(g.cellW, 4, Math.max(imgW, imgH));
    g.cellH = clamp(locked ? g.cellW : g.cellH, 4, Math.max(imgW, imgH));
    g.originX = ((g.originX % g.cellW) + g.cellW) % g.cellW;
    g.originY = ((g.originY % g.cellH) + g.cellH) % g.cellH;
    if (fromUser && !touched) { touched = true; }
    view.alignGrid = g;
    view.dirty = true;
    refresh();
  };
  const setMethod = (m, c = null) => { method = m; conf = c; };

  function refresh() {
    if (document.activeElement !== els.size) els.size.value = g.cellW.toFixed(2);
    if (document.activeElement !== els.sizeH) els.sizeH.value = g.cellH.toFixed(2);
    if (document.activeElement !== els.across) els.across.value = fmtNum(imgW / g.cellW);
    els.slider.value = g.cellW;
    els.down.textContent = fmtNum(imgH / g.cellH);
    els.hRow.style.display = locked ? 'none' : '';
    els.lock.checked = locked;
    els.status.replaceChildren(statusLine());
    els.box.classList.toggle('on', mode === 'box');
    els.drag.classList.toggle('on', mode === 'drag');
    els.boxN.textContent = boxN;
    els.hint.textContent = mode === 'box'
      ? `Drag a box exactly over ${boxN === 1 ? 'one square' : `${boxN}×${boxN} squares`} on the map.`
      : mode === 'drag' ? 'Drag anywhere on the map to slide the grid.' : 'Drag to pan, scroll or pinch to zoom.';
    view.cv.style.cursor = mode ? 'crosshair' : 'grab';
  }

  function statusLine() {
    const level = conf == null ? null : conf >= 0.75 ? ['High confidence', 'ok'] : conf >= 0.45 ? ['Medium confidence', 'warn'] : ['Low confidence: please check', 'bad'];
    return h('div', {},
      h('div', { class: 'al-method' }, METHOD_TEXT[method] || ''),
      level && h('span', { class: `chip ${level[1]}` }, level[0]),
      h('div', { class: 'al-dims' }, `${fmtNum(imgW / g.cellW)} × ${fmtNum(imgH / g.cellH)} squares · ${g.cellW.toFixed(1)} px each`));
  }

  const setMode = (m) => { mode = mode === m ? null : m; view.local.box = null; refresh(); };
  const nudge = (dx, dy, fine) => { const s = fine ? 0.1 : 1; g.originX += dx * s; g.originY += dy * s; setMethod('manual'); apply(); };
  const resize = (f) => { g.cellW *= f; if (!locked) g.cellH *= f; setMethod('manual'); apply(); };
  const step = (d, e) => { g.cellW += d * (e?.shiftKey ? 1 : 0.1); if (!locked) g.cellH += d * (e?.shiftKey ? 1 : 0.1); setMethod('manual'); apply(); };

  function checkCorners() {
    const pts = [[0, 0], [imgW, 0], [imgW, imgH], [0, imgH]];
    if (cornerIdx === 4) { cornerIdx = 0; view.fit(); return; }
    const [x, y] = pts[cornerIdx++];
    const z = Math.min(view.W - view.insetRight, view.H - view.insetBottom) / (g.cellW * 6);
    view.lookAt(clamp(x, g.cellW * 2.5, imgW - g.cellW * 2.5), clamp(y, g.cellH * 2.5, imgH - g.cellH * 2.5), z);
  }

  function optionChips() {
    if (!result?.options?.length) return null;
    return h('div', { class: 'al-opts' },
      h('div', { class: 'al-label' }, 'Other possibilities'),
      h('div', { class: 'chips' }, result.options.map((o) => h('button', {
        class: 'chip btn-chip', title: `${o.cellW.toFixed(1)} px squares`,
        onclick: () => { g = fromResult(o); locked = Math.abs(g.cellW - g.cellH) / g.cellW < 0.004; setMethod(o.method, o.confidence); apply(); },
      }, o.label))));
  }

  async function redetect() {
    els.redetect.disabled = true; els.redetect.textContent = 'Detecting…';
    try {
      result = await opts.detect();
      g = fromResult(result.best); locked = Math.abs(g.cellW - g.cellH) / g.cellW < 0.004;
      setMethod(result.best.method, result.best.confidence);
      els.opts.replaceChildren(optionChips() || '');
      apply();
    } finally { els.redetect.disabled = false; els.redetect.replaceChildren(svg(UI.wand, 16), 'Auto-detect again'); }
  }

  const iconBtn = (d, title, onclick, cls = '') => h('button', { class: `icon-btn ${cls}`, title, onclick }, svg(d, 18));
  els.status = h('div', { class: 'al-status' });
  els.size = h('input', { type: 'number', step: '0.1', min: '4', class: 'num', onchange: (e) => { g.cellW = +e.target.value || g.cellW; setMethod('manual'); apply(); } });
  els.sizeH = h('input', { type: 'number', step: '0.1', min: '4', class: 'num', onchange: (e) => { g.cellH = +e.target.value || g.cellH; setMethod('manual'); apply(); } });
  els.slider = h('input', { type: 'range', min: '8', max: String(Math.max(400, Math.round(Math.min(imgW, imgH) / 4))), step: '0.1', oninput: (e) => { g.cellW = +e.target.value; setMethod('manual'); apply(); } });
  els.across = h('input', { type: 'number', step: '1', min: '1', class: 'num', onchange: (e) => {
    const n = +e.target.value; if (!(n > 0)) return;
    g.cellW = imgW / n; g.originX = 0;
    if (!locked) { g.cellH = imgH / Math.max(1, Math.round(imgH / g.cellW)); }
    g.originY = 0; setMethod('manual'); apply();
  } });
  els.down = h('span', { class: 'mono' });
  els.lock = h('input', { type: 'checkbox', onchange: (e) => { locked = e.target.checked; if (locked) g.cellH = g.cellW; apply(); } });
  els.hRow = h('div', { class: 'row' }, h('span', { class: 'al-label' }, 'Height'), els.sizeH, h('span', { class: 'dim' }, 'px'));
  els.box = h('button', { class: 'btn toggle', onclick: () => setMode('box') }, svg(UI.box, 16), 'Box a square');
  els.drag = h('button', { class: 'btn toggle', onclick: () => setMode('drag') }, svg(UI.drag, 16), 'Drag grid');
  els.boxN = h('span', { class: 'mono' });
  els.hint = h('div', { class: 'al-hint' });
  els.opts = h('div', {}, optionChips());
  els.redetect = opts.detect && h('button', { class: 'btn small', onclick: redetect }, svg(UI.wand, 16), 'Auto-detect again');
  const unitSel = h('select', { onchange: (e) => { scale.unit = e.target.value; } },
    ['ft', 'm', 'yd', 'mi', 'km'].map((u) => h('option', { value: u, selected: u === scale.unit }, u)));
  const showChk = h('input', { type: 'checkbox', checked: showInGame, onchange: (e) => { showInGame = e.target.checked; } });

  const done = () => {
    close();
    opts.onDone({ ...g, method, confidence: conf ?? 1, visible: showInGame, opacity: opts.grid0?.opacity ?? 0.35, color: opts.grid0?.color || '#00e5ff' }, { ...scale });
  };
  const cancel = () => { close(); opts.onCancel?.(); };

  const panel = h('div', { class: 'align-panel panel' },
    h('div', { class: 'al-head' }, h('h2', {}, 'Line up the grid'), opts.grid0 || opts.onCancel ? iconBtn(UI.x, 'Cancel', cancel) : null),
    els.status,
    els.opts,
    h('div', { class: 'al-sec' },
      h('div', { class: 'al-label' }, 'Square size'),
      h('div', { class: 'row' },
        iconBtn(UI.minus, 'Smaller (Shift = bigger steps)', (e) => step(-1, e)), els.size, iconBtn(UI.plus, 'Bigger (Shift = bigger steps)', (e) => step(1, e)),
        h('span', { class: 'dim' }, 'px'),
        h('button', { class: 'btn small', title: 'Half size: the squares are twice too big', onclick: () => resize(0.5) }, '½'),
        h('button', { class: 'btn small', title: 'Double size: the squares are half too small', onclick: () => resize(2) }, '×2')),
      els.slider,
      h('div', { class: 'row' }, h('span', { class: 'al-label' }, 'Squares across'), els.across, h('span', { class: 'dim' }, 'down'), els.down),
      h('label', { class: 'check' }, els.lock, 'Keep squares square'),
      els.hRow),
    h('div', { class: 'al-sec' },
      h('div', { class: 'al-label' }, 'Position'),
      h('div', { class: 'row' },
        els.drag,
        h('div', { class: 'pad' },
          iconBtn(UI.arrowL, 'Left (Shift = fine)', (e) => nudge(-1, 0, e.shiftKey)), iconBtn(UI.arrowU, 'Up', (e) => nudge(0, -1, e.shiftKey)),
          iconBtn(UI.arrowD, 'Down', (e) => nudge(0, 1, e.shiftKey)), iconBtn(UI.arrowR, 'Right', (e) => nudge(1, 0, e.shiftKey)))),
      h('div', { class: 'row' },
        els.box, h('span', { class: 'dim' }, 'covering'),
        iconBtn(UI.minus, 'Fewer squares', () => { boxN = Math.max(1, boxN - 1); refresh(); }), els.boxN,
        iconBtn(UI.plus, 'More squares (more precise)', () => { boxN = Math.min(8, boxN + 1); refresh(); })),
      els.hint),
    h('div', { class: 'al-sec row wrap' },
      h('button', { class: 'btn small', onclick: checkCorners, title: 'Jump between the four corners. Misalignment is easiest to spot there.' }, svg(UI.corners, 16), 'Check corners'),
      els.redetect),
    h('div', { class: 'al-sec' },
      h('div', { class: 'row' }, h('span', { class: 'al-label' }, '1 square ='),
        h('input', { type: 'number', class: 'num', value: scale.perCell, min: '0.1', step: '0.5', onchange: (e) => { scale.perCell = +e.target.value || 5; } }), unitSel),
      h('label', { class: 'check' }, showChk, 'Show our grid lines in the game')),
    h('div', { class: 'al-foot' },
      opts.onCancel && h('button', { class: 'btn', onclick: cancel }, 'Cancel'),
      h('button', { class: 'btn primary', onclick: done }, 'Looks good', svg(UI.check, 18))),
  );
  host.replaceChildren(panel);

  // ---- canvas hooks (called by tools.js) ----
  tools.hooks.alignDown = (sx, sy, w) => {
    if (mode === 'box') return { k: 'box', sx, sy, x0: w.x, y0: w.y };
    if (mode === 'drag') return { k: 'gridDrag', sx, sy, ox: g.originX, oy: g.originY, wx: w.x, wy: w.y };
    return null;
  };
  tools.hooks.alignMove = (o, sx, sy, w) => {
    if (o.k === 'box') { view.local.box = { x0: o.x0, y0: o.y0, x1: w.x, y1: w.y, n: boxN }; view.dirty = true; }
    else if (o.k === 'gridDrag') { g.originX = o.ox + (w.x - o.wx); g.originY = o.oy + (w.y - o.wy); setMethod('manual'); apply(); }
  };
  tools.hooks.alignUp = (o) => {
    if (o.k !== 'box') return;
    const b = view.local.box;
    view.local.box = null; view.dirty = true;
    if (!b) return;
    const bw = Math.abs(b.x1 - b.x0), bh = Math.abs(b.y1 - b.y0);
    if (bw < 4 || bh < 4) return;
    if (locked) g.cellW = g.cellH = (bw + bh) / 2 / boxN;
    else { g.cellW = bw / boxN; g.cellH = bh / boxN; }
    g.originX = Math.min(b.x0, b.x1); g.originY = Math.min(b.y0, b.y1);
    setMethod('manual'); mode = null; apply();
  };
  tools.hooks.alignKey = (e) => {
    const map = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (map[e.key]) { e.preventDefault(); nudge(...map[e.key], e.shiftKey); }
    else if (e.key === 'Enter') done();
    else if (e.key === 'Escape' && (opts.grid0 || opts.onCancel)) cancel();
  };

  function close() {
    host.replaceChildren();
    document.body.classList.remove('aligning');
    view.mode = 'game'; view.local.box = null; view.alignGrid = null;
    view.insetRight = view.insetBottom = 0;
    view.cv.style.cursor = 'default';
    for (const k of ['alignDown', 'alignMove', 'alignUp', 'alignKey']) delete tools.hooks[k];
    view.dirty = true;
  }

  view.alignGrid = g;
  view.setMap(opts.url, true);
  view.fit();
  apply(false);
}
