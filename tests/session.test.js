import test from 'node:test';
import assert from 'node:assert/strict';
import { openHost, openClient } from '../js/net/local.js';
import { HostSession } from '../js/net/host-session.js';
import { PlayerClient } from '../js/net/player-client.js';
import { Game } from '../js/core/game.js';
import { normalizeQuiz } from '../js/core/quiz.js';

const quiz = normalizeQuiz({ title: 'T', questions: [1, 2].map((n) => ({ type: 'choice', text: `F${n}`, answers: ['a', 'b', 'c', 'd'], correct: 0 })) });
const until = async (check, label, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) assert.fail(`Zeitüberschreitung: ${label}`); await new Promise((r) => setTimeout(r, 10)); }
};
let n = 0;
async function stage() {
  const code = `T${process.pid}${n++}`;
  const game = new Game({ quiz, code });
  const session = new HostSession({ game, host: await openHost(code), tickMs: 20 });
  const clients = [];
  const player = (name, token = `tok-${name}`) => {
    const p = { view: null, log: [] };
    p.client = new PlayerClient({
      openClient, code, token, name, retryMs: [30],
      onview: (v) => { p.view = v; }, onstatus: (s, r) => { p.status = s; p.reason = r; p.log.push(s); },
    });
    clients.push(p.client);
    return p;
  };
  return { code, game, session, player, end: () => { clients.forEach((c) => c.stop()); session.close(); } };
}

test('Ganzer Durchlauf mit zwei Handys', async () => {
  const s = await stage();
  const [a, b] = [s.player('Mia'), s.player('Ben')];
  await until(() => a.view?.me.players === 2 && b.view?.me.players === 2, 'beide in der Lobby');
  s.session.advance(); s.session.advance();
  await until(() => a.view.phase === 'question' && b.view.phase === 'question', 'Frage offen');
  assert.deepEqual(a.view.payload.answers, ['a', 'b', 'c', 'd']);
  a.client.answer(0, 0); b.client.answer(0, 3);
  await until(() => a.view.phase === 'locked', 'alle eingeloggt');
  s.session.advance();
  await until(() => a.view.phase === 'reveal' && b.view.phase === 'reveal', 'Auflösung');
  assert.equal(a.view.result.points, 100);
  assert.equal(b.view.result.points, 0);
  assert.equal(b.view.solution, 0);
  s.end();
});

test('Verbindungsabbruch: kommt zurück, verlorene Antwort wird nachgereicht', async () => {
  const s = await stage();
  const [a, b] = [s.player('Mia'), s.player('Ben')];
  await until(() => b.view?.me.players === 2 && a.view?.me.players === 2, 'Lobby');
  s.session.advance(); s.session.advance();
  await until(() => a.view.phase === 'question', 'Frage');
  a.client.conn.send = () => {};            // Antwort geht unterwegs verloren
  a.client.answer(0, 0);
  a.client.conn.close();
  await until(() => a.log.includes('reconnecting') && a.status === 'online', 'wieder da');
  await until(() => a.view.myAnswer === 0, 'Antwort nachgereicht');
  assert.equal(s.game.players.size, 2);
  s.end();
});

test('Stummes Handy gilt als getrennt und wird bei neuem Lebenszeichen wieder aufgenommen', async () => {
  const s = await stage();
  const a = s.player('Mia');
  await until(() => a.view, 'Lobby');
  s.session.silenceMs = 40;
  await until(() => !s.game.players.get('tok-Mia').connected, 'getrennt');
  s.session.silenceMs = 10000;
  a.client.wake();
  await until(() => s.game.players.get('tok-Mia').connected, 'wieder verbunden');
  s.end();
});

test('Abweisung, Rauswurf, Ende und falscher Code kommen mit Grund an', async () => {
  const s = await stage();
  const a = s.player('Mia');
  await until(() => a.view, 'Lobby');
  const twin = s.player('mia', 'anderes');
  await until(() => twin.status === 'failed', 'abgewiesen');
  assert.equal(twin.reason, 'name-taken');
  s.session.kick('tok-Mia');
  await until(() => a.status === 'failed', 'rausgeworfen');
  assert.equal(a.reason, 'kicked');
  const c = s.player('Cem');
  await until(() => c.view, 'Cem da');
  const again = s.player('Cem', 'tok-Cem');
  await until(() => c.status === 'failed' && again.status === 'online', 'zweiter Tab übernimmt');
  assert.equal(c.reason, 'replaced');
  s.session.close();
  await until(() => again.status === 'failed', 'Host beendet');
  assert.equal(again.reason, 'closed');
  s.end();
  let reason;
  const lost = new PlayerClient({ openClient, code: 'NIX', token: 't', name: 'x', onview() {}, onstatus(st, r) { if (st === 'failed') reason = r; } });
  await until(() => reason, 'falscher Code');
  assert.equal(reason, 'not-found');
  lost.stop();
});

test('Unsinnige Nachrichten bringen den Host nicht aus dem Tritt', async () => {
  const s = await stage();
  const conn = await openClient(s.code);
  for (const m of [null, 5, 'x', {}, { t: 'answer', index: 0, value: 0 }, { t: 'ping' }, { t: 'join' }]) conn.send(m);
  const a = s.player('Mia');
  await until(() => a.view, 'Spiel läuft weiter');
  assert.equal(s.game.players.size, 1);
  conn.close(); s.end();
});
