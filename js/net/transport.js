/**
 * Wählt den Übertragungsweg. Das Spiel kennt nur diese Schnittstelle:
 *
 *   openHost(code)    → Promise<host>   host.onconnection = (conn) => {}, host.onstatus = (online) => {}, host.close()
 *   openClient(code)  → Promise<conn>
 *   conn.send(objekt), conn.onmessage = (objekt) => {}, conn.onclose = () => {}, conn.close()
 *
 * Fehler tragen ein Feld `reason`: 'code-taken' | 'not-found' | 'network' | 'timeout' | 'unsupported'.
 * Wer später z. B. auf Firebase wechseln will, schreibt eine Datei wie peer.js und trägt sie hier ein.
 */
export async function loadTransport() {
  const wanted = new URLSearchParams(location.search).get('net');
  // ?net=local verbindet nur Tabs im selben Browser, praktisch zum Testen ohne Internet.
  return wanted === 'local' ? import('./local.js') : import('./peer.js');
}

export function netError(reason, message = reason) {
  return Object.assign(new Error(message), { reason });
}
