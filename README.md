# M321 — Chat-App (Klasse IT3c)

Lernprojekt zum Modul **M321 Verteilte Systeme / Microservices**. Wir bauen gemeinsam eine
Chat-Anwendung aus mehreren Services, die über eine Message Queue miteinander reden und mit
docker-compose gestartet werden.

## Für Lernende: so startest du

1. Dieses Repository **forken** (Button «Fork» oben rechts).
2. Deinen Fork klonen:
   ```bash
   git clone https://github.com/<dein-benutzername>/it3c-m321.git
   cd it3c-m321
   ```
3. Voraussetzungen installieren: **Java 21**, **Maven**, **Docker Desktop**, **Git**.
4. Lokale Umgebungsdatei anlegen und die Werte anpassen:
   ```bash
   cp .env.example .env
   ```
5. Die Planung lesen (siehe unten) — erst verstehen, dann programmieren.

Alle Aufgaben werden in **deinem Fork** gelöst. Das Original-Repository bleibt die Referenz.

## Chat-Oberfläche: starten und benutzen

Für die Oberfläche braucht es auf dem Rechner **nur Docker**, kein Java, kein Node.js, kein npm.

1. Umgebungsdatei anlegen (nur beim ersten Mal):
   ```bash
   cp .env.example .env            # Windows cmd: copy .env.example .env
   ```
2. Alles bauen und starten:
   ```bash
   docker compose up -d --build
   ```
3. Im Browser **http://localhost:8080** öffnen. Namen eingeben, «Beitreten», links einen Raum
   wählen. Für ein Gespräch ein zweites Browserfenster mit derselben Adresse öffnen und einen
   anderen Namen eingeben.

Der `gateway` (nginx) ist der einzige Dienst mit einem Port nach aussen. Er liefert die Seite aus
und leitet alles unter `/api/` intern an den `chat-service` weiter. Alle Aufrufe der Seite an den
Server stehen in [`docs/spec-chat-oberflaeche.md`](docs/spec-chat-oberflaeche.md), Abschnitt 4.

### Tests

```bash
# Tests der Oberfläche (Node.js-Test-Runner mit jsdom), laufen ganz in Docker
docker compose run --rm --build web-ui-tests

# Tests des chat-service (Java 21 und Maven nötig, Docker für Testcontainers)
mvn -pl chat-service -am test
```

Ohne Java und Maven auf dem Rechner laufen die Tests des chat-service auch in Docker
(Windows cmd, eine Zeile):

```bash
docker run --rm -v "%cd%":/app -v /var/run/docker.sock:/var/run/docker.sock -v "%USERPROFILE%\.m2":/root/.m2 -w /app -e TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal maven:3.9-eclipse-temurin-21 mvn -B -pl chat-service -am test
```

### Szenarien der Oberfläche prüfen

Alle acht Szenarien mit Handgriff und Erwartung stehen in
[`docs/spec-chat-oberflaeche.md`](docs/spec-chat-oberflaeche.md), Abschnitt 7. Kurz:

| Nr | Handgriff | Erwartet |
|---|---|---|
| S1 | frischer Klon, `.env` anlegen, `docker compose up -d --build`, `docker compose ps` | Seite unter http://localhost:8080, nur `gateway` hat einen Port (8080) |
| S2 | Namen eingeben, Raum wählen | Verlauf, älteste oben, mit Absender und Uhrzeit |
| S3 | zwei Fenster, zwei Namen, derselbe Raum, je drei Nachrichten | jede erscheint im anderen Fenster nach höchstens 2 s, genau einmal; eigene rechts, fremde links |
| S4 | drittes Fenster in Raum B, dann Wechsel nach A | in B nichts aus A; nach dem Wechsel Verlauf von A und live |
| S5 | `docker compose restart chat-service`, währenddessen zwei Nachrichten aus dem anderen Fenster, sobald es senden kann | «Verbindung unterbrochen», dann selbst neu verbunden, alle Nachrichten da, keine doppelt |
| S6 | `<img src=x onerror=alert(1)>`, 2000 Zeichen ohne Leerzeichen, leere Nachricht | als Text, kein Alarm; bricht um; leere lässt sich nicht senden |
| S7 | `docker compose stop chat-service`, dann senden | verständliche Meldung, Text bleibt; nach `docker compose start chat-service` lässt er sich senden |
| S8 | Quelltext in `web-ui/` und `gateway/`, dieses README | Kommentar über jeder Funktion; `.env` und `node_modules` nicht im Repo |

