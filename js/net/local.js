/** Verbindung zwischen Tabs desselben Browsers. Nur zum Testen. */
import { randomId } from '../core/quiz.js';
import { netError } from './transport.js';

const open = (code) => new BroadcastChannel(`eingeloggt-${code}`);

function makeConn(channel, id, side, onClosed) {
  const conn = {
    onmessage: null, onclose: null, closed: false,
    send(data) { if (!conn.closed) channel.postMessage({ id, from: side, data }); },
    close() { if (conn.closed) return; channel.postMessage({ id, from: side, bye: true }); conn.drop(); },
    drop() { if (conn.closed) return; conn.closed = true; onClosed?.(); conn.onclose?.(); },
  };
  return conn;
}

export async function openHost(code) {
  const channel = open(code);
  const conns = new Map();
  const host = {
    onconnection: null, onstatus: null,
    close() { [...conns.values()].forEach((c) => c.close()); channel.close(); },
  };
  channel.onmessage = ({ data: m }) => {
    if (m.from !== 'client') return;
    if (m.hello) {
      const conn = makeConn(channel, m.id, 'host', () => conns.delete(m.id));
      conns.set(m.id, conn);
      channel.postMessage({ id: m.id, from: 'host', hello: true });
      host.onconnection?.(conn);
    } else if (m.bye) conns.get(m.id)?.drop();
    else conns.get(m.id)?.onmessage?.(m.data);
  };
  return host;
}

export function openClient(code) {
  return new Promise((resolve, reject) => {
    const channel = open(code);
    const id = randomId();
    const conn = makeConn(channel, id, 'client', () => channel.close());
    const timer = setTimeout(() => { channel.close(); reject(netError('not-found')); }, 600);
    channel.onmessage = ({ data: m }) => {
      if (m.from !== 'host' || m.id !== id) return;
      if (m.hello) { clearTimeout(timer); resolve(conn); } else if (m.bye) conn.drop();
      else conn.onmessage?.(m.data);
    };
    channel.postMessage({ id, from: 'client', hello: true });
  });
}
