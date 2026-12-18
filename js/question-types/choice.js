/**
 * Standardfrage: vier Antworten, eine ist richtig.
 * Diese Datei dient gleichzeitig als Vorlage für eigene Fragetypen.
 */
import { h, LETTERS } from '../ui/dom.js';

const COUNT = 4;
const MAX_LENGTH = 80;

export default {
  id: 'choice',
  label: 'Vier Antworten',

  // ---------- Daten ----------

  /** Bringt die typ-eigenen Felder in eine saubere Form. Auch für neue, leere Fragen. */
  normalize(raw) {
    const answers = Array.isArray(raw.answers) ? raw.answers : [];
    return {
      answers: Array.from({ length: COUNT }, (_, i) => String(answers[i] ?? '').slice(0, MAX_LENGTH)),
      correct: Number.isInteger(raw.correct) && raw.correct >= 0 && raw.correct < COUNT ? raw.correct : 0,
    };
  },

  /** Liefert Fehlermeldungen für den Editor. Leere Liste = spielbar. */
  validate(q) {
    const missing = q.answers.map((a, i) => (a.trim() ? null : LETTERS[i])).filter(Boolean);
    const problems = missing.length ? [`Antwort ${missing.join(', ')} fehlt.`] : [];
    const filled = q.answers.map((a) => a.trim().toLowerCase()).filter(Boolean);
    if (new Set(filled).size !== filled.length) problems.push('Zwei Antworten sind gleich.');
    return problems;
  },

  // ---------- Spielregeln ----------

  /** Was das Handy zum Antworten braucht. Niemals die Lösung mitschicken! */
  playerPayload: (q) => ({ answers: q.answers }),

  /** Was das Handy bei der Auflösung erfährt. */
  solution: (q) => q.correct,

  /** Prüft, ob ein vom Handy geschickter Wert überhaupt zulässig ist. */
  isValidAnswer: (q, value) => Number.isInteger(value) && value >= 0 && value < COUNT,

  /**
   * Bewertet alle Antworten auf einmal.
   * answers: { spieler: wert }, Rückgabe: { spieler: 0 bis 1 }.
   * So sind auch Typen möglich, bei denen es auf den Vergleich ankommt
   * („wer am nächsten dran ist“). Ab 0.5 läuft die Streak weiter.
   */
  grade(q, answers) {
    return Object.fromEntries(Object.entries(answers).map(([id, value]) => [id, value === q.correct ? 1 : 0]));
  },

  // ---------- Anzeige ----------

  /**
   * Host-Bildschirm, Bereich unter Frage und Foto.
   * ctx.phase: 'intro' | 'question' | 'locked' | 'reveal', ctx.answers: Liste aller Antworten (nur bei 'reveal')
   */
  renderHost(q, ctx) {
    const reveal = ctx.phase === 'reveal';
    const long = q.answers.some((a) => a.length > 34);
    return h('div', { class: `answers ${ctx.phase === 'intro' ? 'is-hidden' : ''} ${long ? 'is-long' : ''}` },
      q.answers.map((text, i) => {
        const votes = reveal ? ctx.answers.filter((a) => a === i).length : 0;
        const state = reveal ? (i === q.correct ? 'is-correct' : 'is-wrong') : '';
        return h('div', { class: `lozenge answer ${state}`, style: { '--i': i } },
          h('div', { class: 'lozenge-in' },
            h('span', { class: 'letter' }, LETTERS[i]),
            h('span', { class: 'answer-text' }, text),
            reveal && h('span', { class: 'votes' }, String(votes))));
      }));
  },

  /**
   * Handy. payload stammt aus playerPayload().
   * ctx.selected: markierter Wert, ctx.locked: Antwort ist abgegeben,
   * ctx.solution: Lösung (erst bei der Auflösung), ctx.onSelect(wert): Markierung melden
   */
  renderPlayer(payload, ctx) {
    const revealed = ctx.solution !== undefined;
    return h('div', { class: 'choices', role: 'radiogroup', 'aria-label': 'Antworten' },
      payload.answers.map((text, i) => {
        const classes = ['lozenge', 'choice'];
        if (ctx.selected === i) classes.push('is-selected');
        if (revealed && i === ctx.solution) classes.push('is-correct');
        if (revealed && i !== ctx.solution) classes.push('is-wrong');
        return h('button', {
          type: 'button', class: classes.join(' '), role: 'radio',
          'aria-checked': String(ctx.selected === i),
          disabled: ctx.locked || revealed,
          onclick: () => ctx.onSelect(i),
        }, h('span', { class: 'lozenge-in' },
          h('span', { class: 'letter' }, LETTERS[i]),
          h('span', { class: 'answer-text' }, text)));
      }));
  },

  /** Editor-Felder. q direkt ändern und danach ctx.onChange() aufrufen. */
  renderEditor(q, ctx) {
    return h('fieldset', { class: 'answer-fields' },
      h('legend', {}, 'Antworten (die richtige ankreuzen)'),
      q.answers.map((text, i) => h('div', { class: 'answer-field' },
        h('input', {
          type: 'radio', name: `correct-${q.id}`, checked: q.correct === i,
          'aria-label': `Antwort ${LETTERS[i]} ist richtig`,
          onchange: () => { q.correct = i; ctx.onChange(); },
        }),
        h('span', { class: 'letter' }, LETTERS[i]),
        h('input', {
          type: 'text', value: text, maxlength: MAX_LENGTH, 'aria-label': `Antwort ${LETTERS[i]}`,
          placeholder: `Antwort ${LETTERS[i]}`,
          oninput: (e) => { q.answers[i] = e.target.value; ctx.onChange(); },
        }))));
  },
};
