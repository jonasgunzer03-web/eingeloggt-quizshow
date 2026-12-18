/** Handyansicht: einloggen, antworten, Ergebnis sehen. */
import { $, h, points } from './ui/dom.js';
import { randomId } from './core/quiz.js';
import { NAME_LENGTH } from './core/game.js';
import { getType } from './question-types/index.js';
import { loadTransport } from './net/transport.js';
import { PlayerClient } from './net/player-client.js';

const app = $('#app');
const net = $('#net');
const params = new URLSearchParams(location.search);
// ?test gibt jedem Tab eine eigene Identität, um mehrere Spieler in einem Browser zu testen.
const store = params.has('test') ? sessionStorage : localStorage;

const REASONS = {
  'not-found': 'Unter diesem Code läuft gerade kein Spiel. Stimmt der Code vom großen Bildschirm?',
  timeout: 'Die Verbindung kommt nicht zustande. Wechsle ins selbe WLAN wie der Host und versuch es noch einmal.',
  network: 'Keine Verbindung. Prüf dein Internet und versuch es noch einmal.',
  unsupported: 'Dieser Browser kann nicht mitspielen. Öffne den Link in Safari, Chrome oder Firefox.',
  'name-taken': 'Der Name ist schon vergeben. Nimm einen anderen.',
  'name-empty': 'Gib einen Namen ein.',
  full: 'Das Spiel ist voll.',
  kicked: 'Der Host hat dich aus dem Spiel genommen.',
  replaced: 'Du spielst in einem anderen Tab weiter.',
  closed: 'Das Spiel ist beendet. Danke fürs Mitspielen!',
  invalid: 'Das hat nicht geklappt. Lade die Seite neu.',
};

let client = null;
let view = null;
let selected;             // aktuell markierte Antwort
let sentFor = -1;         // Frage, für die schon eingeloggt wurde
let deadline = null;
let fullTime = 1;
let wakeLock = null;

// ---------- Einloggen ----------

function showForm(message = '') {
  net.hidden = true;
  const code = h('input', {
    id: 'code', type: 'text', maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false',
    value: (params.get('code') ?? '').toUpperCase().slice(0, 4), placeholder: 'ABCD', required: true,
  });
  const name = h('input', {
    id: 'name', type: 'text', maxlength: NAME_LENGTH, autocomplete: 'off', value: store.getItem('eingeloggt-name') ?? '', required: true,
  });
  app.replaceChildren(h('div', { class: 'center' },
    h('h1', {}, 'Mitspielen'),
    h('form', {
      onsubmit: (e) => {
        e.preventDefault();
        const c = code.value.trim().toUpperCase();
        const n = name.value.trim();
        if (!/^[A-Z]{4}$/.test(c)) { showError('Der Code hat vier Buchstaben.'); code.focus(); return; }
        if (!n) { showError(REASONS['name-empty']); name.focus(); return; }
        store.setItem('eingeloggt-name', n);
        login(c, n);
      },
    },
    h('div', { class: 'field' }, h('label', { for: 'code' }, 'Spielcode'), code),
    h('div', { class: 'field' }, h('label', { for: 'name' }, 'Dein Name'), name),
    h('p', { class: 'error', role: 'alert', id: 'error', hidden: !message }, message),
    h('button', { class: 'btn btn-main btn-big' }, 'Einloggen'))));
  (code.value ? name : code).focus();
}

function showError(text) {
  const el = $('#error');
  el.textContent = text;
  el.hidden = false;
}

async function login(code, name) {
  client?.stop();
  const key = `eingeloggt-token-${code}`;
  const token = store.getItem(key) ?? randomId(20);
  view = null; selected = undefined; sentFor = -1;
  showWaiting('Verbinde …', 'Das dauert ein paar Sekunden.');
  let openClient;
  try { ({ openClient } = await loadTransport()); } catch { showForm(REASONS.network); return; }
  client = new PlayerClient({
    openClient, code, token, name,
    onview: (next) => { store.setItem(key, token); store.setItem('eingeloggt-last', JSON.stringify({ code, name, at: Date.now() })); receive(next); },
    onstatus: (status, reason) => {
      net.hidden = status !== 'reconnecting';
      net.textContent = 'Verbindung weg, ich verbinde neu …';
      if (status !== 'failed') return;
      client = null;
      store.removeItem('eingeloggt-last');
      if (['closed', 'kicked'].includes(reason)) store.removeItem(key);
      if (reason === 'closed' && view) showWaiting('Das war’s!', `${view.me.name}, du hast ${points(view.me.score)} Punkte. Danke fürs Mitspielen!`,
        h('button', { class: 'btn btn-big', type: 'button', onclick: () => { params.delete('code'); showForm(); } }, 'Bei einem neuen Spiel einloggen'));
      else showForm(REASONS[reason] ?? REASONS.network);
    },
  });
  keepAwake();
}

function showWaiting(title, text, button = null) {
  app.replaceChildren(h('div', { class: 'center' }, h('h1', {}, title), h('p', {}, text), button));
}

// ---------- Spielstand anzeigen ----------

