// Peer-to-peer networking (PeerJS). The GM's browser is the host and the source of truth.
import { store, applyOp, allowed, targetsOf, normalize } from './state.js';
import { uid } from './util.js';
import { arrival } from './scenes.js';
import { tokenVisible, visionOn, eyes, canSee, collides, route } from './walls/geom.js';

const PREFIX = 'instantmap-';
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] };

const SHARED_OPS = ['setPlayer', 'removePlayer', 'setSettings']; // the same in every scene
/** GM: is the scene on screen the one the players are in? What happens in the others stays in this browser. */
const onAir = () => store.s === store.live;

export const net = {
  role: null, peer: null, conns: new Set(), host: null,
  onEph: null, onStatus: null, onWelcome: null, onKicked: null, onScene: null,
  status: 'offline',
  local(op, d) {
    if (this.role === 'gm') { if (onAir() || SHARED_OPS.includes(op)) broadcast(op, d, 'gm'); }
    else if (this.host?.open) this.host.send({ t: 'intent', op, d, scene: store.s.sceneId });
  },
  eph(e) {
    if (this.role === 'gm') { if (onAir()) for (const c of this.conns) if (c.open && mayShow(c, e)) c.send({ t: 'eph', e, from: 'gm' }); }
    else if (this.host?.open) this.host.send({ t: 'eph', e, scene: store.s?.sceneId });
  },
  playerCount() { return [...this.conns].filter((c) => c.open && c.playerId).length; },
  /** GM: push the full state to everyone (after loading a save or moving to another scene). */
  syncAll() { for (const c of this.conns) if (c.open) sendState(c, { t: 'sync' }); },
  /** GM: ask players to reload into the version the GM just updated to. */
  tellUpdate() { for (const c of this.conns) if (c.open) c.send({ t: 'update' }); },
  kick(pid) {
    for (const c of this.conns) if (c.playerId === pid) { c.send({ t: 'kicked' }); setTimeout(() => c.close(), 300); }
    store.act('removePlayer', { id: pid }, { undo: false });
  },
};
store.net = net;

function setStatus(s) { net.status = s; net.onStatus?.(s); }

/** State as one player may see it: hidden and out-of-sight tokens (with their target lines) and hidden props stripped. */
function publicState(pid) {
  const s = JSON.parse(JSON.stringify(store.live));
  delete s.sceneName; delete s.start; delete s.party; // the GM's own notes
  for (const id of Object.keys(s.tokens)) if (!tokenVisible(store.live, pid, s.tokens[id])) applyOp(s, 'removeToken', { id });
  for (const id of Object.keys(s.props)) if (s.props[id].hidden) delete s.props[id];
  return normalize(s); // drops the images of hidden props
}

function sendState(conn, msg) {
  const state = publicState(conn.playerId);
  conn.known = new Set(Object.keys(state.tokens)); // units this player has been told about
  conn.assets = new Set(Object.keys(state.assets)); // prop images this player already has
  conn.send({ ...msg, state });
}

/** Don't show a player a drag of a unit they can't see, or through places they can't see. */
function mayShow(c, e) {
  if (e.k !== 'drag') return true;
  if (!c.known?.has(e.id)) return false;
  const s = store.live;
  return !visionOn(s) || s.tokens[e.id]?.owner === c.playerId || eyes(s, c.playerId).some((p) => canSee(s, p, e));
}

const TOKEN_OPS = ['addToken', 'updateToken', 'removeToken'];
const SIGHT_OPS = [...TOKEN_OPS, 'setMap', 'setGrid', 'editWalls', 'setSettings'];
/**
 * Translate an op for one player, so hidden or out-of-sight tokens and hidden props never leave the GM's browser.
 * Runs after the op was applied. A unit coming into view is sent whole, one going out of view is removed.
 */
