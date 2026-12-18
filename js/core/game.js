/**
 * Der komplette Spielstand. Läuft nur beim Host, kennt weder Bildschirm noch Netzwerk.
 *
 * Phasen: lobby → intro → question → locked → reveal → scores → intro → … → reveal → final
 *   intro     Frage steht allein auf dem Bildschirm
 *   question  Antworten sind offen, Zeit läuft
 *   locked    Zeit ist um oder alle haben geantwortet, Spannung vor der Auflösung
 *   reveal    Lösung und Punkte
 *   scores    Zwischenstand
 */
import { RULES } from '../config.js';
import { getType } from '../question-types/index.js';
import { baseValue, questionPoints, streakBonus } from './scoring.js';

export const GRACE_MS = 1500;          // Nachfrist für Antworten, die noch unterwegs sind
const RESTORE_MIN_MS = 15000;          // Mindestzeit, wenn der Host mitten in einer Frage neu lädt
const RESTORE_WAIT_MS = 10000;         // So lange nach dem Neuladen nicht vorzeitig schließen
export const NAME_LENGTH = 16;

const cleanName = (name) => (typeof name === 'string'
  ? [...name.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, NAME_LENGTH).join('').trim() : '');

export class Game {
  constructor({ quiz, code, now = Date.now }) {
    this.code = code;
    this.now = now;
    this.players = new Map();
    this.noAutoLockUntil = 0;
    this.loadQuiz(quiz);
  }

  /** Neues Quiz mit denselben Spielern, alle beginnen wieder bei 0. */
  loadQuiz(quiz) {
    this.quiz = quiz;
    this.phase = 'lobby';
    this.index = -1;
    this.deadline = null;
    this.lockedAt = null;
    this.answers = {};
    this.results = {};
    for (const p of this.players.values()) Object.assign(p, { score: 0, streak: 0, bestStreak: 0, hits: 0, previousRank: null });
  }

  get question() { return this.quiz.questions[this.index] ?? null; }
  get total() { return this.quiz.questions.length; }
  get isLast() { return this.index >= this.total - 1; }
  get remainingMs() { return this.deadline === null ? null : Math.max(0, this.deadline - this.now()); }
  get connected() { return [...this.players.values()].filter((p) => p.connected); }

  // ---------- Spieler ----------

  join({ token, name }) {
    if (typeof token !== 'string' || !/^[\w-]{1,64}$/.test(token) || token === '__proto__') return { ok: false, reason: 'invalid' };
    const known = this.players.get(token);
    if (known) { known.connected = true; return { ok: true }; }

    const clean = cleanName(name);
    if (!clean) return { ok: false, reason: 'name-empty' };
    const twin = [...this.players.entries()].find(([, p]) => p.name.toLowerCase() === clean.toLowerCase());
    if (twin) {
      const [oldToken, player] = twin;
      if (player.connected) return { ok: false, reason: 'name-taken' };
      // Gleicher Name, alte Verbindung weg: vermutlich dieselbe Person in einem anderen Browser.
      this.players.delete(oldToken);
      this.players.set(token, Object.assign(player, { connected: true }));
      for (const store of [this.answers, this.results]) {
        if (oldToken in store) { store[token] = store[oldToken]; delete store[oldToken]; }
      }
      return { ok: true };
    }
    if (this.players.size >= RULES.maxPlayers) return { ok: false, reason: 'full' };
    this.players.set(token, {
      name: clean, connected: true, score: 0, streak: 0, bestStreak: 0, hits: 0, previousRank: null,
    });
    return { ok: true };
  }

  setConnected(token, connected) {
    const player = this.players.get(token);
    if (!player) return;
    player.connected = connected;
    this.#lockIfComplete();
  }

  remove(token) {
    this.players.delete(token);
    delete this.answers[token];
    delete this.results[token];
    this.#lockIfComplete();
  }

  /** Rangliste, bei Gleichstand gleicher Rang. */
  ranking() {
    const sorted = [...this.players.entries()]
      .map(([token, p]) => ({ token, ...p }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'de'));
    let rank = 0;
    return sorted.map((p, i) => {
      if (i === 0 || p.score !== sorted[i - 1].score) rank = i + 1;
      return { ...p, rank };
    });
  }

  // ---------- Ablauf ----------

  /** Nächster Schritt, ausgelöst durch den Host. Gibt false zurück, wenn gerade nichts geht. */
  advance() {
    switch (this.phase) {
      case 'lobby':
        if (!this.players.size || !this.total) return false;
        return this.#startQuestion(0);
      case 'intro': return this.#openQuestion();
      case 'question': return this.#lock();
      case 'locked':
        if (!this.canReveal) return false;
        return this.#reveal();
      case 'reveal':
        this.phase = this.isLast ? 'final' : 'scores';
        return true;
      case 'scores': return this.#startQuestion(this.index + 1);
      default: return false;
    }
  }

