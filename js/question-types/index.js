/**
 * Verzeichnis aller Fragetypen.
 *
 * Neuen Typ hinzufügen:
 *   1. choice.js kopieren, z. B. nach schaetzen.js, und anpassen.
 *   2. Hier importieren und in die Liste TYPES eintragen.
 * Editor, Host-Bildschirm und Handys übernehmen ihn dann automatisch.
 * Die Schnittstelle ist in choice.js bei jeder Funktion beschrieben.
 */
import choice from './choice.js';

const TYPES = [choice];

const byId = new Map(TYPES.map((type) => [type.id, type]));

export const allTypes = () => [...byId.values()];
export const getType = (id) => byId.get(id) ?? null;