## Bauen, testen, starten

```bash
mvn test                         # alle Tests, RabbitMQ und PostgreSQL kommen per Testcontainers
docker compose up -d --build     # RabbitMQ, chat-service, postgres und batch-writer im Netz chat-net
docker compose up -d --scale chat-service=2   # zweite chat-service-Instanz für die Live-Zustellung
```

Nur der `gateway` veröffentlicht einen Port auf den Host (8080). Alle anderen Dienste sind nur im
Docker-Netz `chat-net` erreichbar.

### Szenarien nachstellen

Die Skripte unter `scripts/` laufen in einem kurzlebigen Container im Netz `chat-net`, weil kein
Port nach aussen offen ist. In der Windows-Eingabeaufforderung (cmd) `%cd%` statt `$PWD`:

```bash
# 1000 Nachrichten per POST /messages, Text S3-1, S3-2, ...
docker run --rm --network chat-net --env-file .env -v "$PWD/scripts:/scripts:ro" curlimages/curl sh /scripts/send.sh S3 1000
# dieselbe Nachricht zweimal direkt in chat.persist (Duplikat)
docker run --rm --network chat-net --env-file .env -v "$PWD/scripts:/scripts:ro" curlimages/curl sh /scripts/publish-twice.sh
# erste Nachricht in chat.persist ansehen, ohne sie zu entfernen
docker run --rm --network chat-net --env-file .env -v "$PWD/scripts:/scripts:ro" curlimages/curl sh /scripts/peek-persist.sh

# nachzählen
docker compose exec postgres psql -U chat -d chat -tAc "SELECT count(*) FROM message WHERE content LIKE 'S3-%'"
docker compose exec rabbitmq rabbitmqctl list_queues name messages consumers
```

Alle Szenarien mit Befehl und Erwartung stehen in
[`docs/spec-batch-writer.md`](docs/spec-batch-writer.md), Abschnitt 5.

### Live-Zustellung nachstellen

Jede Instanz heisst im Netz `it3c-m321-chat-service-1`, `-2`, … (`docker compose ps` zeigt die
Namen; bei einem anderen Ordnernamen ändert sich der vordere Teil).

```bash
# Client an Instanz 1, Raum A, 60 s zuhören; zeigt Anzahl und letzte id
docker run --rm --network chat-net --env-file .env -v "$PWD/scripts:/scripts:ro" curlimages/curl sh /scripts/listen.sh it3c-m321-chat-service-1 5e2a9c10-1111-4d7e-8a3b-2c4d6e8f0a1b 60
# 200 Nachrichten gezielt über Instanz 2 in Raum A
docker run --rm --network chat-net --env-file .env -v "$PWD/scripts:/scripts:ro" curlimages/curl sh /scripts/send.sh S3 200 it3c-m321-chat-service-2
# Neuverbindung mit Last-Event-ID (S7)
docker run --rm --network chat-net --env-file .env -v "$PWD/scripts:/scripts:ro" curlimages/curl sh /scripts/listen.sh it3c-m321-chat-service-1 5e2a9c10-1111-4d7e-8a3b-2c4d6e8f0a1b 15 <letzte-id>
# Live-Queues am Exchange chat.delivery
docker compose exec rabbitmq rabbitmqctl list_bindings source_name destination_name
```

Alle Szenarien der Live-Zustellung stehen in
[`docs/spec-live-zustellung.md`](docs/spec-live-zustellung.md), Abschnitt 6.

## Was gebaut wird

