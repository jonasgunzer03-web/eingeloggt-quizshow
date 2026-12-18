/** Die Handy-Seite der Verbindung. Verbindet sich nach Aussetzern von allein neu. */
const PING_MS = 3000;
const SILENCE_MS = 9000;
const RETRY_MS = [500, 1000, 2000, 3000, 5000];

export class PlayerClient {
  /**
   * onview(view): neuer Spielstand
   * onstatus(status, reason): 'connecting' | 'online' | 'reconnecting' | 'failed'
   */
  constructor({ openClient, code, token, name, onview, onstatus, retryMs = RETRY_MS }) {
    Object.assign(this, { openClient, code, token, name, onview, onstatus, retryMs });
    this.conn = null;
    this.attempt = 0;
    this.joinedOnce = false;
    this.stopped = false;
    this.pending = null; // abgeschickte, aber noch nicht bestätigte Antwort
    this.pinger = setInterval(() => this.#ping(), PING_MS);
    this.#connect();
  }

  answer(index, value) {
    this.pending = { index, value };
    this.conn?.send({ t: 'answer', index, value });
  }

  leave() {
    this.conn?.send({ t: 'leave' });
    this.stop();
  }

  stop() {
    this.stopped = true;
    clearInterval(this.pinger);
    clearTimeout(this.retryTimer);
    const conn = this.conn;
    this.conn = null;
    conn?.close();
  }

  /** Aufrufen, wenn das Handy aus dem Standby kommt. */
  wake() {
    if (this.stopped) return;
    if (!this.conn) { clearTimeout(this.retryTimer); this.#connect(); return; }
    this.conn.send({ t: 'ping' });
    const conn = this.conn;
    const asked = Date.now();
    setTimeout(() => { if (this.conn === conn && this.lastSeen < asked) this.#lost(conn); }, 2500);
  }

  async #connect() {
    if (this.connecting || this.stopped) return;
    this.connecting = true;
    this.onstatus(this.joinedOnce ? 'reconnecting' : 'connecting');
    try {
      const conn = await this.openClient(this.code);
      this.connecting = false;
      if (this.stopped) { conn.close(); return; }
      this.conn = conn;
      this.lastSeen = Date.now();
      conn.onmessage = (m) => this.#receive(conn, m);
      conn.onclose = () => this.#lost(conn);
      conn.send({ t: 'join', token: this.token, name: this.name });
    } catch (error) {
      this.connecting = false;
      if (this.stopped) return;
      if (!this.joinedOnce && (error.reason !== 'network' || this.attempt >= 2)) this.#fail(error.reason ?? 'network');
      else this.#retry();
    }
  }

  #receive(conn, m) {
    if (this.conn !== conn || !m) return;
    this.lastSeen = Date.now();
    if (m.t === 'state') {
      this.attempt = 0;
      this.joinedOnce = true;
      const { view } = m;
      if (this.pending) {
        const open = view.phase === 'question' || view.phase === 'locked';
        if (view.index !== this.pending.index || !open || 'myAnswer' in view) this.pending = null;
        else if (!this.resent) { this.resent = true; conn.send({ t: 'answer', ...this.pending }); }
      }
      this.onstatus('online');
      this.onview(view);
    } else if (['rejected', 'kicked', 'replaced', 'closed'].includes(m.t)) this.#fail(m.reason ?? m.t);
  }

  #ping() {
    if (!this.conn) return;
    if (Date.now() - this.lastSeen > SILENCE_MS) this.#lost(this.conn);
    else this.conn.send({ t: 'ping' });
  }

  #lost(conn) {
    if (this.conn !== conn || this.stopped) return;
    this.conn = null;
    this.resent = false;
    conn.close();
    this.onstatus('reconnecting');
    this.#retry();
  }

  #retry() {
    const wait = this.retryMs[Math.min(this.attempt, this.retryMs.length - 1)];
    this.attempt += 1;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.#connect(), wait);
  }

  #fail(reason) { this.stop(); this.onstatus('failed', reason); }
}
