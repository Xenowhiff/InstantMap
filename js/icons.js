// Inline SVG icon paths (24x24, stroked). Used by the DOM UI and drawn on canvas for tokens.

export const UI = {
  move: 'M12 2v20M2 12h20M12 2 9 5M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3',
  draw: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3',
  aoe: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 12h.01',
  aim: 'M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0M12 2v6M12 16v6M2 12h6M16 12h6',
  ping: 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 10h.01',
  erase: 'M7 20h13M4.5 14.5l9-9 6 6-8.5 8.5H8.5zM9 10l6 6',
  undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  redo: 'M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7',
  menu: 'M4 6h16M4 12h16M4 18h16',
  circle: 'M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0',
  cone: 'M3 12 20 4v16z',
  line: 'M3 15h18v-6H3z',
  square: 'M5 5h14v14H5z',
  upload: 'M12 16V4M7 9l5-5 5 5M4 16v4h16v-4',
  grid: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18',
  link: 'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1',
  save: 'M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7',
  folder: 'M3 6h6l2 2h10v11H3z',
  x: 'M6 6l12 12M18 6 6 18',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 3a4 4 0 0 1 0 8M22 21c0-3-2-5-4-6',
  token: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  prop: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5l9 4.5 9-4.5M12 12v9',
  scenes: 'M7 3h14v11H7zM17 14v4H3V7h4',
  flag: 'M5 21V4M5 4h13l-3 4 3 4H5',
  wall: 'M3 5h18v14H3zM3 9.7h18M3 14.3h18M9 5v4.7M15 9.7v4.6M9 14.3V19',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
  game: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  eyeOff: 'M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3 3.6M6.5 7.5A17 17 0 0 0 2.5 12S6 18 12 18a9.6 9.6 0 0 0 4-.9',
  target: 'M12 2v5M12 17v5M2 12h5M17 12h5',
  drag: 'M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20',
  box: 'M4 4h4M4 4v4M20 4h-4M20 4v4M4 20h4M4 20v-4M20 20h-4M20 20v-4',
  corners: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  arrowL: 'M15 6l-6 6 6 6', arrowR: 'M9 6l6 6-6 6', arrowU: 'M6 15l6-6 6 6', arrowD: 'M6 9l6 6 6-6',
  minus: 'M5 12h14', plus: 'M12 5v14M5 12h14',
  check: 'M5 12l5 5L20 7',
  wand: 'M15 4V2M15 10V8M11 6h2M17 6h2M13 13 3 21M18.5 12.5l1.5 1.5M12 3l1.5 1.5',
};

/** Built-in token icons (cyberpunk flavored). [id, label, path] */
export const TOKEN_ICONS = [
  ['gunner', 'Gunner', 'M3 8h15l2 2v2h-8l-1 2H9l-1 5H4l1-6H3zM14 12v2'],
  ['blade', 'Blade', 'M5 19l3-3M8 16 19 5l1-1-1 4L9 18zM6 14l4 4'],
  ['netrunner', 'Netrunner', 'M7 7h10v10H7zM10 10h4v4h-4zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4'],
  ['drone', 'Drone', 'M9 11h6v3H9zM12 11V9M3 7h6M15 7h6M6 7v3l3 1M18 7v3l-3 1M10 14l-1 3M14 14l1 3'],
  ['cyborg', 'Cyborg', 'M6 7h12v11H6zM12 3v4M9 11h.01M15 11h.01M9 15h6M3 10v5M21 10v5'],
  ['ganger', 'Ganger', 'M5 11a7 7 0 0 1 14 0v3l-2 1v4h-2v-2h-2v2h-2v-2H9v2H7v-4l-2-1zM9 11h.01M15 11h.01'],
  ['corpo', 'Corpo', 'M4 8h16v11H4zM9 8V5h6v3M4 13h16M11 13v2h2v-2'],
  ['cop', 'Cop', 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM12 8.5l1 2.2 2.3.3-1.7 1.6.4 2.4-2-1.2-2 1.2.4-2.4L8.7 11l2.3-.3z'],
  ['turret', 'Turret', 'M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0M12 2v5M12 17v5M2 12h5M17 12h5'],
  ['vehicle', 'Vehicle', 'M3 16v-4l2-5h14l2 5v4zM5 16v2h3v-2M16 16v2h3v-2M7 13h.01M17 13h.01M4.5 12h15'],
  ['civilian', 'Civilian', 'M9 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M6 20c0-4 3-6 6-6s6 2 6 6'],
  ['boss', 'Boss', 'M4 18h16M4 18 3 8l5 4 4-7 4 7 5-4-1 10'],
  ['beast', 'Beast', 'M8 6a1.6 1.6 0 1 0 .01 0M16 6a1.6 1.6 0 1 0 .01 0M4.5 10.5a1.6 1.6 0 1 0 .01 0M19.5 10.5a1.6 1.6 0 1 0 .01 0M12 12c-3 0-5 3-5 5 0 2 2 3 5 3s5-1 5-3c0-2-2-5-5-5z'],
  ['objective', 'Objective', 'M12 3l9 9-9 9-9-9zM12 9v4M12 16h.01'],
];

export const STATUSES = [
  ['down', '💀', 'Down'], ['prone', '⤵️', 'Prone'], ['stunned', '💫', 'Stunned'], ['bleeding', '🩸', 'Bleeding'],
  ['burning', '🔥', 'Burning'], ['poisoned', '☠️', 'Poisoned'], ['grappled', '🤼', 'Grappled'], ['blinded', '🙈', 'Blinded'],
  ['marked', '🎯', 'Marked'], ['shielded', '🛡️', 'Shielded'], ['hacked', '📡', 'Hacked'], ['cloaked', '👻', 'Cloaked'],
];
export const STATUS_EMOJI = Object.fromEntries(STATUSES.map(([k, e]) => [k, e]));

const pathCache = new Map();
export function iconPath(id) {
  if (!pathCache.has(id)) {
    const d = TOKEN_ICONS.find((i) => i[0] === id)?.[2];
    pathCache.set(id, d ? new Path2D(d) : null);
  }
  return pathCache.get(id);
}

export function svg(d, size = 20) {
  const s = document.createElement('span');
  s.className = 'ico';
  s.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  return s;
}