  /** Regelmäßig aufrufen. Gibt true zurück, wenn sich die Phase geändert hat. */
  tick() {
    const before = this.phase;
    if (this.phase === 'intro' && this.now() >= this.deadline) this.#openQuestion();
    else if (this.phase === 'question') {
      if (this.now() >= this.deadline) this.#lock();
      else this.#lockIfComplete();
    }
    return this.phase !== before;
  }

  get allAnswered() {
    const here = [...this.players.entries()].filter(([, p]) => p.connected);
    return here.length > 0 && here.every(([token]) => token in this.answers);
  }

  get canReveal() {
    return this.phase === 'locked' && (this.allAnswered || this.now() - this.lockedAt >= GRACE_MS);
  }

  answer(token, index, value) {
    const open = this.phase === 'question'
      || (this.phase === 'locked' && this.now() - this.lockedAt < GRACE_MS);
    if (!open || index !== this.index || !this.players.has(token) || token in this.answers) return false;
    if (!getType(this.question.type).isValidAnswer(this.question, value)) return false;
    this.answers[token] = value;
    this.#lockIfComplete();
    return true;
  }

  #startQuestion(index) {
    this.index = index;
    this.answers = {};
    this.results = {};
    this.phase = 'intro';
    this.deadline = this.now() + RULES.introMs;
    return true;
  }

  #openQuestion() {
    this.phase = 'question';
    this.deadline = this.now() + (this.question.timeLimit ?? this.quiz.timeLimit) * 1000;
    return true;
  }

  #lock() {
    this.phase = 'locked';
    this.lockedAt = this.now();
    this.deadline = null;
    return true;
  }

  #lockIfComplete() {
    if (this.phase === 'question' && this.allAnswered && this.now() >= this.noAutoLockUntil) this.#lock();
  }

  #reveal() {
    const before = this.ranking();
    const grades = getType(this.question.type).grade(this.question, { ...this.answers });
    for (const [token, p] of this.players) {
      const grade = Math.min(1, Math.max(0, Number(grades[token]) || 0));
      const hit = grade >= 0.5;
      p.streak = hit ? p.streak + 1 : 0;
      p.bestStreak = Math.max(p.bestStreak, p.streak);
      if (hit) p.hits += 1;
      p.previousRank = this.index > 0 ? before.find((r) => r.token === token).rank : null;
      const points = questionPoints({ index: this.index, total: this.total, grade, streak: p.streak });
      p.score += points;
      this.results[token] = { hit, points, bonus: hit ? streakBonus(p.streak) : 0, answered: token in this.answers };
    }
    this.phase = 'reveal';
    return true;
  }

  // ---------- Sicht eines Handys ----------

  /** Alles, was ein einzelnes Handy wissen darf. Fragetext und Foto bleiben beim Host. */
  viewFor(token) {
    const p = this.players.get(token);
    if (!p) return null;
    const view = {
      title: this.quiz.title,
      phase: this.phase,
      index: this.index,
      total: this.total,
      me: { name: p.name, score: p.score, streak: p.streak, hits: p.hits, bestStreak: p.bestStreak,
        rank: this.ranking().find((r) => r.token === token).rank, players: this.players.size },
    };
    if (this.question) view.value = baseValue(this.index, this.total);
    if (['question', 'locked', 'reveal'].includes(this.phase)) {
      const type = getType(this.question.type);
      view.type = type.id;
      view.payload = type.playerPayload(this.question);
      view.remainingMs = this.remainingMs;
      if (token in this.answers) view.myAnswer = this.answers[token];
      if (this.phase === 'reveal') {
        view.solution = type.solution(this.question);
        view.result = this.results[token] ?? { hit: false, points: 0, bonus: 0, answered: false };
      }
    }
    return view;
  }

  // ---------- Sichern und Wiederherstellen ----------

  /** Ohne das Quiz selbst, das wird wegen der Fotos getrennt gespeichert. */
  snapshot() {
    return {
      code: this.code, phase: this.phase, index: this.index, remainingMs: this.remainingMs,
      answers: this.answers, results: this.results, players: [...this.players.entries()],
    };
  }

  static restore(snap, quiz, now = Date.now) {
    const game = new Game({ quiz, code: snap.code, now });
    Object.assign(game, { phase: snap.phase, index: snap.index, answers: snap.answers, results: snap.results });
    game.players = new Map(snap.players.map(([token, p]) => [token, { ...p, connected: false }]));
    if (snap.remainingMs !== null) game.deadline = now() + Math.max(snap.remainingMs, RESTORE_MIN_MS);
    if (snap.phase === 'locked') game.lockedAt = now();
    game.noAutoLockUntil = now() + RESTORE_WAIT_MS;
    return game;
  }
}