| Baustein | Technologie | Aufgabe | Stand |
|---|---|---|---|
| chat-service | Spring Boot 3, Java 21 | Nimmt Nachrichten per `POST /messages` an, legt sie auf Queue und Fanout-Exchange; stellt sie über `GET /stream` (Server-Sent Events) live an alle Clients im Raum zu, mit Nachholen per `Last-Event-ID`; liefert den Verlauf eines Raums über `GET /messages` aus PostgreSQL | vorhanden |
| rabbitmq | RabbitMQ 3.13 | Message Queue zwischen den Services | vorhanden |
| batch-writer | Spring Boot 3, Java 21 | Liest `chat.persist` gebündelt und schreibt in die Datenbank, einziger Schreiber | vorhanden |
| postgres | PostgreSQL 17 | Speichert den Chat-Verlauf (Tabelle `message`) | vorhanden |
| keycloak | Keycloak | Login (OIDC) | folgt |
| gateway | nginx | Einziger nach aussen offener Port (8080); liefert die Oberfläche aus und leitet `/api/` an den chat-service weiter | vorhanden |
| web-ui | HTML, CSS, JavaScript | Chat-Oberfläche im Browser: Name, Räume, Verlauf, Senden, Live-Empfang | vorhanden |

Alles hinter dem gateway läuft in einem internen Docker-Netzwerk und ist von aussen nicht
erreichbar.

## Dokumente

- [`PLANUNG.md`](PLANUNG.md) — Auftrag, Stack, Architektur, Nachrichtenfluss, Queues, Datenmodell,
  Umsetzungsreihenfolge. Das ist die Grundlage für alles Weitere.
- [`docs/design/2026-08-28-chat-app-planung.html`](docs/design/2026-08-28-chat-app-planung.html)
  — grafische Fassung der Planung, lokal im Browser öffnen.
- [`docs/plan-chat-service.md`](docs/plan-chat-service.md) — Schritt-für-Schritt-Plan, nach dem
  der `chat-service` gebaut wurde. Jeder Schritt mit Test.
- [`docs/spec-batch-writer.md`](docs/spec-batch-writer.md) — Spezifikation des `batch-writer`:
  Vertrag, Verhalten bei Duplikat und Ausfall, Abnahmekriterien.
- [`docs/plan-batch-writer.md`](docs/plan-batch-writer.md) — Umsetzungsplan des `batch-writer`,
  ein Commit pro Schritt.
- [`docs/spec-live-zustellung.md`](docs/spec-live-zustellung.md) — Spezifikation der
  Live-Zustellung: Vertrag, Verhalten bei zwei Instanzen, Ausfall und Neuverbindung, Queues.
- [`docs/plan-live-zustellung.md`](docs/plan-live-zustellung.md) — Umsetzungsplan der
  Live-Zustellung mit den Aufträgen an die KI.
- [`docs/spec-chat-oberflaeche.md`](docs/spec-chat-oberflaeche.md) — Spezifikation der
  Chat-Oberfläche: Technologie, Vertrag am gateway, Bildschirme, Verhalten in S1 bis S8, Smileys.
- [`docs/plan-chat-oberflaeche.md`](docs/plan-chat-oberflaeche.md) — Umsetzungsplan der
  Chat-Oberfläche mit den Aufträgen an die KI.
- [`CLAUDE.md`](CLAUDE.md) — Codestil-Regeln für dieses Projekt. Gelten auch für dich.
- [`docs/flipchart-chat-app.png`](docs/flipchart-chat-app.png) — das Flipchart aus der Lektion,
  von dem die Planung ausgeht.

## Codestil, kurz

Der Massstab ist: **kann eine lernende Person jede Zeile vorlesen und sagen, was sie tut?**

- Eine Anweisung pro Zeile, Zwischenresultate in benannte Variablen.
- `for`-Schleife statt Stream, `if` statt verschachteltem Ternary.
- Sprechende Namen in ganzen Wörtern.
- Über jeder Methode ein bis zwei Sätze: was sie tut und warum es sie gibt.
- Kommentare auf Deutsch, als Erklärung an eine Mitlernende.

Die vollständigen Regeln stehen in [`CLAUDE.md`](CLAUDE.md).