function forPlayer(c, op, d) {
  const s = store.live, out = [], known = c.known, id = d.id ?? d.token?.id;
  const sees = new Map(), from = visionOn(s) ? eyes(s, c.playerId) : null;
  const see = (t) => { if (!sees.has(t.id)) sees.set(t.id, tokenVisible(s, c.playerId, t, from)); return sees.get(t.id); };
  if (op === 'removeToken') { if (known.delete(id)) out.push([op, d]); }
  else if (op === 'updateToken') { if (known.has(id) && s.tokens[id] && see(s.tokens[id])) out.push([op, d]); }
  else if (op === 'setTarget' || op === 'removeTarget') {
    if (known.has(d.from)) out.push(op === 'removeTarget' || known.has(d.to) ? [op, d] : ['removeTarget', { from: d.from }]); // players only see the old line go
  } else if (op !== 'addToken') out.push(...forPlayers(op, d));
  if (!SIGHT_OPS.includes(op)) return out;
  for (const k of known) if (!s.tokens[k]) known.delete(k);
  for (const t of Object.values(s.tokens)) {
    if (see(t) === known.has(t.id)) continue;
    if (known.delete(t.id)) { out.push(['removeToken', { id: t.id }, true]); continue; }
    known.add(t.id);
    out.push(['addToken', { token: t }, true]);
    for (const [a, b] of targetsOf(s, t.id)) if (known.has(a) && known.has(b)) out.push(['setTarget', { from: a, to: b }, true]);
  }
  return out;
}

/** The part that is the same for every player: hidden props. */
function forPlayers(op, d) {
  if (op === 'addAsset') return []; // sent along with the first visible prop that uses it
  if (op === 'addProp') return d.prop.hidden ? [] : [[op, d]];
  if (op === 'updateProp') {
    const p = store.live.props[d.id];
    if (!p) return [[op, d]];
    if (d.patch.hidden === true) return [['removeProp', { id: d.id }]];
    if (d.patch.hidden === false) return [['addProp', { prop: p }]];
    return p.hidden ? [] : [[op, d]];
  }
  return [[op, d]];
}

function broadcast(op, d, by) {
  for (const c of net.conns) {
    if (!c.open || !c.playerId || !c.known) continue;
    for (const [o, dd, own] of forPlayer(c, op, d)) { // own: a result of the op, so its author needs it too
      if (o === 'setMap') c.assets = new Set();
      if (o === 'addProp' && !c.assets.has(dd.prop.asset)) {
        const id = dd.prop.asset;
        c.assets.add(id);
        c.send({ t: 'patch', op: 'addAsset', d: { id, asset: store.live.assets[id] }, by });
      }
      c.send({ t: 'patch', op: o, d: dd, by: own ? 'gm' : by });
    }
  }
}

/** PeerJS can miss a lost connection (host tab closed, laptop asleep), so close it when the browser gives up on it. */
function closeWhenLost(conn) {
  const pc = conn.peerConnection;
  pc?.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed') conn.close(); });
}

// ---------------- GM ----------------
export function hostGame(roomId) {
  net.role = 'gm';
  let tries = 0;
  const start = () => {
    setStatus('starting');
    const peer = new Peer(PREFIX + roomId, { config: ICE });
    net.peer = peer;
    peer.on('open', () => { tries = 0; setStatus('live'); });
    peer.on('connection', (conn) => {
      conn.on('open', () => closeWhenLost(conn));
      conn.on('data', (msg) => gmReceive(conn, msg));
      conn.on('close', () => gmClosed(conn));
      conn.on('error', () => gmClosed(conn));
    });
    peer.on('disconnected', () => {
      setStatus('reconnecting');
      setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 2000);
    });
    peer.on('error', (err) => {
      console.warn('[net]', err.type, err);
      if (err.type === 'unavailable-id' && tries++ < 20) { // old tab still holds the room id: wait for it
        setStatus('claiming');
        peer.destroy(); setTimeout(start, 2500);
      } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
        setStatus('reconnecting');
        setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 3000);
      }
    });
  };
  start();
}

function gmClosed(conn) {
  if (!net.conns.delete(conn)) return;
  const pid = conn.playerId, p = pid && store.s.players[pid];
  if (p && ![...net.conns].some((c) => c.playerId === pid)) {
    store.act('setPlayer', { id: pid, player: { ...p, online: false } }, { undo: false });
  }
}

