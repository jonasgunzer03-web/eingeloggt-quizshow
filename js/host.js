/** Host-Bildschirm: Quiz wählen, Lobby, Fragen, Zwischenstand, Finale. */
import { $, h, points } from './ui/dom.js';
import { SHOW_NAME } from './config.js';
import { Game } from './core/game.js';
import { baseValue } from './core/scoring.js';
import { validateQuiz } from './core/quiz.js';
import { getType } from './question-types/index.js';
import { loadTransport } from './net/transport.js';
import { HostSession } from './net/host-session.js';
import { ShowMusic } from './audio/show-music.js';
import * as storage from './storage.js';
import qrcode from '../vendor/qrcode.mjs';

const stage = $('#stage');
const bar = $('#bar');
const notice = $('#notice');
const music = new ShowMusic();

let session = null;   // HostSession des laufenden Spiels
let choosing = true;  // Quizauswahl ist offen
let shown = '';       // welche Ansicht gerade steht, damit Animationen nicht bei jeder Antwort neu starten
let heard = '';       // zu welcher Phase zuletzt Musik gestartet wurde
let lastSecond = null;
let fullTime = 1;

const game = () => session?.game;

function tell(text) {
  notice.textContent = text ?? '';
  notice.hidden = !text;
}

// ---------- Quizauswahl ----------

async function showChooser() {
  choosing = true;
  shown = '';
  const [own, bundled, saved] = await Promise.all([
    storage.listQuizzes().catch(() => []),
    storage.bundledQuizzes().catch(() => []),
    session ? null : storage.loadSession(),
  ]);
  const quizzes = [...own, ...bundled.filter((b) => !own.some((o) => o.id === b.id))];
  stage.replaceChildren(h('div', { class: 'chooser' },
    h('div', { class: 'row', style: { 'justify-content': 'space-between' } },
      h('h1', {}, 'Welches Quiz spielt ihr?'),
      h('a', { class: 'btn', href: 'editor.html' }, 'Quiz bearbeiten')),
    h('div', { class: 'quiz-list' },
      saved && h('div', { class: 'row resume' },
        h('span', {}, `Spiel ${saved.snapshot.code} läuft noch: „${saved.quiz.title}“, ${saved.snapshot.players.length} Spieler.`),
        h('span', { class: 'row' },
          h('button', { class: 'btn btn-main', type: 'button', onclick: () => resume(saved) }, 'Fortsetzen'),
          h('button', { class: 'btn', type: 'button', onclick: () => { storage.clearSession(); showChooser(); } }, 'Verwerfen'))),
      quizzes.map((quiz) => {
        const broken = validateQuiz(quiz).length > 0;
        return h('button', { class: 'lozenge quiz-row', type: 'button', disabled: broken, onclick: () => choose(quiz) },
          h('span', { class: 'lozenge-in' },
            h('strong', {}, quiz.title || 'Ohne Titel'),
            h('span', { class: 'dim' }, broken ? 'noch nicht fertig, bitte bearbeiten' : `${quiz.questions.length} ${quiz.questions.length === 1 ? 'Frage' : 'Fragen'}`)));
      })),
    h('p', { class: 'dim' }, 'Mit dem Start beginnt die Musik. Leertaste schaltet im Spiel weiter, M macht stumm, F zeigt Vollbild.')));
  bar.replaceChildren(session
    ? h('button', { class: 'btn', type: 'button', onclick: () => { choosing = false; update(); } }, 'Zurück zum Spiel')
    : h('a', { class: 'btn', href: 'index.html' }, 'Startseite'));
}

async function choose(quiz) {
  music.unlock();
  if (session) {
    await remember(quiz);
    choosing = false;
    session.loadQuiz(quiz);
    return;
  }
  await open({ quiz });
}

async function resume(saved) {
  music.unlock();
  await open({ quiz: saved.quiz, snapshot: saved.snapshot });
}

