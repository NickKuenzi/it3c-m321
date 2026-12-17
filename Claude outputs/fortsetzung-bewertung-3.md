# Bewertung 3: So geht es weiter, wenn du zurück bist

Abgabe: **Freitag 18.12.2026, 23:59** (Tag `bewertung-3` gepusht).

## Stand

| Schritt | Inhalt | Stand |
|---|---|---|
| Spezifikation, Plan | `docs/` | gepusht |
| 1 Verlauf `GET /messages` | chat-service | gepusht, 39 Tests grün |
| 2 gateway (nginx) | `gateway/`, `docker-compose.yml` | **liegt in deinem Ordner, noch nicht geprüft** |
| 3 Startbildschirm, Räume, Verlauf, UI-Tests | `web-ui/` | fertig vorbereitet |
| 4 Senden mit Fehlermeldung | `web-ui/` | fertig vorbereitet |
| 5 Live-Empfang, Raumwechsel, Neuverbindung | `web-ui/` | fertig vorbereitet |
| 6 README | `README.md` | fertig vorbereitet |
| 7 Smileys | `web-ui/` | fertig vorbereitet |

Die Tests der Oberfläche laufen bei mir grün (11 Tests). Zusätzlich habe ich die ganze Oberfläche
einmal mit nachgebauten Server-Antworten durchgespielt: Beitreten, Verlauf, Live-Nachricht,
`<img …>` bleibt Text, Senden, Fehler mit Text im Feld, Abbruch mit eigener Neuverbindung,
Raumwechsel schliesst den alten Stream. Alles hat funktioniert. **Echt im Browser mit Docker
geprüft ist noch nichts davon**, das machst du.

## Ablauf pro Schritt

Ich lege die Dateien eines Schritts direkt in deinen Ordner. Du prüfst mit den Befehlen unten und
schreibst mir das Ergebnis. Ich trage die Prüfnotiz im Plan ein. Dann eine Zeile für Commit und Push.
Erst danach kommt der nächste Schritt, damit jeder Schritt ein eigener Commit ist.

## Schritt 2: gateway (jetzt)

Zuerst die fehlende `.env` anlegen und alles starten:
```
copy .env.example .env && docker compose up -d --build && docker compose ps
```
- Nur beim `gateway` steht ein Port (`0.0.0.0:8080->8080/tcp`).
- Browser: **http://localhost:8080** zeigt «Die Oberfläche folgt».
```
curl "http://localhost:8080/api/messages?roomId=5e2a9c10-1111-4d7e-8a3b-2c4d6e8f0a1b"
```
- Ergebnis `[]` oder eine Liste von Nachrichten.
```
curl -N "http://localhost:8080/api/stream?roomId=5e2a9c10-1111-4d7e-8a3b-2c4d6e8f0a1b"
```
- Sofort `:connected`, dann mit Ctrl+C beenden.

Commit, sobald ich die Prüfnotiz eingetragen habe:
```
git add -A && git commit -m "feat: gateway liefert die Seite aus und leitet /api an den chat-service weiter" --trailer "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push
```

## Schritt 3: Startbildschirm, Räume, Verlauf

```
docker compose run --rm --build web-ui-tests
```
- Am Ende `# pass 6`, `# fail 0`.
```
docker compose up -d --build gateway
```
- Browser (Ctrl+F5): Name eingeben, «Beitreten», Raum «Allgemein» zeigt den Verlauf, älteste
  oben, mit Absender und Uhrzeit. Ohne Name ist «Beitreten» gesperrt.

## Schritt 4: Senden

Tests wie oben (`# pass 7`), dann `docker compose up -d --build gateway`.
- Text senden: Feld wird leer. Nach F5 steht die Nachricht im Verlauf.
- Leeres Feld oder nur Leerzeichen: «Senden» gesperrt.
- `docker compose stop chat-service`, dann senden: Meldung erscheint, Text bleibt im Feld.
  `docker compose start chat-service`, kurz warten, nochmals senden: klappt.

## Schritt 5: Live, Raumwechsel, Neuverbindung

Tests wie oben (`# pass 9`), dann `docker compose up -d --build gateway`. Zwei Browserfenster:
- **S3:** je drei Nachrichten, jede erscheint im anderen Fenster sofort, genau einmal; eigene
  rechts (blau), fremde links.
- **S4:** drittes Fenster in «Projekt»: nichts aus «Allgemein». Dann auf «Allgemein» wechseln:
  Verlauf da und live.
- **S5:** `docker compose restart chat-service`. Oben rechts «Verbindung unterbrochen». Sobald das
  andere Fenster wieder senden kann, zwei Nachrichten senden. Danach steht wieder «Verbunden», alle
  Nachrichten sind da, keine doppelt.

## Schritt 6: README

Nur lesen: Abschnitt «Chat-Oberfläche: starten und benutzen». Dazu:
```
git ls-files .env node_modules
```
- Gibt nichts aus.

## Schritt 7: Smileys

Tests wie oben (`# pass 11`), dann `docker compose up -d --build gateway`.
- `:) :D (y)` erscheinen als 🙂 😄 👍.
- `<img src=x onerror=alert(1)> :)` erscheint als Text mit 🙂, kein Alarm.

## Am Schluss: frischer Klon und Tag

Schritte zum Schluss gebe ich dir dann einzeln: frischer Klon, `.env`, `docker compose up -d --build`,
S1–S8 von Hand, beide Test-Befehle, dann `git tag bewertung-3 && git push origin bewertung-3`.