/** Change the scene the players are in, whatever the GM is looking at. */
function applyLive(op, d, by) {
  applyOp(store.live, op, d);
  broadcast(op, d, by);
  store.emit(op, d, store.live);
}

/** Players can't move a unit through walls, whatever their browser says. */
function walkable(op, d) {
  const s = store.live;
  if (op !== 'updateToken' || !('col' in d.patch || 'row' in d.patch) || !collides(s)) return true;
  const t = s.tokens[d.id];
  return !!route(s, t, d.patch.col ?? t.col, d.patch.row ?? t.row);
}

function gmReceive(conn, msg) {
  if (!store.s) return;
  const s = store.live, stale = msg.scene && msg.scene !== s.sceneId; // sent just before they were moved to another scene
  switch (msg.t) {
    case 'hello': {
      const { playerId: pid, name, color, image } = msg;
      if (!pid) return;
      for (const c of net.conns) if (c !== conn && c.playerId === pid) { c.playerId = null; c.close(); }
      conn.playerId = pid;
      const p = s.players[pid];
      let tok = p && s.tokens[p.tokenId];
      if (!tok) {
        tok = {
          id: uid(), name: name || 'Player', ...arrival(s), size: 1, color: color || '#00e5ff', icon: null,
          image: image || null, kind: 'pc', owner: pid, controllers: [], hp: null, status: [], hidden: false,
        };
        applyLive('addToken', { token: tok }, 'gm');
      }
      store.act('setPlayer', { id: pid, player: { name: name || p?.name || 'Player', color: color || p?.color, tokenId: tok.id, online: true } }, { undo: false });
      net.conns.add(conn);
      sendState(conn, { t: 'welcome', you: pid });
      break;
    }
    case 'intent': {
      const pid = conn.playerId;
      if (pid && !stale && allowed(s, pid, msg.op, msg.d) && walkable(msg.op, msg.d)) applyLive(msg.op, msg.d, pid);
      else if (pid) sendState(conn, { t: 'sync' });
      break;
    }
    case 'eph': {
      if (!conn.playerId || stale) return;
      for (const c of net.conns) if (c !== conn && c.open && mayShow(c, msg.e)) c.send({ t: 'eph', e: msg.e, from: conn.playerId });
      if (onAir()) net.onEph?.(msg.e, conn.playerId);
      break;
    }
  }
}

// ---------------- Player ----------------
export function joinGame(roomId, hello) {
  net.role = 'player';
  setStatus('connecting');
  const peer = new Peer({ config: ICE });
  net.peer = peer;
  let timer = null, gotWelcome = false;
  const retry = (ms = 3000) => { clearTimeout(timer); timer = setTimeout(connect, ms); };
  function connect() {
    if (peer.destroyed || net.kicked) return;
    if (peer.disconnected) { peer.reconnect(); retry(); return; }
    net.host?.close();
    const conn = peer.connect(PREFIX + roomId, { reliable: true });
    net.host = conn;
    conn.on('open', () => { closeWhenLost(conn); conn.send({ t: 'hello', ...hello() }); });
    conn.on('data', (msg) => {
      switch (msg.t) {
        case 'welcome':
          store.me = msg.you; store.set(msg.state); setStatus('connected');
          gotWelcome = true; net.onWelcome?.();
          break;
        case 'sync': if (store.sync(msg.state)) net.onScene?.(); break;
        case 'patch': if (store.s && msg.by !== store.me) store.remote(msg.op, msg.d); break;
        case 'eph': net.onEph?.(msg.e, msg.from); break;
        case 'update': net.onUpdate?.(); break;
        case 'kicked': net.kicked = true; net.onKicked?.(); break;
      }
    });
    conn.on('close', () => { if (net.host === conn) { setStatus(gotWelcome ? 'reconnecting' : 'waiting'); retry(); } });
    conn.on('error', () => { if (net.host === conn) retry(); });
  }
  peer.on('open', connect);
  peer.on('error', (e) => {
    if (e.type === 'peer-unavailable') { setStatus(gotWelcome ? 'reconnecting' : 'waiting'); retry(); }
    else { console.warn('[net]', e.type, e); retry(4000); }
  });
  peer.on('disconnected', () => setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 2000));
}
