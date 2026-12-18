import { RULES } from '../config.js';
import { getType } from '../question-types/index.js';

const FORMAT = 'eingeloggt-quiz';

export function randomId(length = 10) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => 'abcdefghijklmnopqrstuvwxyz012345'[b % 32]).join('');
}

/** Erlaubt sind eingebettete Fotos und Dateien aus dem eigenen quizzes-Ordner. */
function safeImage(value) {
  if (typeof value !== 'string') return null;
  if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
  if (/^quizzes\/[\w\-./ äöüÄÖÜß]+\.(jpe?g|png|webp|gif|svg)$/i.test(value) && !value.includes('..')) return value;
  return null;
}

function seconds(value) {
  const n = Number(value);
  return value !== null && value !== '' && Number.isFinite(n) && n > 0 ? Math.min(300, Math.max(5, Math.round(n))) : null;
}

export function normalizeQuestion(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const typeId = String(source.type ?? 'choice');
  const type = getType(typeId);
  return {
    // Felder unbekannter Typen bleiben erhalten, damit beim Bearbeiten nichts verloren geht.
    ...(type ? type.normalize(source) : source),
    id: typeof source.id === 'string' ? source.id.slice(0, 40) : randomId(),
    type: typeId,
    text: String(source.text ?? '').slice(0, 300),
    image: safeImage(source.image),
    timeLimit: seconds(source.timeLimit),
  };
}

export const createQuestion = (typeId) => normalizeQuestion({ type: typeId });

export function normalizeQuiz(raw) {
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 40) : randomId(),
    title: String(raw.title ?? '').slice(0, 80),
    timeLimit: seconds(raw.timeLimit) ?? RULES.timeLimit,
    questions: (Array.isArray(raw.questions) ? raw.questions : []).map(normalizeQuestion),
  };
}

/** Liste von { index, message }. index null = betrifft das ganze Quiz. */
export function validateQuiz(quiz) {
  const problems = [];
  if (!quiz.title.trim()) problems.push({ index: null, message: 'Der Titel fehlt.' });
  if (!quiz.questions.length) problems.push({ index: null, message: 'Das Quiz braucht mindestens eine Frage.' });
  quiz.questions.forEach((q, index) => {
    if (!q.text.trim()) problems.push({ index, message: 'Der Fragetext fehlt.' });
    const type = getType(q.type);
    if (!type) problems.push({ index, message: `Den Fragetyp „${q.type}“ gibt es in dieser Version nicht.` });
    else type.validate(q).forEach((message) => problems.push({ index, message }));
  });
  return problems;
}

export const toExport = (quiz) => JSON.stringify({ format: FORMAT, version: 1, quiz }, null, 2);

export function fromExport(text) {
  let data = null;
  try { data = JSON.parse(text); } catch { /* unten gemeldet */ }
  if (data?.format !== FORMAT || typeof data.quiz !== 'object' || data.quiz === null) {
    throw new Error('Das ist keine Quiz-Datei aus diesem Spiel.');
  }
  return normalizeQuiz(data.quiz);
}
