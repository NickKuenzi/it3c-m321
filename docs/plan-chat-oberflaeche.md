# Umsetzungsplan: Chat-Oberfläche

Grundlage: `docs/spec-chat-oberflaeche.md`

## Arbeitsweise

Die KI schreibt den Code, Schritt für Schritt nach diesem Plan. Pro Schritt bekommt sie genau den Auftrag, der hier steht. Ich lese, was sie liefert, teste im Browser und mit den Tests und korrigiere, bevor ich committe. Was ich geprüft und geändert habe, trage ich nach dem Schritt unter «Geprüft und korrigiert» ein.

Jeder Schritt ist ein eigener Commit. Commits mit Code der KI tragen die Zeile `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

Dieser Plan wird vor dem ersten Schritt gepusht. Danach ändere ich nichts mehr am bestehenden Text. Muss ich umplanen, bleibt der alte Text stehen und die Änderung kommt unten unter «Änderungen am Plan» dazu, mit Grund und in einem eigenen Commit.

## Übersicht

| # | Schritt | Szenario |
|---|---|---|
| 1 | Verlauf-Endpunkt `GET /messages` im chat-service | S2 |
| 2 | gateway mit nginx als einziger offener Port | S1 |
| 3 | Startbildschirm, Räume und Verlauf anzeigen | S2, S6 |
| 4 | Nachricht senden mit Fehlerbehandlung | S6, S7 |
| 5 | Live-Stream, Raumwechsel und Neuverbindung ohne Doppelte | S3, S4, S5 |
| 6 | README und Abschlusskontrolle | S1, S8 |
| 7 | Extra: Smileys | Kapitel 6 |

**Warum diese Reihenfolge:**

Zuerst kommt der fehlende Teil im Backend, weil die Oberfläche ohne Verlauf nichts anzeigen kann. Danach der gateway, denn erst über ihn erreicht der Browser den chat-service. Dann baue ich die Oberfläche von einfach nach schwierig: zuerst nur anzeigen, dann senden, dann live empfangen mit allen Sonderfällen. Das Extra kommt zum Schluss, damit es keines der acht Szenarien gefährdet.

---

## Schritt 1: Verlauf-Endpunkt `GET /messages` im chat-service

**Ziel:** Der chat-service liefert unter `GET /messages?roomId=…` die letzten 100 Nachrichten eines Raums aus PostgreSQL, die älteste zuerst, im selben JSON-Format wie im Stream. Ungültige `roomId` ergibt 400, ist PostgreSQL nicht erreichbar, 503. Der chat-service liest nur, er schreibt nie in die Datenbank.

**Warum an dieser Stelle:** Ohne Verlauf kann die Oberfläche beim Betreten eines Raums und nach einem Neustart nichts anzeigen (S2, S5). Der Endpunkt hängt von nichts Neuem ab und lässt sich allein testen.

**Auftrag an die KI:** Ergänze im chat-service einen Endpunkt `GET /messages?roomId=…`, der die letzten 100 Nachrichten eines Raums aus der Tabelle `message` in PostgreSQL liest und sie chronologisch, die älteste zuerst, im JSON-Format von `ChatMessage` zurückgibt. Verwende `JdbcTemplate`, der chat-service liest nur. Eine ungültige `roomId` ergibt 400, eine nicht erreichbare Datenbank 503. Die Live-Zustellung aus Bewertung 2 darf nicht von der Datenbank abhängig werden: Ist PostgreSQL weg, müssen `POST /messages` und `GET /stream` weiter funktionieren. Gib dem chat-service in `docker-compose.yml` die vorhandenen `POSTGRES_*`-Variablen. Schreibe einen Integrationstest mit Testcontainers. Halte dich an die `CLAUDE.md` und an Abschnitt 4.2 der Spezifikation.

**Test:** Integrationstest mit echtem PostgreSQL (Testcontainers): Nachrichten von zwei Räumen in die Tabelle schreiben; der Endpunkt liefert nur die des gewünschten Raums, die älteste zuerst, höchstens 100. Ungültige `roomId` ergibt 400. Alle bisherigen Tests bleiben grün (`mvn -pl chat-service -am test`).

**Commit:** `feat: Verlauf eines Raums ueber GET /messages lesen`

**Geprüft und korrigiert:** Test `mvn -pl chat-service -am test` grün (39 Tests, davon 6 neue: 5 in
`HistoryControllerIntegrationTest`, 1 in `MessageExceptionHandlerTest`). In `MessageHistory` kontrolliert:
Die innere Abfrage holt die 100 neuesten Nachrichten des Raums, die äussere dreht sie um, damit die
älteste zuerst kommt (Spezifikation 4.2). Der chat-service liest nur, es gibt kein INSERT. Ungültige
oder fehlende `roomId` gibt 400, Datenbank weg gibt 503 über `MessageExceptionHandler`. In
`docker-compose.yml` bekommt der chat-service die `POSTGRES_*`-Variablen, aber bewusst kein
`depends_on` auf postgres, damit die Live-Zustellung auch ohne Datenbank startet. Die KI hat den
Endpunkt in eine eigene Klasse `HistoryController` gelegt statt in `MessageController`, weil Senden
über RabbitMQ und Lesen über PostgreSQL zwei verschiedene Wege sind. Das habe ich übernommen.

---

## Schritt 2: gateway mit nginx als einziger offener Port

**Ziel:** Ein neuer Dienst `gateway` (nginx) veröffentlicht als einziger Port 8080. Er liefert die Dateien aus `web-ui/` aus und leitet `/api/` intern an `http://chat-service:8080/` weiter. Für den Stream ist das Puffern ausgeschaltet, HTTP/1.1 eingestellt und das Zeitlimit erhöht. nginx löst den Namen `chat-service` über den Docker-DNS `127.0.0.11` immer neu auf.

