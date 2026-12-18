import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

test('Doppelt gemeldete PeerJS-Verbindung zählt nur einmal', async () => {
  let peer;
  globalThis.Peer = class extends EventEmitter {
    constructor() { super(); peer = this; setTimeout(() => this.emit('open'), 0); }
    destroy() {}
  };
  const { openHost } = await import('../js/net/peer.js');
  const host = await openHost('ABCD');
  const conns = [];
  host.onconnection = (conn) => conns.push(conn);
  const dc = Object.assign(new EventEmitter(), { open: true, send() {}, close() {} });
  peer.emit('connection', dc);
  dc.emit('open');
  dc.emit('open');
  assert.equal(conns.length, 1);
  host.close();
});
