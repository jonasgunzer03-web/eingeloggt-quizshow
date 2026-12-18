/** Quiz-Editor: Fragen, Antworten und Fotos. Speichert automatisch im Browser. */
import { $, h } from './ui/dom.js';
import { createQuestion, fromExport, normalizeQuestion, normalizeQuiz, randomId, toExport, validateQuiz } from './core/quiz.js';
import { allTypes, getType } from './question-types/index.js';
import * as storage from './storage.js';

const app = $('#app');
const PHOTO_SIZE = 1600;

let quiz = null;
let saveTimer = null;

// ---------- Übersicht ----------

async function showList(message = '') {
  quiz = null;
  history.replaceState(null, '', 'editor.html');
  const [own, bundled] = await Promise.all([storage.listQuizzes(), storage.bundledQuizzes().catch(() => [])]);
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: (e) => importFile(e.target.files[0]) });
  app.replaceChildren(
    h('div', { class: 'row spread' }, h('h1', {}, 'Deine Quizze'), h('a', { class: 'btn', href: 'index.html' }, 'Startseite')),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-main', type: 'button', onclick: () => edit(normalizeQuiz({ questions: [{}] })) }, 'Neues Quiz'),
      h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, 'Quiz-Datei importieren'), file),
    h('p', { class: 'error', role: 'alert', hidden: !message }, message),
    h('ul', { class: 'list' },
      own.map((q) => h('li', {},
        h('div', { class: 'grow' }, h('strong', {}, q.title || 'Ohne Titel'), h('span', { class: 'dim' }, describe(q))),
        h('button', { class: 'btn', type: 'button', onclick: () => edit(normalizeQuiz(q)) }, 'Bearbeiten'),
        h('button', { class: 'btn', type: 'button', onclick: () => download(normalizeQuiz(q)) }, 'Exportieren'),
        h('button', { class: 'btn btn-danger', type: 'button', onclick: async () => {
          if (!confirm(`„${q.title || 'Ohne Titel'}“ löschen? Das lässt sich nicht rückgängig machen.`)) return;
          await storage.deleteQuiz(q.id);
          showList();
        } }, 'Löschen'))),
      bundled.map((q) => h('li', {},
        h('div', { class: 'grow' }, h('strong', {}, q.title), h('span', { class: 'dim' }, `${describe(q)}, mitgeliefert`)),
        h('button', { class: 'btn', type: 'button', onclick: () => edit({ ...q, id: randomId(), title: `${q.title} (Kopie)` }) }, 'Kopie bearbeiten')))),
    h('p', { class: 'hint' }, 'Deine Quizze liegen nur in diesem Browser. Safari löscht solche Daten, wenn du die Seite länger nicht öffnest. Exportiere fertige Quizze deshalb als Datei, die Fotos sind darin enthalten.'));
}

function describe(q) {
  const problems = validateQuiz(q).length;
  return `${q.questions.length} ${q.questions.length === 1 ? 'Frage' : 'Fragen'}${problems ? ', noch nicht fertig' : ''}`;
}

async function importFile(file) {
  if (!file) return;
  try {
    const imported = fromExport(await file.text());
    const existing = await storage.getQuiz(imported.id);
    if (existing && !confirm(`„${existing.title}“ gibt es schon. Durch die importierte Fassung ersetzen? Bei „Abbrechen“ wird eine Kopie angelegt.`)) {
      imported.id = randomId();
      imported.title = `${imported.title} (Kopie)`;
    }
    await storage.saveQuiz(imported);
    showList();
  } catch (error) { showList(error.message); }
}