**Warum an dieser Stelle:** Der Browser darf nur `localhost:8080` erreichen. Alles, was danach kommt, läuft über den gateway. Darum muss er stehen, bevor die Seite etwas vom Server holt.

**Auftrag an die KI:** Erstelle im Ordner `gateway/` ein Dockerfile auf Basis von nginx und eine nginx-Konfiguration nach Abschnitt 3 der Spezifikation. nginx liefert die Dateien aus `web-ui/` aus und leitet alles unter `/api/` an `http://chat-service:8080/` weiter, wobei `/api` im Pfad wegfällt. Für `/api/stream` schalte das Puffern aus, verwende HTTP/1.1 und ein langes Zeitlimit, damit SSE-Ereignisse sofort ankommen und die Verbindung offen bleibt. Damit nginx nach einem Neustart des chat-service die neue IP findet, verwende den Docker-DNS `127.0.0.11` mit kurzer Gültigkeit. Ergänze den Dienst `gateway` in `docker-compose.yml` als einzigen Dienst mit `ports: "8080:8080"`. Lege in `web-ui/` eine einfache `index.html` als Platzhalter an. Kommentiere jede Einstellung in der nginx-Konfiguration kurz mit ihrem Grund. Halte dich an die `CLAUDE.md`.

**Test:** `docker compose up -d --build`, dann: `docker compose ps` zeigt nur beim gateway einen Port (8080); `http://localhost:8080` zeigt die Platzhalterseite; `curl "http://localhost:8080/api/messages?roomId=<uuid>"` liefert `[]` oder den Verlauf; `curl -N "http://localhost:8080/api/stream?roomId=<uuid>"` zeigt sofort `:connected` und eine gesendete Nachricht ohne Verzögerung.

**Commit:** `feat: gateway liefert die Seite aus und leitet /api an den chat-service weiter`

