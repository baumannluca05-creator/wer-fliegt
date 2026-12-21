# Wer fliegt?

Eliminierungs-Quiz für Partys und Streams. Ein Quizmaster stellt reihum schnelle Fragen, danach stimmen alle
geheim auf dem Handy ab, wer die **dümmste** Antwort gegeben hat. Wer gewählt wird, verliert ein Leben. Bei
0 Leben fliegt man raus. Die letzten zwei spielen das Finale.

## Schnellstart (Windows)

1. [Node.js](https://nodejs.org) installieren (LTS, ab Version 18).
2. Im Ordner `wer-fliegt` doppelt auf **`start.bat`** klicken.
   Beim ersten Mal werden die Pakete installiert (dauert ca. 1 Minute).
3. Im Browser **http://localhost:3000/host** öffnen → „Neues Spiel erstellen“.
4. Oben auf **📺 Game Screen** klicken und das Fenster auf TV/Beamer ziehen (F11 = Vollbild).
5. Alle scannen den QR-Code mit dem Handy (gleiches WLAN!) und geben ihren Namen ein.

Ohne `start.bat`: `npm install`, dann `npm start`.

Wenn sich Handys nicht verbinden: Die Windows-Firewall fragt beim ersten Start, ob Node.js im **privaten
Netzwerk** erreichbar sein darf → zulassen.

## Die drei Bildschirme

| Wer | Adresse | Was man sieht |
|---|---|---|
| Quizmaster (Laptop) | `/host` | Frage + Lösung, Bewertung, Abstimmungsstand, Leben ändern |
| Game Screen (TV/Beamer/OBS) | `/screen/<code>` | Spieler, Leben, Timer, wer dran ist, Hall of Shame, Rauswurf, Sieger |
| Handys | `/` oder QR-Code | Beitritt mit Name, „Du bist dran“, geheime Abstimmung |

Der Game Screen ist eine feste 1920×1080-Bühne und skaliert auf jede Fenstergröße.
**OBS:** Browserquelle mit dem „OBS-Link“ aus dem Host-Menü, Breite 1920, Höhe 1080, „Audio über OBS steuern“
an. `?obs` blendet den „Sound aktivieren“-Hinweis aus.

## Tastenkürzel (Host)

| Taste | Wirkung |
|---|---|
| <kbd>R</kbd> | richtig |
| <kbd>F</kbd> | falsch → Antwortfeld öffnet sich, Antwort eintippen, <kbd>Enter</kbd> speichert |
| <kbd>N</kbd> | keine Antwort |
| <kbd>Leertaste</kbd> | nächste Frage (unbewertet = keine Antwort) |
| <kbd>P</kbd> | Pause / weiter |
| <kbd>Enter</kbd> | Hauptaktion der Phase: Runde starten, Abstimmung starten, auflösen, weiter … |

Die Bewertung lässt sich bis zur nächsten Frage ändern. Tippt man bei „falsch“ eine Antwort ein, die laut
Fragenliste akzeptiert ist, warnt der Host-Screen.

## Ablauf

1. **Lobby:** 3–10 Spieler, Reihenfolge per ▲▼ oder „Mischen“ (= Fragereihenfolge).
2. **Runde:** Timer (Standard 3:00) starten, Fragen gehen reihum an alle Lebenden, der Startspieler wechselt
   jede Runde. Läuft die Zeit ab, darf die aktuelle Frage noch beantwortet werden.
3. **Rückblick:** Game Screen zeigt pro Spieler richtig/falsch und alle falschen Antworten im Wortlaut.
4. **Abstimmung:** auf den Handys, anonym (Standard) oder offen, man darf sich selbst wählen und bis zur
   Auflösung umentscheiden. Der Host sieht nur, *wer* schon abgestimmt hat. Auflösung automatisch, sobald alle
   abgestimmt haben, oder per Knopf.
5. **Gleichstand:** Stichwahl nur zwischen den Gleichstehenden, danach entscheidet der Host.
6. **Urteil:** Name groß, Herz zerbricht, Sound. Bei 0 Leben raus (ausgegraut, keine Fragen, keine Stimme –
   außer „Geister stimmen mit“ ist an).
7. **Finale (letzte 2):** abwechselnd je 5 Fragen, wer mehr richtig hat, gewinnt; früh entschieden, wenn
   uneinholbar; bei Gleichstand Sudden Death. Sieger-Screen mit Konfetti.

## Einstellungen

Startleben 1–5 · Rundendauer 1–5 min · Antwortzeit aus/5–20 s · Abstimmung anonym/offen · Auto-Auflösung ·
Geister · Frage auf dem Game Screen zeigen (Standard aus) · Finale 3/5/7/10 Fragen · Kategorien und
Schwierigkeit an/aus (Standard: mittel + schwer, „leicht“ zuschaltbar). Leben lassen sich jederzeit in der Spielerliste mit − / + ändern (Bonusleben).

## Fragen

656 eingebaute Fragen in 9 Kategorien (Geografie, Geschichte, Naturwissenschaft, Sport, Popkultur,
Essen & Trinken, Sprache, Mathe, Stream-Klassiker) – 266 leicht, 262 mittel, 128 schwer. Keine Frage kommt in einem Spiel doppelt.

**Editor:** `/editor` (auch aus dem Host-Menü) – suchen, filtern, bearbeiten, löschen, neu anlegen,
Export als CSV/JSON, „Standard wiederherstellen“.

**Import CSV** (Trennzeichen `;` oder `,`, Kopfzeile optional):

```csv
frage;antwort;alternativen;kategorie;schwierigkeit
Wie heißt die Hauptstadt von Peru?;Lima;;Geografie;leicht
Wie viele Beine hat ein Käfer?;6;sechs|Sechs;natur;1
```

**Import JSON:**

```json
[{ "q": "Wie heißt die Hauptstadt von Peru?", "a": "Lima", "alt": [], "cat": "geografie", "diff": 1 }]
```

Eigene Änderungen liegen in `server/data/fragen.json` (nicht im Git). Den Standardpool pflegt man in
`server/data/fragen-quelle.txt` und erzeugt daraus mit `node server/data/build-fragen.js` die
`fragen-standard.json`.

## Auf einem Server betreiben

Läuft auf jedem Node-Hoster (Render, Railway, Fly.io, eigener VPS):

```bash
npm install && npm run build
PORT=8080 PUBLIC_URL=https://quiz.example.de EDITOR_PASSWORD=geheim node server/index.js
```

- `PUBLIC_URL`: Adresse für QR-Code und Join-Link (sonst wird die WLAN-IP genommen)
- `EDITOR_PASSWORD`: schützt den Fragen-Editor (sonst offen – im Heim-WLAN okay)
- Spielstände liegen nur im Arbeitsspeicher; ein Neustart beendet laufende Spiele. Leere Räume verschwinden
  nach 12 Stunden.

## Entwicklung

```bash
npm run dev     # Server (3000) + Vite mit Hot Reload (5173) → http://localhost:5173/host
npm test        # Spiellogik-Tests
```

### Struktur

```
server/
  index.js        Express (App, Fragen-API, QR) + Socket.IO
  rooms.js        Räume mit 4-stelligem Code, Fragenauswahl
  game.js         Spiellogik als Zustandsmaschine (ohne Netzwerk, testbar)
  questions.js    Fragen-Speicher, CSV/JSON-Import, Antwortvergleich
  data/           fragen-quelle.txt → fragen-standard.json
client/src/
  host/           Host-Steuerung, Einstellungen, Fragen-Editor
  screen/         Game Screen (1920×1080)
  player/         Handy-Ansicht
  components/     Herzen, Countdown-Ring, Konfetti, Logo, Bühne
  sound.js        alle Sounds live per Web Audio erzeugt (keine Dateien)
test/             node:test
```

### Datenmodell

Der Server ist die einzige Wahrheit. Jede Rolle bekommt per Socket.IO nur ihre eigene Sicht (`hostView`,
`screenView`, `playerView`): Lösungen nur beim Host, Stimmen erst nach der Auflösung.

```
Raum   { code, hostToken, settings, players[], phase, roundNo, startPlayerId,
         round { endsAt, timeUp, paused, current { playerId, question, result, given }, log[] },
         vote { kind: main|runoff, candidates[], votes{voter→target}, tally, tied },
         elimination, final { players[2], perPlayer, log[], suddenDeath }, winnerId, usedQuestionIds }
Spieler{ id, token, name, lives, out, connected }
Frage  { id, q, a, alt[], cat, diff: 1|2|3 }

Phasen: lobby → round-ready → round → review → vote → reveal → (tie → vote → reveal → host-decide)
        → elimination → round-ready … → final-ready → final → winner
```

Handys und Host merken sich ihr Token im Browser und melden sich nach einem Verbindungsabbruch (oder Neuladen)
automatisch wieder an.