const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[n % 24]).join('');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function open({ quiz, snapshot = null }) {
  stage.replaceChildren(h('div', { class: 'chooser' }, h('h1', {}, 'Verbindung wird aufgebaut …')));
  bar.replaceChildren();
  try {
    const { openHost } = await loadTransport();
    let host = null;
    let code = snapshot?.code ?? newCode();
    // Beim Fortsetzen hält der Vermittler den alten Code manchmal noch kurz besetzt, deshalb länger probieren.
    for (let attempt = 0; !host; attempt++) {
      try { host = await openHost(code); } catch (error) {
        if (error.reason !== 'code-taken' || attempt >= (snapshot ? 30 : 5)) throw error;
        if (snapshot) await pause(2000); else code = newCode();
      }
    }
    await remember(quiz);
    const current = snapshot ? Game.restore(snapshot, quiz) : new Game({ quiz, code });
    host.onstatus = (online) => tell(online ? null : 'Vermittlung unterbrochen. Wer schon drin ist, spielt weiter, neue Spieler müssen kurz warten.');
    session = new HostSession({ game: current, host, onchange: update });
    choosing = false;
    tell(null);
    update();
    keepAwake();
  } catch (error) {
    console.error(error);
    await showChooser();
    tell(error.reason === 'unsupported'
      ? 'Dieser Browser unterstützt keine Direktverbindung. Nimm Chrome, Safari, Edge oder Firefox.'
      : 'Keine Verbindung zum Vermittlungsdienst. Prüf das Internet und versuch es noch einmal.');
  }
}

async function remember(quiz) {
  try { await storage.saveSessionQuiz(quiz); } catch (error) { console.error('Spielstand wird nicht gesichert:', error); }
}

function endGame() {
  if (!confirm('Spiel beenden? Alle Handys werden getrennt.')) return;
  session.close();
  session = null;
  heard = '';
  storage.clearSession();
  music.play(null);
  tell(null);
  showChooser();
}

// ---------- Ansichten ----------

function joinUrl() {
  const url = new URL('play.html', location.href);
  url.searchParams.set('code', game().code);
  if (new URLSearchParams(location.search).get('net') === 'local') url.searchParams.set('net', 'local');
  return url;
}

function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let path = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
  const box = h('div', { class: 'qr', role: 'img', 'aria-label': `QR-Code zum Mitspielen, Code ${game().code}` });
  box.innerHTML = `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path d="${path}"/></svg>`;
  return box;
}

const SCREENS = {
  lobby() {
    const url = joinUrl();
    const onlyHere = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    return h('div', { class: 'lobby' },
      h('div', { class: 'join-card' },
        qrSvg(url.href),
        h('div', { class: 'code' }, game().code),
        h('div', { class: 'code-line' }, onlyHere
          ? 'Diese Adresse gilt nur auf diesem Gerät. Für Handys die Seite über GitHub Pages oder die WLAN-Adresse öffnen.'
          : `QR-Code scannen oder ${url.host}${url.pathname.replace(/play\.html$/, '')} öffnen und Code eingeben`)),
      h('div', {},
        h('h1', { class: game().quiz.title.length > 30 ? 'is-long' : '' }, game().quiz.title || SHOW_NAME),
        h('p', { class: 'sub', id: 'lobby-sub' }),
        h('div', { class: 'roster', id: 'roster' })));
  },

  question() {
    const g = game();
    const q = g.question;
    const screen = h('div', { class: `show is-${g.phase}` },
      h('div', { class: 'play' },
        h('div', { class: 'topline' },
          h('span', {}, `Frage ${g.index + 1} von ${g.total}`),
          h('span', { class: 'worth num' }, `${points(baseValue(g.index, g.total))} Punkte`),
          h('span', { class: 'clock num', id: 'clock' })),
        h('div', { class: 'photo' }, q.image && h('img', { src: q.image, alt: 'Foto zur Frage' })),
        h('div', { class: `question ${q.text.length > 170 ? 'is-very-long' : q.text.length > 90 ? 'is-long' : ''}` },
          h('div', { class: 'lozenge' }, h('div', { class: 'lozenge-in' }, q.text)),
          h('div', { class: 'timebar' }, h('i', { id: 'timebar' }))),
        getType(q.type).renderHost(q, { phase: g.phase, answers: g.phase === 'reveal' ? Object.values(g.answers) : [] })),
      ladder());
    return screen;
  },

  scores() {
    const g = game();
    return h('div', { class: 'scores' }, h('h1', {}, 'Zwischenstand'), table(g.ranking()));
  },

  final() {
    const ranked = game().ranking();
    const top = ranked.slice(0, 3);
    const step = (p, cls, height, delay) => (p
      ? h('div', { class: cls, style: { '--h': height, '--d': delay } }, h('b', {}, String(p.rank)), h('div', { class: 'who' }, p.name), h('div', { class: 'num' }, `${points(p.score)} Punkte`))
      : h('span'));
    const winners = ranked.filter((p) => p.rank === 1).map((p) => p.name);
    return h('div', { class: 'final' },
      h('h1', {}, winners.length > 1 ? `${new Intl.ListFormat('de').format(winners)} gewinnen!` : `${winners[0] ?? 'Niemand'} gewinnt!`),
      h('div', { class: 'podium' }, step(top[1], 'second', 17, '.9s'), step(top[0], 'first', 22, '1.6s'), step(top[2], 'third', 15, '.2s')),
      table(ranked.slice(3), 7));
  },
};