**Geprüft und korrigiert:** `docker compose up -d --build` startet alle Dienste, `docker compose ps`
zeigt nur beim gateway einen Port (`0.0.0.0:8080->8080`), alle anderen nur interne Ports (S1).
`http://localhost:8080` zeigt die Platzhalterseite. Über den gateway geprüft: `GET /api/messages`
liefert 200 mit einer Liste, eine ungültige `roomId` 400; `GET /api/stream` antwortet sofort mit
`text/event-stream` und `:connected`; eine Nachricht per `POST /api/messages` (202) kam nach etwa
0,1 s im Stream an und stand danach im Verlauf. Damit ist das Puffern wirklich aus. Beim ersten
Start ist PostgreSQL abgestürzt, weil auf diesem Rechner die `.env` fehlte; mit
`copy .env.example .env` lief es. In `nginx.conf` kontrolliert: `/api/` wird ohne `/api` an
`chat-service:8080` weitergegeben, der Name wird über den Docker-DNS `127.0.0.11` immer neu
aufgelöst. Die KI hat in die nginx-Konfiguration zu jeder Einstellung den Grund geschrieben, das
habe ich so übernommen.

---

## Schritt 3: Startbildschirm, Räume und Verlauf anzeigen

**Ziel:** Die Seite zeigt den Startbildschirm (Name eingeben, nicht leer), danach den Chatbildschirm mit der festen Raumliste. Beim Wählen eines Raums lädt sie den Verlauf und zeigt jede Nachricht mit Absender und Uhrzeit (`HH:mm`), die älteste oben, eigene rechts und fremde links. Text wird immer mit `textContent` eingesetzt, lange Wörter brechen um. Dazu kommt das Test-Werkzeug für die Oberfläche und der Test zu S6.

**Warum an dieser Stelle:** Anzeigen ist die Grundlage für alles Weitere: Senden und Live-Empfang zeigen ihre Nachrichten mit derselben Funktion an. Darum muss diese Funktion sicher sein (S6), bevor fremder Text live hereinkommt.

**Auftrag an die KI:** Baue in `web-ui/` die Seite aus `index.html`, `style.css` und JavaScript nach Abschnitt 5.1 bis 5.5 der Spezifikation, ohne Bibliothek und ohne Build-Werkzeug. Trenne die Logik, die man testen kann (Nachricht als Element bauen, Uhrzeit formatieren, eigene Nachricht erkennen), in eine eigene Datei als ES-Modul, damit Tests sie ohne Browser laden können. Setze jeden Text vom Server nur mit `textContent` ein, nie mit `innerHTML`. Lange Wörter sollen mit `overflow-wrap: anywhere` umbrechen. Jedes Fenster erzeugt beim Start mit `crypto.randomUUID()` seine `senderId`. Richte für die Oberfläche Tests mit dem eingebauten Test-Runner von Node.js und `jsdom` ein, die in Docker laufen, sodass auf dem Rechner nur Docker nötig ist und `node_modules` nicht ins Repo kommt; ein Befehl startet alle Tests. Schreibe den Test, dass `<img src=x onerror=alert(1)>` als Text erscheint und kein Element `img` entsteht. Kommentar über jeder Funktion, sprechende Namen. Halte dich an die `CLAUDE.md`.

**Test:** Test-Befehl der Oberfläche grün, mit dem Test zu S6. Im Browser: Name eingeben, Raum wählen, der Verlauf erscheint mit Absender und Uhrzeit, die älteste oben (S2). Leerer Name lässt sich nicht bestätigen.

**Commit:** `feat: Startbildschirm, Raumliste und Verlauf in der Oberflaeche`

