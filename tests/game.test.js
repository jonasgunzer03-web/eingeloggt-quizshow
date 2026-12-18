import test from 'node:test';
import assert from 'node:assert/strict';
import { baseValue, streakBonus, questionPoints } from '../js/core/scoring.js';
import { Game, GRACE_MS } from '../js/core/game.js';
import { normalizeQuiz } from '../js/core/quiz.js';

const quiz = (n = 10) => normalizeQuiz({
  title: 'Test',
  questions: Array.from({ length: n }, (_, i) => ({
    type: 'choice', text: `Frage ${i + 1}`, answers: ['a', 'b', 'c', 'd'], correct: 1,
  })),
});

function setup(n = 10, names = ['Mia', 'Ben']) {
  const clock = { t: 1000 };
  const game = new Game({ quiz: quiz(n), code: 'ABCD', now: () => clock.t });
  names.forEach((name) => assert.equal(game.join({ token: `tok-${name}`, name }).ok, true));
  return { game, clock };
}
function toQuestion(game) { while (game.phase !== 'question') game.advance(); }

test('Grundwert steigt linear von 100 auf 1000', () => {
  assert.deepEqual(Array.from({ length: 10 }, (_, i) => baseValue(i, 10)),
    [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
  assert.equal(baseValue(0, 1), 1000);
  assert.equal(baseValue(14, 15), 1000);
});

test('Streak-Bonus: +10 % ab der zweiten, höchstens +30 %', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 12].map(streakBonus), [0, 0, 0.1, 0.2, 0.3, 0.3, 0.3]);
  assert.equal(questionPoints({ index: 1, total: 10, grade: 1, streak: 2 }), 220);
  assert.equal(questionPoints({ index: 1, total: 10, grade: 0, streak: 0 }), 0);
});

test('Kontrollwerte: alles richtig 7050, Frage 5 falsch 6000', () => {
  const { game, clock } = setup();
  for (let i = 0; i < 10; i++) {
    toQuestion(game);
    game.answer('tok-Mia', i, 1);
    game.answer('tok-Ben', i, i === 4 ? 0 : 1);
    assert.equal(game.phase, 'locked');
    clock.t += GRACE_MS;
    game.advance();
    assert.equal(game.phase, 'reveal');
    game.advance();
  }
  assert.equal(game.phase, 'final');
  assert.equal(game.players.get('tok-Mia').score, 7050);
  assert.equal(game.players.get('tok-Ben').score, 6000);
  assert.deepEqual(game.ranking().map((p) => p.rank), [1, 2]);
});

test('Phasenablauf inklusive Zwischenstand', () => {
  const { game, clock } = setup(2);
  const seen = [game.phase];
  while (game.phase !== 'final') { clock.t += 60000; game.advance(); seen.push(game.phase); }
  assert.deepEqual(seen, ['lobby', 'intro', 'question', 'locked', 'reveal', 'scores',
    'intro', 'question', 'locked', 'reveal', 'final']);
});

test('Ohne Spieler startet das Spiel nicht', () => {
  const { game } = setup(2, []);
  game.advance();
  assert.equal(game.phase, 'lobby');
});

test('Timer schaltet Intro und Frage selbst weiter', () => {
  const { game, clock } = setup();
  game.advance();
  clock.t += 10000; game.tick();
  assert.equal(game.phase, 'question');
  clock.t += 29000; game.tick();
  assert.equal(game.phase, 'question');
  clock.t += 1500; game.tick();
  assert.equal(game.phase, 'locked');
});

test('Antwort knapp nach Ablauf zählt, später nicht mehr', () => {
  const { game, clock } = setup();
  toQuestion(game);
  clock.t = game.deadline; game.tick();
  assert.equal(game.phase, 'locked');
  clock.t += 500;
  game.advance();
  assert.equal(game.phase, 'locked', 'Auflösung wartet die Nachfrist ab');
  assert.equal(game.answer('tok-Mia', 0, 1), true);
  clock.t += GRACE_MS;
  assert.equal(game.answer('tok-Ben', 0, 1), false);
  game.advance();
  assert.equal(game.players.get('tok-Mia').score, 100);
  assert.equal(game.players.get('tok-Ben').score, 0);
});

