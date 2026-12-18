# Eingeloggt

**Spielen: https://jonasgunzer03-web.github.io/eingeloggt-quizshow/**

Quizshow für eine Gruppe in einem Raum. Die Fragen laufen auf dem Bildschirm des Hosts, alle anderen antworten am Handy. Niemand muss etwas installieren oder ein Konto anlegen.

## Online stellen (GitHub Pages)

1. Auf GitHub ein neues, öffentliches Repository anlegen und den Inhalt dieses Ordners hochladen.
2. Im Repository **Settings → Pages** öffnen, bei „Branch“ `main` und `/ (root)` wählen, speichern.
3. Nach ein bis zwei Minuten läuft das Spiel unter `https://DEIN-NAME.github.io/REPOSITORY/`. Diesen Link kannst du verschicken.

Alles in einem öffentlichen Repository ist für jeden sichtbar, auch Quizze im Ordner `quizzes/` mitsamt Lösungen und Fotos. Private Quizze besser nur im Editor anlegen und als Datei weitergeben.

## So wird gespielt

1. Der Host öffnet den Link am Laptop, wählt **Quiz hosten** und ein Quiz.
2. Die Spieler scannen den QR-Code und geben ihren Namen ein.
3. Der Host schaltet weiter: Leertaste oder Knopf unten rechts. `M` macht stumm, `F` zeigt Vollbild. In der Lobby entfernt ein Klick auf einen Namen den Spieler.

**Punkte:** Die Fragen steigen von 100 auf 1.000 Punkte. Ab der zweiten richtigen Antwort in Folge gibt es je 10 % Bonus, höchstens 30 %. Falsche Antworten bringen 0 Punkte, niemand scheidet aus. Läuft die Zeit ab, zählt die markierte Antwort auch ohne „Einloggen“.

**Verbindung weg?** Handys verbinden sich von allein neu und behalten ihre Punkte. Lädt der Host die Seite neu, bietet die Quizauswahl „Fortsetzen“ an. Kommt gar keine Verbindung zustande, blockiert meist das WLAN (Gäste-, Schul- und Firmennetze). Dann hilft oft ein Handy-Hotspot für alle.

## Eigene Fragen und Fotos

**Quiz bearbeiten** auf der Startseite. Gespeichert wird automatisch, aber nur in diesem Browser. Fertige Quizze deshalb exportieren: Die Datei enthält auch die Fotos und lässt sich auf jedem Gerät importieren.

Soll ein Quiz fest zum Spiel gehören, die exportierte Datei in `quizzes/` legen und in `quizzes/index.json` eintragen.

## Anpassen

| Was | Wo |
|---|---|
| Punkte, Zeiten, Spielerzahl, eigene Musikdateien | `js/config.js` |
| Farben und Schriften | `css/base.css`, oben |
| Neue Fragetypen | `js/question-types/`, `choice.js` ist die kommentierte Vorlage |
| Eingebaute Musik | `js/audio/engine.js` |
| Andere Verbindung, z. B. Firebase | `js/net/transport.js` |

Ein neuer Fragetyp braucht eine Datei und eine Zeile in `js/question-types/index.js`. Editor, Host und Handys übernehmen ihn automatisch.

## Lokal ausprobieren

Im Projektordner `npm start` ausführen (braucht Python 3) und `http://localhost:8080` öffnen. Mehrere Spieler in einem Browser: `?test` an die Adresse hängen, also `play.html?code=ABCD&test`. Handys im selben WLAN brauchen statt `localhost` die IP-Adresse des Rechners.

`npm test` prüft Spiellogik und Verbindung (braucht Node.js).

## Verwendete Bausteine

PeerJS (MIT), qrcode-generator (MIT), Schrift Barlow (SIL Open Font License). Die Musik ist für dieses Spiel entstanden.