**Geprüft und korrigiert:** `docker compose run --rm --build web-ui-tests` grün (6 Tests in
`web-ui/tests/chat.test.js`, darunter der Test zu S6: `<img src=x onerror=alert(1)>` erscheint als
Text, es entsteht kein Element `img`). Im Browser unter `http://localhost:8080`: «Beitreten» ist
gesperrt, solange kein Name oder nur Leerzeichen dasteht; mit Name öffnet sich der Chatbildschirm,
Raum «Allgemein» zeigt den Verlauf mit Absender und Uhrzeit (S2), fremde Nachricht links. In
`chat.js` kontrolliert: Text vom Server nur mit `textContent`, nie mit `innerHTML`. Die KI hat die
testbare Logik in `chat.js` getrennt von `app.js`, damit die Tests sie ohne Browser laden können, und
die Räume «Allgemein» und «Projekt» mit denselben IDs wie Raum A und B aus Bewertung 2 angelegt.
Beides übernommen. Beim ersten Öffnen zeigte der Browser noch die alte Platzhalterseite aus seinem
Zwischenspeicher; nach dem Neuladen ohne Zwischenspeicher war die neue Seite da.

---

## Schritt 4: Nachricht senden mit Fehlerbehandlung

**Ziel:** Über das Eingabefeld wird eine Nachricht mit `POST /api/messages` gesendet. Der Senden-Knopf ist gesperrt, solange das Feld leer ist oder nur Leerzeichen enthält. Das Feld wird erst bei 202 geleert. Bei jedem Fehler (400, 502, 503, kein Netz) bleibt der Text stehen und eine verständliche Meldung erscheint.

**Warum an dieser Stelle:** Anzeigen funktioniert. Als Nächstes muss man schreiben können. Senden lässt sich ohne Live-Stream prüfen: Die Nachricht erscheint nach dem Neuladen im Verlauf.

**Auftrag an die KI:** Ergänze die Oberfläche um das Senden nach Abschnitt 4.3 und 5.6 (S6, S7) der Spezifikation. Der Senden-Knopf ist gesperrt, solange das Eingabefeld leer ist oder nur Leerzeichen enthält. Senden auch mit Enter. Leere das Eingabefeld erst, wenn der Server mit 202 antwortet. Bei jedem anderen Ergebnis, auch wenn gar keine Antwort kommt, bleibt der Text im Feld und eine verständliche Fehlermeldung erscheint; sie verschwindet beim nächsten erfolgreichen Senden. Schreibe einen Test für die Prüfung «Text ist leer oder nur Leerzeichen». Kommentar über jeder Funktion. Halte dich an die `CLAUDE.md`.

**Test:** Test-Befehl der Oberfläche grün. Im Browser: Senden, Neuladen, die Nachricht steht im Verlauf. Leeres Feld: Knopf gesperrt. `docker compose stop chat-service`, dann senden: Meldung erscheint, Text bleibt; `docker compose start chat-service`, nochmals senden: klappt (S7).

**Commit:** `feat: Nachrichten senden, Text bleibt bei Fehler im Eingabefeld`

**Geprüft und korrigiert:** `docker compose run --rm --build web-ui-tests` grün (7 Tests, neu der
Test für die Fehlermeldungen). Im Browser: «Senden» ist bei leerem Feld und bei nur Leerzeichen
gesperrt (S6); nach dem Senden ist das Feld leer und die Nachricht steht in der Datenbank.
`<img src=x onerror=alert(1)>` erscheint im Verlauf als Text, es entsteht kein Element `img`, kein
Alarm; 2000 Zeichen ohne Leerzeichen brechen um, die Seite wird nicht breiter (S6). Eigene
Nachrichten stehen rechts. S7: Nach `docker compose stop chat-service` antwortet der gateway nach
etwa 4 s mit 502, die Meldung «Der Chat-Server ist gerade nicht erreichbar …» erscheint und der
Text bleibt im Feld. Nach `docker compose start chat-service` ging dieselbe Nachricht durch. Die
Prüfung auf leeren Text stand schon seit Schritt 3 in `chat.js` (`isBlank`, dort für den Namen
gebraucht) und hat dort ihren Test; neu in diesem Schritt ist `describeSendError` mit Test.

---

## Schritt 5: Live-Stream, Raumwechsel und Neuverbindung ohne Doppelte