test('Antworten: nur einmal, nur gültig, nur zur aktuellen Frage', () => {
  const { game } = setup();
  toQuestion(game);
  assert.equal(game.answer('tok-Mia', 3, 1), false);
  for (const bad of [9, -1, 1.5, '1', null, {}]) assert.equal(game.answer('tok-Mia', 0, bad), false);
  assert.equal(game.answer('fremd', 0, 1), false);
  assert.equal(game.answer('tok-Mia', 0, 0), true);
  assert.equal(game.answer('tok-Mia', 0, 1), false);
});

test('Handy weg: Runde hängt nicht, Punkte bleiben', () => {
  const { game, clock } = setup();
  toQuestion(game);
  game.answer('tok-Mia', 0, 1);
  assert.equal(game.phase, 'question');
  game.setConnected('tok-Ben', false);
  assert.equal(game.phase, 'locked');
  clock.t += GRACE_MS; game.advance();
  game.setConnected('tok-Mia', false);
  assert.equal(game.join({ token: 'tok-Mia', name: 'egal' }).ok, true);
  assert.equal(game.players.get('tok-Mia').name, 'Mia');
  assert.equal(game.players.get('tok-Mia').score, 100);
});

test('Gleicher Name: abgewiesen, solange verbunden, sonst Übernahme', () => {
  const { game } = setup();
  game.players.get('tok-Mia').score = 300;
  assert.deepEqual(game.join({ token: 'neu', name: ' mia ' }), { ok: false, reason: 'name-taken' });
  game.setConnected('tok-Mia', false);
  assert.equal(game.join({ token: 'neu', name: 'MIA' }).ok, true);
  assert.equal(game.players.get('neu').score, 300);
  assert.equal(game.players.has('tok-Mia'), false);
});

test('Übernahme behält eine schon gegebene Antwort', () => {
  const { game } = setup();
  toQuestion(game);
  game.answer('tok-Mia', 0, 1);
  game.players.get('tok-Mia').connected = false;
  game.join({ token: 'neu', name: 'Mia' });
  assert.equal(game.viewFor('neu').myAnswer, 1);
});

test('Namen werden bereinigt, leere abgewiesen', () => {
  const { game } = setup(3, []);
  assert.equal(game.join({ token: 'a', name: '   ' }).reason, 'name-empty');
  assert.equal(game.join({ token: 'a', name: 42 }).reason, 'name-empty');
  game.join({ token: 'a', name: 'x'.repeat(200) });
  assert.equal(game.players.get('a').name.length, 16);
});

test('Handy erfährt weder Fragetext noch vorab die Lösung', () => {
  const { game, clock } = setup();
  for (const phase of ['intro', 'question', 'locked']) {
    game.advance();
    if (phase === 'locked') clock.t += GRACE_MS;
    assert.equal(game.phase, phase);
    const v = game.viewFor('tok-Mia');
    assert.equal(v.solution, undefined);
    assert.doesNotMatch(JSON.stringify(v), /Frage 1|correct/);
  }
  game.advance();
  assert.equal(game.viewFor('tok-Mia').solution, 1);
});

test('Host lädt neu: Stand bleibt, Frage bekommt Restzeit', () => {
  const { game, clock } = setup();
  toQuestion(game);
  game.answer('tok-Mia', 0, 1);
  clock.t += 28000;
  const snap = JSON.parse(JSON.stringify(game.snapshot()));
  const t2 = { t: 9_000_000 };
  const back = Game.restore(snap, quiz(), () => t2.t);
  assert.equal(back.code, 'ABCD');
  assert.equal(back.phase, 'question');
  assert.ok(back.deadline - t2.t >= 15000);
  assert.equal(back.players.get('tok-Mia').connected, false);
  back.join({ token: 'tok-Mia', name: 'Mia' });
  assert.equal(back.phase, 'question', 'sperrt nicht, bevor die anderen zurück sind');
  assert.equal(back.viewFor('tok-Mia').myAnswer, 1);
});

test('Gleichstand teilt den Rang, neues Quiz setzt Punkte zurück', () => {
  const { game } = setup(3, ['A', 'B', 'C']);
  game.players.get('tok-A').score = 500;
  game.players.get('tok-B').score = 500;
  assert.deepEqual(game.ranking().map((p) => p.rank), [1, 1, 3]);
  game.loadQuiz(quiz(5));
  assert.equal(game.phase, 'lobby');
  assert.deepEqual(game.ranking().map((p) => p.score), [0, 0, 0]);
});