function download(q) {
  const name = q.title.trim().toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'quiz';
  const url = URL.createObjectURL(new Blob([toExport(q)], { type: 'application/json' }));
  h('a', { href: url, download: `${name}.quiz.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------- Bearbeiten ----------

function edit(next) {
  quiz = next;
  history.replaceState(null, '', `editor.html?id=${encodeURIComponent(quiz.id)}`);
  app.replaceChildren(
    h('div', { class: 'row spread top' },
      h('button', { class: 'btn', type: 'button', onclick: async () => { await save(); showList(); } }, 'Alle Quizze'),
      h('span', { class: 'saved', id: 'saved', role: 'status' }),
      h('button', { class: 'btn', type: 'button', onclick: () => download(quiz) }, 'Exportieren')),
    h('div', { class: 'quiz-fields' },
      h('label', { class: 'field' }, h('span', {}, 'Titel'),
        h('input', { type: 'text', value: quiz.title, maxlength: 80, placeholder: 'z. B. Omas 80. Geburtstag', oninput: (e) => { quiz.title = e.target.value; changed(); } })),
      h('label', { class: 'field' }, h('span', {}, 'Sekunden pro Frage'),
        h('input', { type: 'number', min: 5, max: 300, value: String(quiz.timeLimit), onchange: (e) => { quiz.timeLimit = clampSeconds(e.target, 30); changed(); } }))),
    h('ul', { class: 'problems', id: 'quiz-problems' }),
    h('div', { id: 'cards', style: { display: 'grid', gap: '1rem' } }),
    h('div', { class: 'row' }, allTypes().map((type, i, all) => h('button', {
      class: 'btn btn-main', type: 'button',
      onclick: () => { quiz.questions.push(createQuestion(type.id)); changed(); renderCards(); $('#cards').lastElementChild.querySelector('textarea').focus(); },
    }, all.length > 1 ? `Frage hinzufügen: ${type.label}` : 'Frage hinzufügen'))));
  renderCards();
}

function clampSeconds(input, fallback) {
  const n = Number(input.value);
  const value = input.value === '' || !Number.isFinite(n) || n <= 0 ? fallback : Math.min(300, Math.max(5, Math.round(n)));
  input.value = value ?? '';
  return value;
}

function renderCards() {
  $('#cards').replaceChildren(...quiz.questions.map(card));
  showProblems();
}

function card(q, index) {
  const type = getType(q.type);
  const move = (to) => { quiz.questions.splice(index, 1); quiz.questions.splice(to, 0, q); changed(); renderCards(); $('#cards').children[to].scrollIntoView({ block: 'center' }); };
  const small = (label, onclick, disabled = false, danger = false) => h('button', { class: `btn btn-sm ${danger ? 'btn-danger' : ''}`, type: 'button', disabled, onclick }, label);
  return h('section', { class: 'card', 'aria-label': `Frage ${index + 1}` },
    h('div', { class: 'row spread' },
      h('h2', {}, `Frage ${index + 1}`),
      h('div', { class: 'row' },
        small('Nach oben', () => move(index - 1), index === 0),
        small('Nach unten', () => move(index + 1), index === quiz.questions.length - 1),
        small('Duplizieren', () => { quiz.questions.splice(index + 1, 0, normalizeQuestion({ ...structuredClone(q), id: randomId() })); changed(); renderCards(); }),
        small('Löschen', () => { if (confirm(`Frage ${index + 1} löschen?`)) { quiz.questions.splice(index, 1); changed(); renderCards(); } }, false, true))),
    h('div', { class: 'card-body' },
      h('label', { class: 'field' }, h('span', {}, 'Frage'),
        h('textarea', { maxlength: 300, value: q.text, placeholder: 'Was möchtest du fragen?', oninput: (e) => { q.text = e.target.value; changed(); } })),
      photoField(q)),
    type ? type.renderEditor(q, { onChange: changed }) : null,
    h('label', { class: 'field small' }, h('span', {}, 'Eigene Zeit'),
      h('input', { type: 'number', min: 5, max: 300, value: q.timeLimit === null ? '' : String(q.timeLimit), placeholder: `${quiz.timeLimit} s`, onchange: (e) => { q.timeLimit = clampSeconds(e.target, null); changed(); } })),
    h('ul', { class: 'problems', 'data-index': index }));
}

function photoField(q) {
  const box = h('div', { class: 'photo-field' });
  const take = async (file) => {
    if (!file) return;
    try { q.image = await shrinkPhoto(file); changed(); draw(); } catch { draw('Dieses Bild kann der Browser nicht lesen. Nimm JPG oder PNG.'); }
  };
  function draw(error = '') {
    if (q.image) {
      box.replaceChildren(h('img', { src: q.image, alt: 'Foto zur Frage' }),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { q.image = null; changed(); draw(); } }, 'Foto entfernen'));
      return;
    }
    const drop = h('label', {
      class: 'drop',
      ondragover: (e) => { e.preventDefault(); drop.classList.add('is-over'); },
      ondragleave: () => drop.classList.remove('is-over'),
      ondrop: (e) => { e.preventDefault(); drop.classList.remove('is-over'); take(e.dataTransfer.files[0]); },
    }, h('input', { type: 'file', accept: 'image/*', onchange: (e) => take(e.target.files[0]) }), 'Foto auswählen oder hierher ziehen');
    box.replaceChildren(drop, error && h('p', { class: 'error', role: 'alert' }, error));
  }
  draw();
  return box;
}

/** Verkleinert Fotos, damit Quiz-Dateien handlich bleiben. Entfernt nebenbei Ortsdaten aus Handyfotos. */
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, PHOTO_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = h('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
}

// ---------- Speichern ----------

function changed() {
  $('#saved').textContent = 'Speichert …';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 500);
  showProblems();
}

async function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const label = $('#saved');
  if (!quiz || !label || !label.textContent) return; // nichts geändert
  try {
    await storage.saveQuiz(quiz);
    label.textContent = 'Gespeichert';
  } catch (error) {
    console.error(error);
    label.textContent = 'Nicht gespeichert! Bitte exportieren.';
  }
}

function showProblems() {
  const problems = validateQuiz(quiz);
  $('#quiz-problems').replaceChildren(...problems.filter((p) => p.index === null).map((p) => h('li', {}, p.message)));
  document.querySelectorAll('.problems[data-index]').forEach((list) => {
    list.replaceChildren(...problems.filter((p) => p.index === Number(list.dataset.index)).map((p) => h('li', {}, p.message)));
  });
}

window.addEventListener('beforeunload', (e) => { if (saveTimer) { save(); e.preventDefault(); } });

// ---------- Start ----------

const id = new URLSearchParams(location.search).get('id');
const wanted = id ? await storage.getQuiz(id).catch(() => null) : null;
if (wanted) edit(wanted); else showList().catch(() => {
  app.replaceChildren(h('h1', {}, 'Speichern nicht möglich'), h('p', {}, 'Der Browser sperrt den lokalen Speicher. Öffne die Seite außerhalb des privaten Modus.'));
});