**Ziel:** Die Seite öffnet für den gewählten Raum `GET /api/stream` mit `EventSource` und zeigt neue Nachrichten sofort an. Jede Nachrichten-ID wird nur einmal angezeigt. Beim Raumwechsel wird der alte Stream geschlossen. Der Verbindungsstatus wird angezeigt. Bricht die Verbindung ab und `EventSource` gibt auf, verbindet die Seite selbst in Abständen neu und lädt danach den Verlauf neu. Bei `resync` lädt sie den Verlauf ebenfalls neu.

**Warum an dieser Stelle:** Senden und Anzeigen funktionieren. Jetzt kommt der Teil mit den meisten Sonderfällen. Er braucht beide vorherigen Schritte: Der Stream zeigt mit derselben Funktion an, und für das Neuladen nach einer Unterbrechung braucht es den Verlauf.

**Auftrag an die KI:** Ergänze die Oberfläche um den Live-Empfang nach Abschnitt 4.4, 5.6 (S3, S4, S5) und 5.7 der Spezifikation. Öffne pro Raum eine `EventSource` auf `/api/stream?roomId=…` und zeige jede neue Nachricht sofort an. Merke dir die IDs aller angezeigten Nachrichten und zeige keine ID zweimal an, egal ob sie aus dem Verlauf oder aus dem Stream kommt. Beim Raumwechsel schliesse zuerst den alten Stream, leere die Anzeige, lade den Verlauf des neuen Raums und öffne dann dessen Stream. Zeige «Verbunden» oder «Verbindung unterbrochen». Gibt `EventSource` nach einem Fehler auf, verbinde in Abständen selbst neu und lade nach jeder eigenen Neuverbindung den Verlauf neu, weil die neue Verbindung keine `Last-Event-ID` mitschickt. Bei einem `resync`-Ereignis lade den Verlauf ebenfalls neu. Schreibe den Test, dass dieselbe Nachricht, die zuerst im Verlauf und danach nochmals im Stream oder nach dem Neuladen kommt, nur einmal angezeigt wird. Kommentar über jeder Funktion. Halte dich an die `CLAUDE.md`.

**Test:** Test-Befehl der Oberfläche grün, mit dem Test zu S5. Im Browser mit zwei Fenstern: S3 (je drei Nachrichten, jede erscheint im anderen Fenster nach höchstens 2 s, genau einmal), S4 (drittes Fenster in Raum B sieht nichts aus A; nach Wechsel nach A Verlauf und live), S5 (`docker compose restart chat-service`, währenddessen zwei Nachrichten aus dem anderen Fenster, sobald es wieder senden kann: Anzeige «Verbindung unterbrochen», danach neu verbunden, alle Nachrichten da, keine doppelt).

**Commit:** `feat: Live-Empfang, Raumwechsel und Neuverbindung ohne Doppelte`

**Geprüft und korrigiert:** `docker compose run --rm --build web-ui-tests` grün (9 Tests, neu der
Test zu S5: dieselbe Nachricht aus Verlauf, Stream und neu geladenem Verlauf erscheint genau einmal,
und der Test, dass die Liste nach Zeit sortiert bleibt). Im Browser mit drei Fenstern (Anna, Ben,
Carla) geprüft: S3: je drei Nachrichten von Anna und Ben, jede erschien im anderen Fenster nach
weniger als 0,1 s, ohne Neuladen und genau einmal, eigene rechts. S4: Carla in «Projekt» sah nichts
aus «Allgemein»; nach dem Wechsel nach «Allgemein» hatte sie den ganzen Verlauf und bekam die
nächste Nachricht live; Ben bekam nach seinem Wechsel nach «Projekt» nichts mehr aus «Allgemein»,
der alte Stream ist also geschlossen. S5: Bei `docker compose restart chat-service` zeigten beide
Fenster «Verbindung unterbrochen», danach selbst wieder «Verbunden»; zwei Nachrichten, die Ben
sendete, sobald es wieder ging, kamen bei Anna an; alle 15 Nachrichten einmal, keine doppelt. In
`app.js` kontrolliert: Gibt `EventSource` auf (Zustand CLOSED), verbindet die Seite alle 2 s selbst
neu und lädt danach den Verlauf neu, weil die neue Verbindung keine `Last-Event-ID` hat. Die KI hat
dazu zwei Dinge eingebaut, die nicht im Auftrag standen und die ich übernommen habe: Der Verlauf
wird nach einer Neuverbindung nach 3 s ein zweites Mal geladen, weil der batch-writer in Stapeln
schreibt und eine Nachricht kurz noch fehlen kann; und beim Raumwechsel wird der Stream vor dem
Verlauf geöffnet, damit eine Nachricht genau in diesem Moment nicht verloren geht. Doppelte
verhindert in beiden Fällen die Liste der angezeigten IDs.