function receive(next) {
  if (!view || next.index !== view.index || (next.phase === 'lobby' && view.phase !== 'lobby')) { selected = undefined; sentFor = -1; }
  if (next.phase === 'question' && view?.phase !== 'question') navigator.vibrate?.(60);
  view = next;
  if ('myAnswer' in view) selected = view.myAnswer;
  if (view.phase === 'question') {
    deadline = performance.now() + view.remainingMs;
    if (view.remainingMs > fullTime || fullTime === 1) fullTime = view.remainingMs;
  } else { deadline = null; fullTime = 1; }
  // Zeit um oder vom Host beendet: Die markierte Antwort zählt trotzdem.
  if (view.phase === 'locked') submit();
  render();
}

function submit() {
  if (selected === undefined || 'myAnswer' in view || sentFor === view.index || !client) return;
  sentFor = view.index;
  client.answer(view.index, selected);
}

function render() {
  const { me, phase } = view;
  const head = h('header', { class: 'me' },
    h('span', { class: 'name' }, me.name),
    me.streak >= 2 && h('span', { class: 'streak' }, `${me.streak} in Folge`),
    h('span', { class: 'score num' }, points(me.score)));
  app.replaceChildren(head, ...(SCREENS[phase] ?? SCREENS.lobby)());
  tickTime();
}

const center = (...children) => [h('div', { class: 'center' }, children)];
const meta = () => h('div', { class: 'meta' },
  h('span', {}, `Frage ${view.index + 1} von ${view.total}`), h('span', { class: 'num' }, `${points(view.value)} Punkte`));

function choices() {
  const answered = 'myAnswer' in view || sentFor === view.index;
  return getType(view.type).renderPlayer(view.payload, {
    selected,
    locked: answered || view.phase !== 'question',
    solution: view.solution,
    onSelect: (value) => { selected = value; render(); app.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true }); },
  });
}

const SCREENS = {
  lobby: () => center(
    h('h1', {}, 'Du bist drin!'),
    h('p', {}, me().players === 1 ? 'Du bist als Erstes da. Gleich geht es los.' : `${me().players} sind eingeloggt. Gleich geht es los.`)),

  intro: () => center(
    h('p', {}, `Frage ${view.index + 1} von ${view.total}`),
    h('h1', {}, 'Schau nach vorn'),
    h('p', {}, `Es geht um ${points(view.value)} Punkte.`)),

  question: () => {
    const answered = 'myAnswer' in view || sentFor === view.index;
    return [meta(), h('div', { class: 'timebar' }, h('i')), choices(),
      answered
        ? h('p', { class: 'foot' }, 'Eingeloggt. Warte auf die anderen.')
        : h('button', {
          class: 'btn btn-main btn-big', type: 'button', disabled: selected === undefined,
          onclick: () => { submit(); render(); },
        }, 'Einloggen')];
  },

  locked: () => [meta(), choices(),
    h('p', { class: 'foot' }, selected === undefined ? 'Die Zeit ist um.' : 'Eingeloggt. Gleich kommt die Auflösung.')],

  reveal: () => {
    const { hit, points: won, bonus, answered } = view.result;
    const title = hit ? `+${points(won)}` : answered ? 'Leider falsch' : 'Keine Antwort';
    const detail = hit
      ? (bonus ? `Richtig! ${Math.round(bonus * 100)} % Bonus, weil du ${me().streak}-mal in Folge richtig lagst.` : 'Richtig!')
      : 'Deine Streak beginnt von vorn.';
    return [h('div', { class: `result ${hit ? 'hit' : 'miss'}`, role: 'status' }, h('strong', { class: 'num' }, title), h('span', {}, detail)), choices()];
  },

  scores: () => center(
    h('p', {}, 'Du liegst auf Platz'),
    h('div', { class: 'big num' }, String(me().rank)),
    h('p', {}, `von ${me().players}, mit ${points(me().score)} Punkten.`)),

  final: () => center(
    h('p', {}, me().rank === 1 ? 'Gewonnen!' : 'Endstand: Platz'),
    h('div', { class: 'big num' }, String(me().rank)),
    h('p', {}, `${points(me().score)} Punkte, ${me().hits} von ${view.total} richtig. Längste Streak: ${me().bestStreak}.`)),
};
const me = () => view.me;

function tickTime() {
  if (deadline === null) return;
  const left = deadline - performance.now();
  app.querySelector('.timebar i')?.style.setProperty('--left', Math.max(0, left / fullTime));
  if (left <= 0) { deadline = null; submit(); render(); }
}
setInterval(tickTime, 100);

// ---------- Bildschirm wach halten, nach Standby sofort zurück ----------

async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !client) return;
  client.wake();
  if (!wakeLock || wakeLock.released) keepAwake();
});

// ---------- Start ----------

const last = JSON.parse(store.getItem('eingeloggt-last') ?? 'null');
const wantedCode = (params.get('code') ?? last?.code ?? '').toUpperCase();
if (last && last.code === wantedCode && Date.now() - last.at < 3 * 3600 * 1000) login(last.code, last.name);
else showForm();
