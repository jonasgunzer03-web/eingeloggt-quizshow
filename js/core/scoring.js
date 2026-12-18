import { RULES } from '../config.js';

/** Grundwert einer Frage: steigt linear, auf 50 gerundet. */
export function baseValue(index, total) {
  if (total <= 1) return RULES.lastValue;
  const raw = RULES.firstValue + (RULES.lastValue - RULES.firstValue) * (index / (total - 1));
  return Math.round(raw / 50) * 50;
}

/** Bonus-Anteil für die aktuelle Streak (inklusive der gerade richtigen Antwort). */
export function streakBonus(streak) {
  const steps = Math.max(0, streak - 1);
  return Math.min(RULES.streakMax, Math.round(steps * RULES.streakStep * 100) / 100);
}

/** grade: 0 = falsch, 1 = ganz richtig, dazwischen = Teilpunkte. */
export function questionPoints({ index, total, grade, streak }) {
  return Math.round(baseValue(index, total) * grade * (1 + streakBonus(streak)));
}
