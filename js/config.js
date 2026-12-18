// Zentrale Einstellungen. Hier lässt sich das Spiel anpassen, ohne die Logik anzufassen.

export const SHOW_NAME = 'Eingeloggt';

export const RULES = {
  firstValue: 100,      // Punkte der ersten Frage
  lastValue: 1000,      // Punkte der letzten Frage
  streakStep: 0.1,      // Bonus je weiterer richtiger Antwort in Folge
  streakMax: 0.3,       // Obergrenze des Streak-Bonus
  timeLimit: 30,        // Sekunden pro Frage, falls im Quiz nichts anderes steht
  introMs: 4000,        // So lange steht die Frage allein, bevor die Antworten kommen
  maxPlayers: 30,
};

// Eigene Musik statt der eingebauten: Pfad eintragen, z. B. 'audio/lobby.mp3'.
// null = eingebaute Musik.
export const CUSTOM_MUSIC = {
  lobby: null,
  question: null,
  tension: null,
  final: null,
};

// Verbindung. Leer lassen, um den kostenlosen öffentlichen PeerJS-Dienst zu nutzen.
// Für schwierige Netze lässt sich hier ein eigener Server eintragen, siehe
// https://peerjs.com/docs/#peer-options
export const PEER_OPTIONS = {};
