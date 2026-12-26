// "Update to latest version" for the GM. The website reloads with fresh files;
// a downloaded copy asks its launcher to install the newest release first.
import { VERSION } from './version.js';
import { net } from './net.js';
import { saveNow } from './persist.js';

const LATEST = 'https://api.github.com/repos/Xenowhiff/InstantMap/releases/latest';
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
const RESUME = 'im:resume';

const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

/** Re-download every file of the app past the browser cache, so a reload can't mix old and new ones. */
async function freshFiles() {
  const seen = new Set();
  const get = async (url) => {
    if (seen.has(url)) return;
    seen.add(url);
    const r = await fetch(url, { cache: 'reload' });
    if (!r.ok) throw new Error(`${r.status} for ${url}`);
    if (url.endsWith('.css')) return;
    const refs = (await r.text()).matchAll(/['"]((?:\.{1,2}\/|js\/|css\/)[\w./-]+\.(?:js|css))['"]/g);
    await Promise.all([...refs].map((m) => get(new URL(m[1], url).href)));
  };
  await get(location.origin + location.pathname);
}

/** Players: the GM updated, so get the same version. They rejoin by themselves. */
export async function refreshPage() {
  try { await freshFiles(); } catch (e) { console.warn('[update]', e); }
  location.reload();
}

/** GM: returns a message if there was nothing to do, throws if it failed, otherwise reloads into the same game. */
export async function updateApp() {
  if (local) {
    if (!VERSION) return 'This is the development copy, so there is nothing to update';
    const r = await fetch(LATEST, { cache: 'no-store' });
    if (!r.ok) throw new Error('GitHub did not answer. Try again in a few minutes.');
    const latest = (await r.json()).tag_name.replace(/^v/, '');
    if (!newer(latest, VERSION)) return `You have the latest version (${VERSION})`;
    const u = await fetch('update', { method: 'POST', headers: { 'X-InstantMap': '1' } });
    if (!u.ok) throw new Error(await u.text());
  } else await freshFiles();
  await saveNow();
  sessionStorage.setItem(RESUME, '1');
  net.tellUpdate();
  setTimeout(() => location.reload(), 400); // let the message reach the players
  return null;
}

/** True once, right after an update: go straight back into the game. */
export function justUpdated() {
  const yes = sessionStorage.getItem(RESUME) === '1';
  sessionStorage.removeItem(RESUME);
  return yes;
}
