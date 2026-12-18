/**
 * Direktverbindung über WebRTC (PeerJS). Der öffentliche PeerJS-Dienst vermittelt nur den
 * Kontakt, die Spieldaten laufen danach verschlüsselt zwischen Host und Handy.
 */
import { PEER_OPTIONS } from '../config.js';
import { netError } from './transport.js';

const PREFIX = 'eingeloggt-quizshow-v1-';
const CLIENT_TIMEOUT = 15000;
const HOST_TIMEOUT = 15000;

let loading = null;
function loadPeerJs() {
  if (globalThis.Peer) return Promise.resolve(globalThis.Peer);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('../../vendor/peerjs.min.js', import.meta.url);
    script.onload = () => resolve(window.Peer);
    script.onerror = () => { loading = null; reject(netError('network')); };
    document.head.append(script);
  });
  return loading;
}

const REASONS = {
  'unavailable-id': 'code-taken', 'peer-unavailable': 'not-found', 'browser-incompatible': 'unsupported',
};
const toError = (e) => netError(REASONS[e.type] ?? 'network', e.message);

function wrap(dc) {
  const conn = {
    onmessage: null, onclose: null, closed: false,
    send(data) { if (!conn.closed && dc.open) dc.send(data); },
    close() { drop(); setTimeout(() => dc.close(), 150); }, // kurz warten, damit die letzte Nachricht noch rausgeht
  };
  function drop() { if (conn.closed) return; conn.closed = true; conn.onclose?.(); }
  dc.on('data', (data) => { if (!conn.closed) conn.onmessage?.(data); });
  dc.on('close', drop);
  dc.on('error', drop);
  return conn;
}

export async function openHost(code) {
  const Peer = await loadPeerJs();
  return new Promise((resolve, reject) => {
    const peer = new Peer(PREFIX + code, PEER_OPTIONS);
    let closed = false;
    let ready = false;
    const host = {
      onconnection: null, onstatus: null,
      close() { closed = true; peer.destroy(); },
    };
    const timer = setTimeout(() => { if (!ready) { host.close(); reject(netError('timeout')); } }, HOST_TIMEOUT);

    peer.on('open', () => {
      clearTimeout(timer);
      if (ready) host.onstatus?.(true);
      else { ready = true; resolve(host); }
    });
    // once: PeerJS meldet 'open' für dieselbe Verbindung manchmal doppelt. Der Spieler
    // würde sonst zweimal angemeldet und als vermeintlicher zweiter Tab abgewiesen.
    peer.on('connection', (dc) => dc.once('open', () => host.onconnection?.(wrap(dc))));
    // Verliert der Host nur den Vermittler, laufen bestehende Verbindungen weiter.
    // Neue Spieler brauchen ihn aber, deshalb immer wieder anmelden.
    peer.on('disconnected', () => {
      if (closed || !ready) return;
      host.onstatus?.(false);
      setTimeout(() => { if (!closed && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 2000);
    });
    peer.on('error', (e) => {
      if (ready) return;
      clearTimeout(timer);
      host.close();
      reject(toError(e));
    });
  });
}

export async function openClient(code) {
  const Peer = await loadPeerJs();
  return new Promise((resolve, reject) => {
    const peer = new Peer(PEER_OPTIONS);
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      peer.destroy();
      reject(error);
    };
    const timer = setTimeout(() => fail(netError('timeout')), CLIENT_TIMEOUT);
    peer.on('error', (e) => fail(toError(e)));
    peer.on('open', () => {
      const dc = peer.connect(PREFIX + code, { reliable: true });
      dc.on('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const conn = wrap(dc);
        const close = conn.close;
        conn.close = () => { close(); setTimeout(() => peer.destroy(), 400); };
        resolve(conn);
      });
      dc.on('error', () => fail(netError('network')));
    });
  });
}
