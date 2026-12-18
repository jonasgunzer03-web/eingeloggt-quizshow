import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeQuiz, validateQuiz, toExport, fromExport, createQuestion } from '../js/core/quiz.js';

const good = { title: 'Q', questions: [{ type: 'choice', text: 'T', answers: ['a', 'b', 'c', 'd'], correct: 2, image: 'data:image/jpeg;base64,AAAA' }] };

test('Export und Import erhalten Fragen und Foto', () => {
  const back = fromExport(toExport(normalizeQuiz(good)));
  assert.equal(back.questions[0].image, good.questions[0].image);
  assert.equal(back.questions[0].correct, 2);
  assert.deepEqual(validateQuiz(back), []);
});

test('Import lehnt Fremdes verständlich ab', () => {
  assert.throws(() => fromExport('kein json'), /keine Quiz-Datei/);
  assert.throws(() => fromExport('{"a":1}'), /keine Quiz-Datei/);
  assert.throws(() => fromExport('null'), /keine Quiz-Datei/);
});

test('Nur eingebettete oder projekteigene Bilder', () => {
  const img = (image) => normalizeQuiz({ ...good, questions: [{ ...good.questions[0], image }] }).questions[0].image;
  for (const bad of ['https://boese.example/x.png', '//boese.example/x.png', 'javascript:alert(1)', 'data:text/html,x', '../../x.png', 7]) assert.equal(img(bad), null);
  assert.equal(img('quizzes/bilder/flagge.svg'), 'quizzes/bilder/flagge.svg');
});

test('Unfertige Fragen werden gemeldet', () => {
  const q = normalizeQuiz({ title: '', questions: [createQuestion('choice')] });
  const problems = validateQuiz(q);
  assert.ok(problems.some((p) => p.index === null && /Titel/.test(p.message)));
  assert.ok(problems.some((p) => p.index === 0 && /Fragetext/.test(p.message)));
  assert.ok(problems.some((p) => p.index === 0 && /Antwort/.test(p.message)));
  assert.ok(validateQuiz(normalizeQuiz({ title: 'x', questions: [] })).some((p) => /mindestens eine Frage/.test(p.message)));
});

test('Unbekannter Fragetyp wird gemeldet statt abzustürzen', () => {
  const q = normalizeQuiz({ title: 'x', questions: [{ type: 'gibtsnicht', text: 'y', extra: 1 }] });
  assert.ok(validateQuiz(q).some((p) => /gibtsnicht/.test(p.message)));
});

test('Mitgelieferte Quizze sind gültig', () => {
  for (const { file } of JSON.parse(readFileSync('quizzes/index.json', 'utf8'))) {
    assert.deepEqual(validateQuiz(fromExport(readFileSync(`quizzes/${file}`, 'utf8'))), [], file);
  }
});