---

## Schritt 6: README und Abschlusskontrolle

**Ziel:** Das README sagt, wie man den Stack startet, wie man die Oberfläche öffnet und wie man alle Tests startet. Die Tabelle «Stand» ist nachgeführt. Jede Funktion und Komponente der Oberfläche hat einen Kommentar, `.env` und `node_modules` sind nicht im Repo.

**Warum an dieser Stelle:** Jetzt sind alle Szenarien S1 bis S7 umgesetzt. S8 prüft den Quelltext und das README als Ganzes, das geht erst am Schluss.

**Auftrag an die KI:** Ergänze das README nach Abschnitt 7 der Spezifikation: Start mit `docker compose up -d --build`, Aufruf `http://localhost:8080`, die Befehle für alle Tests (chat-service und Oberfläche) und die Prüfung der Szenarien S1 bis S8. Führe die Tabelle «Stand» nach (gateway und Web-UI vorhanden). Prüfe, dass `.gitignore` `.env` und `node_modules` enthält und dass über jeder Funktion der Oberfläche ein Kommentar steht; ergänze fehlende. Ändere keinen Code ausser Kommentaren. Halte dich an die `CLAUDE.md`.

**Test:** `git ls-files .env node_modules` gibt nichts aus. Auf einem frischen Klon: `.env` aus `.env.example`, `docker compose up -d --build`, `http://localhost:8080` zeigt die Oberfläche, `docker compose ps` zeigt nur beim gateway einen Port (S1). Beide Test-Befehle aus dem README grün.

**Commit:** `docs: README fuer die Chat-Oberflaeche`

**Geprüft und korrigiert:** Das README hat einen neuen Abschnitt «Chat-Oberfläche: starten und
benutzen» mit `.env` anlegen, `docker compose up -d --build`, `http://localhost:8080`, den
Befehlen für beide Testläufe (Oberfläche in Docker und chat-service mit Maven, auch als
Docker-Befehl ohne Java) und einer Kurztabelle zu S1 bis S8. Die Tabelle «Stand» ist nachgeführt
(gateway und web-ui vorhanden, chat-service mit `GET /messages`), Spezifikation und Plan stehen bei
den Dokumenten. Kontrolliert: `.gitignore` enthält `.env` und `node_modules/`, in `web-ui/` gibt
es keinen Ordner `node_modules` (er entsteht nur im Docker-Image der Tests). Über jeder Funktion
in `app.js` und `chat.js` steht ein Kommentar. Am Code wurde in diesem Schritt nichts geändert.

---

## Schritt 7: Extra: Smileys

**Ziel:** Beim Anzeigen werden die Zeichenfolgen aus Kapitel 6 der Spezifikation durch Emojis ersetzt. Gesendet und gespeichert wird der Originaltext. Der Schutz aus S6 bleibt: Das Ergebnis wird weiterhin mit `textContent` eingesetzt.

**Warum an dieser Stelle:** Extras geben keine Punkte und dürfen keines der Szenarien stören. Darum kommen sie erst, wenn S1 bis S8 bestehen.