/** Punkteleiter. Bei langen Quizzen nur der Ausschnitt um die aktuelle Frage. */
function ladder() {
  const g = game();
  const size = Math.min(15, g.total);
  const from = Math.max(0, Math.min(g.index - Math.floor(size / 2), g.total - size));
  return h('ol', { class: 'ladder', 'aria-label': 'Punkteleiter' }, Array.from({ length: size }, (_, k) => {
    const i = from + k;
    return h('li', { class: i === g.index ? 'is-now' : i < g.index ? 'is-done' : '' },
      h('span', { class: 'num' }, String(i + 1)), h('span', { class: 'num' }, points(baseValue(i, g.total))));
  }));
}

/** Verteilt die Rangliste auf so viele Spalten, dass sie auf den Bildschirm passt. */
function table(ranked, maxRows = 10) {
  const columns = Math.max(1, Math.ceil(ranked.length / maxRows));
  const rows = Math.max(1, Math.ceil(ranked.length / columns));
  const size = [2.2, 1.9, 1.5, 1.25][Math.min(columns, 4) - 1];
  return h('ol', { class: `table ${columns >= 3 ? 'is-dense' : ''}`, style: { '--rows': rows, '--size': size } }, ranked.map((p, i) => {
    const won = game().results[p.token]?.points ?? 0;
    const move = p.previousRank === null ? 0 : p.previousRank - p.rank;
    return h('li', { style: { '--i': i } },
      h('span', { class: 'rank num' }, String(p.rank)),
      h('span', {}, p.name, ' ', move !== 0 && h('span', { class: 'move' }, move > 0 ? `▲ ${move}` : `▼ ${-move}`)),
      h('span', { class: 'gain num' }, won && game().phase !== 'final' ? `+${points(won)}` : ''),
      h('span', { class: 'num' }, points(p.score)));
  }));
}

// ---------- Aktualisieren ----------

const NEXT = {
  lobby: 'Quiz starten', intro: 'Antworten zeigen', question: 'Zeit beenden', locked: 'Auflösen', reveal: 'Weiter', scores: 'Nächste Frage',
};

function update() {
  const g = game();
  if (!g) return;
  storage.saveSessionState(g.snapshot());
  if (choosing) return;
  const key = `${g.phase}-${g.index}-${g.quiz.id}`;
  if (key !== shown) {
    shown = key;
    const screen = ['intro', 'question', 'locked', 'reveal'].includes(g.phase) ? 'question' : g.phase;
    stage.replaceChildren(SCREENS[screen]());
    fullTime = g.remainingMs ?? 1;
    lastSecond = null;
    buildBar();
    playPhase(key);
  }
  updateLive();
}

function buildBar() {
  const g = game();
  const volume = h('input', { type: 'range', min: 0, max: 100, value: String(Math.round(music.volume * 100)), 'aria-label': 'Lautstärke', oninput: (e) => music.setVolume(e.target.value / 100) });
  bar.replaceChildren(
    h('div', { class: 'status', id: 'status' }),
    h('button', { class: 'btn', type: 'button', id: 'mute', onclick: toggleMute }, music.muted ? 'Ton an' : 'Ton aus'),
    volume,
    h('button', { class: 'btn', type: 'button', onclick: toggleFullscreen }, 'Vollbild'),
    ...(g.phase === 'final' || g.phase === 'lobby' ? [h('button', { class: 'btn', type: 'button', onclick: showChooser }, 'Anderes Quiz')] : []),
    h('button', { class: 'btn', type: 'button', onclick: endGame }, 'Beenden'),
    g.phase === 'final'
      ? h('button', { class: 'btn btn-main', type: 'button', onclick: () => session.loadQuiz(g.quiz) }, 'Noch einmal')
      : h('button', { class: 'btn btn-main', type: 'button', id: 'next', onclick: next }, NEXT[g.phase]));
}

