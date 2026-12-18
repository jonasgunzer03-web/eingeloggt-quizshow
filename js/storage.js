/** Speichert Quizze samt Fotos im Browser (IndexedDB) und merkt sich ein laufendes Spiel. */
import { fromExport, normalizeQuiz } from './core/quiz.js';

const DB_NAME = 'eingeloggt';
const STATE_KEY = 'eingeloggt-spiel';

let dbPromise = null;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('quizzes', { keyPath: 'id' });
      request.result.createObjectStore('session');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { dbPromise = null; reject(request.error); };
  });
  return dbPromise;
}

async function run(store, mode, action) {
  const tx = (await db()).transaction(store, mode);
  return new Promise((resolve, reject) => {
    const request = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

// ---------- Eigene Quizze ----------

export const listQuizzes = async () => (await run('quizzes', 'readonly', (s) => s.getAll()))
  .sort((a, b) => (b.changedAt ?? 0) - (a.changedAt ?? 0));
export const getQuiz = async (id) => {
  const raw = await run('quizzes', 'readonly', (s) => s.get(id));
  return raw ? normalizeQuiz(raw) : null;
};
export const saveQuiz = (quiz) => run('quizzes', 'readwrite', (s) => s.put({ ...quiz, changedAt: Date.now() }));
export const deleteQuiz = (id) => run('quizzes', 'readwrite', (s) => s.delete(id));

// ---------- Mitgelieferte Quizze (Ordner quizzes/) ----------

export async function bundledQuizzes() {
  const response = await fetch('quizzes/index.json', { cache: 'no-cache' });
  if (!response.ok) return [];
  const entries = await response.json();
  const loaded = await Promise.allSettled(entries.map(async ({ file }) => fromExport(await (await fetch(`quizzes/${file}`, { cache: 'no-cache' })).text())));
  loaded.forEach((r, i) => { if (r.status === 'rejected') console.error(`quizzes/${entries[i].file}:`, r.reason); });
  return loaded.filter((r) => r.status === 'fulfilled').map((r) => r.value);
}

// ---------- Laufendes Spiel, damit der Host neu laden kann ----------

export const saveSessionQuiz = (quiz) => run('session', 'readwrite', (s) => s.put(quiz, 'quiz'));
export function saveSessionState(snapshot) {
  localStorage.setItem(STATE_KEY, JSON.stringify({ savedAt: Date.now(), snapshot }));
}
export async function loadSession() {
  try {
    const stored = JSON.parse(localStorage.getItem(STATE_KEY));
    if (!stored || Date.now() - stored.savedAt > 6 * 3600 * 1000) return null;
    const quiz = await run('session', 'readonly', (s) => s.get('quiz'));
    return quiz ? { snapshot: stored.snapshot, quiz: normalizeQuiz(quiz) } : null;
  } catch { return null; }
}
export function clearSession() {
  localStorage.removeItem(STATE_KEY);
}