**Auftrag an die KI:** Ergänze die Anzeige um die Smileys nach Kapitel 6 der Spezifikation. Ersetze die Zeichenfolgen nur beim Anzeigen im Text und setze das Ergebnis weiterhin mit `textContent` ein. Am Senden, am chat-service und an der Datenbank ändert sich nichts. Schreibe Tests: `:)` wird zu 🙂, und `<img src=x onerror=alert(1)> :)` erscheint als Text mit 🙂, ohne Element `img`. Kommentar über jeder Funktion. Halte dich an die `CLAUDE.md`.

**Test:** Test-Befehl der Oberfläche grün. Im Browser: `:) :D (y)` erscheinen als Emojis, in der Datenbank steht der Originaltext. S6 nochmals: kein Alarm.

**Commit:** `feat: Smileys beim Anzeigen als Emojis`

**Geprüft und korrigiert:** `docker compose run --rm --build web-ui-tests` grün (11 Tests, neu
die zwei Tests zu den Smileys). Im Browser mit zwei Fenstern: Anna sendet
`Smileys :) :D (y) ;) <3 :P :(`, bei Ben erscheint «Smileys 🙂 😄 👍 😉 ❤️ 😛 🙁»; in der Datenbank
steht der Originaltext mit den Zeichenfolgen. `<img src=x onerror=alert(1)> :)` erscheint als Text mit
🙂, es entsteht kein Element `img`, kein Alarm (S6 bleibt bestanden). In `chat.js` kontrolliert:
`replaceSmileys` ersetzt nur im Text, das Ergebnis wird weiterhin mit `textContent` eingesetzt; am
chat-service, batch-writer und an der Datenbank wurde nichts geändert.

---

## Änderungen am Plan

### 17.12.2026: Browser soll die Dateien der Oberfläche immer neu prüfen

**Was sich ändert:** Ein zusätzlicher Commit nach Schritt 7. In `gateway/nginx.conf` bekommen die
Dateien der Oberfläche (`location /`) die Antwortzeile `Cache-Control: no-cache`. Der Browser darf
die Dateien weiter zwischenspeichern, muss aber vor jeder Verwendung beim gateway nachfragen, ob
sie noch aktuell sind. Sind sie unverändert, antwortet nginx kurz mit 304 und es wird nichts
nochmals geladen.

**Änderungsgrund:** Beim Prüfen von Schritt 3 gefunden: Nach dem Neubau des gateway zeigte der
Browser noch die alte Platzhalterseite aus seinem Zwischenspeicher, erst nach dem Neuladen ohne
Zwischenspeicher die neue Seite. Bei der Abnahme werden viele Projekte nacheinander unter derselben
Adresse `http://localhost:8080` geöffnet. Ohne diese Zeile könnte der Browser `index.html` oder
`app.js` eines anderen Projekts verwenden, und S1 bis S7 würden mit fremdem Code geprüft.

**Auftrag an die KI:** Ergänze in `gateway/nginx.conf` im Block `location /` die Antwortzeile
`Cache-Control: no-cache`, mit einem Kommentar, warum. Die Blöcke für `/api/` bleiben unverändert.

**Test:** `docker compose up -d --build gateway`, dann im Browser die Antwort auf `/app.js` ansehen:
`Cache-Control: no-cache` steht in den Antwortzeilen. Die Seite funktioniert wie vorher.

**Commit:** `fix: Browser prueft die Dateien der Oberflaeche bei jedem Laden`

**Geprüft und korrigiert:** Nach `docker compose up -d --build gateway` tragen `/`, `/app.js`,
`/chat.js` und `/style.css` die Antwortzeile `Cache-Control: no-cache`; die Antworten unter
`/api/` sind unverändert. Die Seite funktioniert wie vorher: Beitreten, «Verbunden», der Verlauf
von «Allgemein» erscheint. Sonst nichts geändert.