function updateLive() {
  const g = game();
  const players = [...g.players.entries()];
  const button = $('#next');
  if (button) button.disabled = (g.phase === 'lobby' && !players.length) || (g.phase === 'locked' && !g.canReveal);

  if (g.phase === 'lobby') {
    $('#lobby-sub').textContent = players.length
      ? `${players.length} eingeloggt. Wenn alle da sind, geht es los.`
      : 'Noch niemand da. QR-Code mit dem Handy scannen.';
    const roster = $('#roster');
    const signature = JSON.stringify(players.map(([t, p]) => [t, p.name, p.connected]));
    if (roster.dataset.signature !== signature) {
      const known = new Set([...roster.children].map((c) => c.dataset.token));
      if (players.some(([t]) => !known.has(t))) music.sting('join');
      roster.dataset.signature = signature;
      roster.classList.toggle('is-full', players.length > 12);
      roster.replaceChildren(...players.map(([token, p]) => h('button', {
        class: `lozenge ${p.connected ? '' : 'is-away'}`, type: 'button', 'data-token': token, title: 'Anklicken, um zu entfernen',
        style: known.has(token) ? { animation: 'none' } : {},
        onclick: () => { if (confirm(`${p.name} aus dem Spiel nehmen?`)) session.kick(token); },
      }, h('span', { class: 'lozenge-in' }, p.name))));
    }
  }

  const status = $('#status');
  if (g.phase === 'question' || g.phase === 'locked') {
    const done = Object.keys(g.answers).length;
    const signature = JSON.stringify([players.map(([t, p]) => [p.name, p.connected, t in g.answers])]);
    if (status.dataset.signature !== signature) {
      if (done > Number(status.dataset.done ?? 0)) music.sting('lock');
      status.dataset.done = done;
      status.dataset.signature = signature;
      status.replaceChildren(h('span', { class: 'count num' }, `${done} von ${players.length} eingeloggt`),
        // In großen Runden nur zeigen, wer noch fehlt, sonst reicht der Platz nicht.
        h('div', { class: 'chips' }, players.filter(([t]) => players.length <= 10 || !(t in g.answers)).map(([t, p]) => h('span', { class: `chip ${t in g.answers ? 'is-in' : ''} ${p.connected ? '' : 'is-away'}` }, p.name))));
    }
  } else if (g.phase === 'reveal') {
    const hits = Object.values(g.results).filter((r) => r.hit).length;
    status.replaceChildren(h('span', { class: 'count num' }, `${hits} von ${players.length} lagen richtig`));
  }
}

function playPhase(key) {
  if (heard === key) return;
  heard = key;
  const g = game();
  const level = g.total > 1 ? g.index / (g.total - 1) : 1;
  if (g.phase === 'lobby') music.play('lobby');
  else if (g.phase === 'intro') { music.sting('intro'); music.play('question', { level }); }
  else if (g.phase === 'question') music.play('question', { level });
  else if (g.phase === 'locked') music.play('tension');
  else if (g.phase === 'reveal') {
    const results = Object.values(g.results);
    music.play(null);
    music.sting(results.filter((r) => r.hit).length * 2 >= results.length ? 'good' : 'bad');
  } else if (g.phase === 'scores') music.play('lobby');
  else if (g.phase === 'final') { music.sting('fanfare'); music.play('final', { delay: 3.4 }); }
}

// Uhr und Zeitbalken
setInterval(() => {
  const g = game();
  if (!g || choosing) return;
  if (g.phase === 'locked') updateLive();
  const clock = $('#clock');
  if (!clock || g.phase !== 'question') return;
  const left = g.remainingMs;
  const second = Math.ceil(left / 1000);
  $('#timebar').style.setProperty('--left', Math.min(1, left / fullTime));
  if (second === lastSecond) return;
  lastSecond = second;
  clock.textContent = String(second);
  clock.classList.toggle('is-low', second <= 5);
  if (second <= 5 && second > 0) music.sting('tick');
}, 100);

// ---------- Bedienung ----------

function next() { session?.advance(); }

function toggleMute() {
  music.setMuted(!music.muted);
  const button = $('#mute');
  if (button) button.textContent = music.muted ? 'Ton an' : 'Ton aus';
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

document.addEventListener('keydown', (e) => {
  if (!session || choosing || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'm') toggleMute();
  else if (e.key === 'f') toggleFullscreen();
  else if (e.key === 'ArrowRight' || ((e.key === ' ' || e.key === 'Enter') && !(e.target instanceof HTMLButtonElement))) { e.preventDefault(); next(); }
});

async function keepAwake() {
  try { await navigator.wakeLock?.request('screen'); } catch { /* ohne Wachhalten geht es auch */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && session) keepAwake(); });
// Beim Neuladen den Code sofort freigeben, damit „Fortsetzen“ ohne Wartezeit klappt.
window.addEventListener('pagehide', () => session?.host.close());
// Über „Zurück“ wiederhergestellte Seiten haben keine Verbindung mehr, deshalb frisch laden.
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

showChooser();
