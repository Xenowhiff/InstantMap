// Peer-to-peer networking (PeerJS). The GM's browser is the host and the source of truth.
import { store, applyOp, allowed, freeCellNear, targetsOf, normalize } from './state.js';
import { uid } from './util.js';

const PREFIX = 'instantmap-';
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] };

export const net = {
  role: null, peer: null, conns: new Set(), host: null,
  onEph: null, onStatus: null, onWelcome: null, onKicked: null,
  status: 'offline',
  local(op, d) {
    if (this.role === 'gm') broadcast(op, d, 'gm');
    else if (this.host?.open) this.host.send({ t: 'intent', op, d });
  },
  eph(e) {
    if (this.role === 'gm') { for (const c of this.conns) if (c.open) c.send({ t: 'eph', e, from: 'gm' }); }
    else if (this.host?.open) this.host.send({ t: 'eph', e });
  },
  playerCount() { return [...this.conns].filter((c) => c.open && c.playerId).length; },
  /** GM: push the full state to everyone (after loading a save). */
  syncAll() { for (const c of this.conns) if (c.open) sendState(c, { t: 'sync' }); },
  kick(pid) {
    for (const c of this.conns) if (c.playerId === pid) { c.send({ t: 'kicked' }); setTimeout(() => c.close(), 300); }
    store.act('removePlayer', { id: pid }, { undo: false });
  },
};
store.net = net;

function setStatus(s) { net.status = s; net.onStatus?.(s); }

/** State as players may see it: hidden tokens (with their target lines) and hidden props stripped. */
function publicState() {
  const s = JSON.parse(JSON.stringify(store.s));
  for (const id of Object.keys(s.tokens)) if (s.tokens[id].hidden) applyOp(s, 'removeToken', { id });
  for (const id of Object.keys(s.props)) if (s.props[id].hidden) delete s.props[id];
  return normalize(s); // drops the images of hidden props
}

function sendState(conn, msg) {
  const state = publicState();
  conn.assets = new Set(Object.keys(state.assets)); // prop images this player already has
  conn.send({ ...msg, state });
}

/** Translate an op for players, so hidden tokens and props never leave the GM's browser. */
function forPlayers(op, d) {
  if (op === 'addToken') return d.token.hidden ? [] : [[op, d]];
  if (op === 'updateToken') {
    const t = store.s.tokens[d.id];
    if (!t) return [[op, d]];
    if (d.patch.hidden === true) return [['removeToken', { id: d.id }]];
    if (d.patch.hidden === false) {
      const seen = targetsOf(store.s, d.id).filter((ids) => ids.every((id) => !store.s.tokens[id]?.hidden));
      return [['addToken', { token: t }], ...seen.map(([from, to]) => ['setTarget', { from, to }])];
    }
    return t.hidden ? [] : [[op, d]];
  }
  if (op === 'addAsset') return []; // sent along with the first visible prop that uses it
  if (op === 'addProp') return d.prop.hidden ? [] : [[op, d]];
  if (op === 'updateProp') {
    const p = store.s.props[d.id];
    if (!p) return [[op, d]];
    if (d.patch.hidden === true) return [['removeProp', { id: d.id }]];
    if (d.patch.hidden === false) return [['addProp', { prop: p }]];
    return p.hidden ? [] : [[op, d]];
  }
  if (op === 'setTarget' || op === 'removeTarget') {
    if (store.s.tokens[d.from]?.hidden) return [];
    if (store.s.tokens[d.to]?.hidden) return [['removeTarget', { from: d.from }]]; // players only see the old line go
  }
  return [[op, d]];
}

function broadcast(op, d, by) {
  for (const [o, dd] of forPlayers(op, d)) {
    for (const c of net.conns) {
      if (!c.open || !c.playerId) continue;
      if (o === 'setMap') c.assets = new Set();
      if (o === 'addProp' && !c.assets.has(dd.prop.asset)) {
        const id = dd.prop.asset;
        c.assets.add(id);
        c.send({ t: 'patch', op: 'addAsset', d: { id, asset: store.s.assets[id] }, by });
      }
      c.send({ t: 'patch', op: o, d: dd, by });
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

function freeCell() {
  const m = store.s.map, g = m.grid;
  return freeCellNear(store.s, Math.floor((m.imgW / 2 - g.originX) / g.cellW), Math.floor((m.imgH / 2 - g.originY) / g.cellH));
}

function gmReceive(conn, msg) {
  if (!store.s) return;
  switch (msg.t) {
    case 'hello': {
      const { playerId: pid, name, color, image } = msg;
      if (!pid) return;
      for (const c of net.conns) if (c !== conn && c.playerId === pid) { c.playerId = null; c.close(); }
      conn.playerId = pid;
      const p = store.s.players[pid];
      let tok = p && store.s.tokens[p.tokenId];
      if (!tok) {
        tok = {
          id: uid(), name: name || 'Player', ...freeCell(), size: 1, color: color || '#00e5ff', icon: null,
          image: image || null, kind: 'pc', owner: pid, controllers: [], hp: null, status: [], hidden: false,
        };
        store.act('addToken', { token: tok }, { undo: false });
      }
      store.act('setPlayer', { id: pid, player: { name: name || p?.name || 'Player', color: color || p?.color, tokenId: tok.id, online: true } }, { undo: false });
      net.conns.add(conn);
      sendState(conn, { t: 'welcome', you: pid });
      break;
    }
    case 'intent': {
      const pid = conn.playerId;
      if (pid && allowed(store.s, pid, msg.op, msg.d)) {
        applyOp(store.s, msg.op, msg.d);
        broadcast(msg.op, msg.d, pid);
        store.emit(msg.op, msg.d);
      } else if (pid) sendState(conn, { t: 'sync' });
      break;
    }
    case 'eph': {
      if (!conn.playerId) return;
      for (const c of net.conns) if (c !== conn && c.open) c.send({ t: 'eph', e: msg.e, from: conn.playerId });
      net.onEph?.(msg.e, conn.playerId);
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
        case 'sync': store.s = normalize(msg.state); store.emit('reset'); break;
        case 'patch': if (store.s && msg.by !== store.me) store.remote(msg.op, msg.d); break;
        case 'eph': net.onEph?.(msg.e, msg.from); break;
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
