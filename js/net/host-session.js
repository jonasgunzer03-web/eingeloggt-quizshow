/** Verbindet den Spielstand mit den Handys: Anmeldung, Antworten, Verbindungsüberwachung. */
const SILENCE_MS = 10000; // So lange darf ein Handy stumm sein, bevor es als getrennt gilt

export class HostSession {
  /** onchange: wird nach jeder Änderung aufgerufen, die den Bildschirm betreffen kann. */
  constructor({ game, host, onchange = () => {}, silenceMs = SILENCE_MS, tickMs = 200 }) {
    Object.assign(this, { game, host, onchange, silenceMs });
    this.links = new Map(); // token → { conn, lastSeen, lastView }
    host.onconnection = (conn) => this.#accept(conn);
    this.timer = setInterval(() => this.#tick(), tickMs);
  }

  advance() {
    const moved = this.game.advance();
    if (moved) this.changed();
    return moved;
  }

  loadQuiz(quiz) { this.game.loadQuiz(quiz); this.changed(); }

  kick(token) {
    this.links.get(token)?.conn.send({ t: 'kicked' });
    this.links.get(token)?.conn.close();
    this.links.delete(token);
    this.game.remove(token);
    this.changed();
  }

  close() {
    clearInterval(this.timer);
    for (const { conn } of this.links.values()) { conn.send({ t: 'closed' }); conn.close(); }
    this.links.clear();
    setTimeout(() => this.host.close(), 400);
  }

  changed() {
    for (const token of this.links.keys()) this.#sendView(token);
    this.onchange();
  }

  #accept(conn) {
    let token = null;
    conn.onmessage = (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'join' && token === null) {
        const result = this.game.join({ token: m.token, name: m.name });
        if (!result.ok) { conn.send({ t: 'rejected', reason: result.reason }); conn.close(); return; }
        token = m.token;
        const old = this.links.get(token);
        this.links.set(token, { conn, lastSeen: Date.now(), lastView: null });
        if (old) { old.conn.send({ t: 'replaced' }); old.conn.close(); }
        this.changed();
        return;
      }
      const link = this.links.get(token);
      if (!link || link.conn !== conn) return;
      link.lastSeen = Date.now();
      if (!this.game.players.get(token).connected) { this.game.setConnected(token, true); link.lastView = null; this.changed(); }
      if (m.t === 'ping') conn.send({ t: 'pong' });
      else if (m.t === 'answer') {
        this.game.answer(token, m.index, m.value);
        link.lastView = null; // immer bestätigen, auch wenn die Antwort zu spät kam
        this.changed();
      } else if (m.t === 'leave') {
        this.links.delete(token);
        this.game.remove(token);
        this.changed();
      }
    };
    conn.onclose = () => {
      if (this.links.get(token)?.conn !== conn) return;
      this.links.delete(token);
      this.game.setConnected(token, false);
      this.changed();
    };
  }

  #tick() {
    let dirty = this.game.tick();
    for (const [token, link] of this.links) {
      const player = this.game.players.get(token);
      if (player.connected && Date.now() - link.lastSeen > this.silenceMs) {
        this.game.setConnected(token, false);
        dirty = true;
      }
    }
    if (dirty) this.changed();
  }

  #sendView(token) {
    const link = this.links.get(token);
    const view = this.game.viewFor(token);
    if (!view) return;
    const key = JSON.stringify({ ...view, remainingMs: 0 });
    if (key === link.lastView) return;
    link.lastView = key;
    link.conn.send({ t: 'state', view });
  }
}
