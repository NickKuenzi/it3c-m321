# Spezifikation: Chat-Oberfläche

## 1. Zweck und Abgrenzung

Die Chat-Oberfläche ermöglicht es Benutzern, über einen Webbrowser miteinander zu kommunizieren. Beim Öffnen der Seite kann der Benutzer seinen Namen eingeben und einen Chatraum auswählen. Anschliessend werden die bisherigen Nachrichten des ausgewählten Raums angezeigt. Neue Nachrichten können geschrieben und versendet werden. Eingehende Nachrichten erscheinen automatisch und ohne Aktualisieren der Webseite.

Die Oberfläche umfasst folgende Funktionen:
- Eingabe eines Benutzernamens.
- Auswahl eines vorhandenen Chatraums.
- Anzeige des Nachrichtenverlaufs.
- Versenden von Nachrichten.
- Live-Empfang neuer Nachrichten.
- Anzeige des Verbindungsstatus.
- Darstellung von Smileys.

Nicht Bestandteil dieser Umsetzung sind eine Benutzeranmeldung mit Keycloak, das Erstellen und Verwalten von Räumen, eine Mitgliederverwaltung oder eine JavaFX-Anwendung.

Für die Anzeige des Nachrichtenverlaufs ist eine Erweiterung des Backends notwendig. Bisher existiert kein entsprechender Endpunkt im chat-service. Deshalb wird `GET /messages` ergänzt, welcher die gespeicherten Nachrichten aus PostgreSQL liest. Diese Funktion wird benötigt, damit Benutzer beim Betreten eines Raums und nach einem Neustart des chat-service den bisherigen Nachrichtenverlauf laden können.

## 2. Technologie

Für die Umsetzung der Benutzeroberfläche werden HTML, CSS und JavaScript ohne Build-Werkzeug verwendet. Diese Technologien eignen sich, weil sie direkt im Browser laufen, kein npm benötigen und mit wenig Code umgesetzt werden können. Die Webseite wird durch nginx im gateway-Container ausgeliefert, wodurch kein zusätzlicher Container benötigt wird.

## 3. Aufbau

Die Anwendung besteht aus mehreren Containern, welche unterschiedliche Aufgaben übernehmen.

| Container | Aufgabe |
|---|---|
| gateway | nginx, liefert die Webseite aus und leitet API-Anfragen weiter |
| chat-service | Verarbeitet Nachrichten, den Nachrichtenverlauf und die Live-Verbindungen |
| RabbitMQ | Verteilt Nachrichten zwischen den Instanzen |
| PostgreSQL | Speichert die Nachrichten dauerhaft |

Nur der gateway-Container veröffentlicht einen Port nach aussen. Dieser ist über Port `8080` erreichbar. Die anderen Container sind ausschliesslich intern im Docker-Netzwerk erreichbar.

Der grundsätzliche Aufbau sieht folgendermassen aus:

Browser → gateway → chat-service → RabbitMQ / PostgreSQL

Die Dateien der Benutzeroberfläche befinden sich im Ordner `web-ui/`. Dort liegen die HTML-, CSS- und JavaScript-Dateien. Im Ordner `gateway/` befinden sich das Dockerfile und die nginx-Konfiguration.

Der Browser kommuniziert ausschliesslich mit dem gateway unter `http://localhost:8080`. nginx leitet Anfragen unter `/api/` intern an `http://chat-service:8080` weiter. Dieses Verfahren wird Reverse Proxy genannt. Der chat-service muss dadurch keinen eigenen Port nach aussen veröffentlichen.

CORS ist nicht notwendig, weil sowohl die Webseite als auch die API über dieselbe Origin erreichbar sind. Für den Browser ist es somit dieselbe Adresse mit demselben Schema, Host und Port.

Für den Live-Stream muss nginx speziell konfiguriert werden. Standardmässig kann nginx Antworten puffern, wodurch SSE-Nachrichten verspätet beim Browser ankommen. Deshalb wird `proxy_buffering off` eingestellt. Zusätzlich wird HTTP/1.1 für die Weiterleitung verwendet und das Zeitlimit für `/api/stream` erhöht, damit lange Verbindungen bestehen bleiben.

Damit nginx nach einem Neustart des chat-service weiterhin die richtige Container-IP verwendet, wird der Docker-DNS-Resolver `127.0.0.11` eingerichtet. So kann nginx den Namen `chat-service` erneut auflösen, wenn sich dessen IP-Adresse ändert.

## 4. Vertrag

Die Benutzeroberfläche kommuniziert über HTTP und SSE mit dem chat-service. Alle Anfragen laufen über den gateway.

### 4.1 API-Endpunkte

| Zweck | Methode und Pfad am gateway | Interne Weiterleitung |
|---|---|---|
| Webseite laden | `GET /` | nginx liefert index.html |
| CSS laden | `GET /style.css` | nginx liefert CSS |
| JavaScript laden | `GET /app.js` und weitere JavaScript-Dateien | nginx liefert die JavaScript-Dateien |
| Nachrichtenverlauf | `GET /api/messages?roomId=...` | `GET /messages?roomId=...` |
| Nachricht senden | `POST /api/messages` | `POST /messages` |
| Live-Nachrichten | `GET /api/stream?roomId=...` | `GET /stream` |

### 4.2 Nachrichtenverlauf

Beim Betreten eines Chatraums sendet die Webseite eine GET-Anfrage an `/api/messages` und übergibt die Raum-ID als Parameter.

Der chat-service liest die letzten 100 Nachrichten des ausgewählten Raums aus PostgreSQL. Die Nachrichten werden anschliessend in chronologischer Reihenfolge zurückgegeben, damit die älteste Nachricht zuerst angezeigt wird.

Eine Nachricht besitzt folgendes JSON-Format:

```json
{
  "id": "uuid",
  "roomId": "uuid",
  "senderId": "uuid",
  "senderName": "Nick",
  "content": "Hallo zusammen",
  "sentAt": "2026-12-17T17:30:00Z"
}
```

Die Felder haben folgende Bedeutung:

- `id`: Eindeutige ID der Nachricht.
- `roomId`: ID des Chatraums.
- `senderId`: Eindeutige ID des Absenders.
- `senderName`: Angezeigter Name des Absenders.
- `content`: Inhalt der Nachricht.
- `sentAt`: Zeitpunkt, an dem die Nachricht erstellt wurde.

Bei einer erfolgreichen Anfrage wird HTTP 200 zurückgegeben. Bei einer ungültigen Raum-ID wird HTTP 400 zurückgegeben. Falls PostgreSQL nicht erreichbar ist, liefert der Endpunkt HTTP 503.

Der neue Endpunkt liest ausschliesslich aus PostgreSQL. Das Schreiben in die Datenbank bleibt weiterhin Aufgabe des batch-writer. Dadurch wird die bestehende Architektur nicht verändert.

Wenn PostgreSQL nicht verfügbar ist, kann der Nachrichtenverlauf vorübergehend nicht geladen werden. Die Live-Zustellung über RabbitMQ bleibt davon unabhängig.

### 4.3 Nachricht senden

Zum Versenden einer Nachricht wird eine POST-Anfrage an `/api/messages` geschickt.

Der Request enthält folgende Daten:

```json
{
  "roomId": "uuid",
  "senderId": "uuid",
  "senderName": "Nick",
  "content": "Hallo zusammen"
}
```

Bei erfolgreicher Annahme antwortet der Server mit HTTP 202 Accepted. Bei ungültigen oder leeren Nachrichten wird HTTP 400 zurückgegeben. Bei einem nicht verfügbaren Dienst kann HTTP 503 zurückgegeben werden.

### 4.4 Live-Stream

Für den Empfang neuer Nachrichten wird Server-Sent Events (SSE) verwendet. Die Webseite öffnet dazu eine Verbindung über `GET /api/stream?roomId=...`.

Der Server sendet die Nachrichten als SSE-Ereignisse. Dabei enthält `id:` die eindeutige Nachrichten-ID und `data:` die Nachricht im JSON-Format.

Wenn der Server die zuletzt empfangene Nachrichten-ID nicht mehr kennt, wird ein `resync`-Ereignis gesendet. Die Webseite lädt daraufhin den Nachrichtenverlauf erneut.

### 4.5 Umgebungsvariablen

Die vorhandenen `POSTGRES_*`-Variablen werden auch dem chat-service in der `docker-compose.yml` zur Verfügung gestellt. Dadurch sind keine zusätzlichen Variablen in der `.env.example` notwendig, sofern die benötigten PostgreSQL-Werte dort bereits vorhanden sind.

## 5. Bildschirme und Verhalten

### 5.1 Startbildschirm

Beim Öffnen der Webseite erscheint eine Startseite. Der Benutzer kann dort seinen gewünschten Namen eingeben und anschliessend dem Chat beitreten.

```text
+--------------------------------+
|             CHAT               |
|                                |
|  Willkommen im Chat            |
|                                |
|  Dein Name:                    |
|  [ Nick                     ]  |
|                                |
|        [ Beitreten ]           |
|                                |
+--------------------------------+
```

Der Benutzername darf nicht leer sein. Nach dem Beitreten wird die Chat-Oberfläche geöffnet.

### 5.2 Chatbildschirm

Nach dem Beitreten wird die Hauptoberfläche angezeigt. Links befindet sich die Raumliste. In der Mitte werden die Nachrichten mit Absender und Uhrzeit angezeigt. Am unteren Rand befindet sich das Eingabefeld mit dem Senden-Button.

```text
+-------------------------------------------+
| CHAT                      ● Verbunden     |
+-------------+-----------------------------+
| Räume       |                             |
|             | Nick          14:30         |
| Allgemein   | Hallo zusammen              |
| Projekt     |                             |
| Freizeit    | Liam          14:31         |
|             |           Wie geht's?       |
|             |                             |
|             | Nick          14:32         |
|             | Bis später!                 |
+-------------+-----------------------------+
| Nachricht eingeben...        [Senden]     |
+-------------------------------------------+
```

### 5.3 Räume

Die verfügbaren Räume werden als feste Liste im JavaScript hinterlegt. Jeder Raum besitzt einen Namen und eine feste UUID. Die vorhandenen Räume heissen «Allgemein», «Projekt» und «Freizeit». Die Benutzeroberfläche ermöglicht nur die Auswahl vorhandener Räume. Das Erstellen neuer Räume ist nicht vorgesehen.

### 5.4 Eigene und fremde Nachrichten

Beim Start der Webseite erzeugt jedes Browserfenster eine zufällige `senderId` mit `crypto.randomUUID()`.

Anhand dieser ID erkennt die Anwendung, ob eine Nachricht vom eigenen Fenster oder von einem anderen Benutzer stammt. Eigene Nachrichten werden rechts dargestellt, fremde Nachrichten links.

Auch wenn zwei Browserfenster denselben Benutzernamen verwenden, können sie anhand ihrer unterschiedlichen `senderId` unterschieden werden.

### 5.5 Uhrzeit

Die Uhrzeit einer Nachricht wird aus dem Feld `sentAt` gelesen. Die Anzeige erfolgt im Format `HH:mm`. Die Umwandlung berücksichtigt die lokale Zeitzone des Browsers.

### 5.6 Verhalten bei den Szenarien S1–S8

**S1 – Start mit frischem Klon**

Die Anwendung muss nach einem frischen Klon des Git-Repositories mit Docker gestartet werden können. Der Benutzer öffnet die Webseite über `http://localhost:8080`. Nur der gateway-Container veröffentlicht einen Port nach aussen. Die anderen Container sind ausschliesslich intern erreichbar.

**S2 – Nachrichtenverlauf**

Beim Betreten eines Raums wird der bisherige Nachrichtenverlauf über `GET /api/messages` geladen. Die letzten 100 Nachrichten werden chronologisch angezeigt. Jede Nachricht enthält den Absender und die Uhrzeit. Dadurch kann der Benutzer erkennen, wer eine Nachricht geschrieben hat und wann sie gesendet wurde.

**S3 – Live-Nachrichten**

Wenn ein Benutzer in einem Browserfenster eine Nachricht versendet, erscheint diese im anderen Browserfenster automatisch über SSE. Die Nachricht muss dort innerhalb von höchstens zwei Sekunden erscheinen, ohne dass die Webseite neu geladen werden muss. Jede Nachricht darf genau einmal angezeigt werden.

Die Anwendung unterscheidet eigene und fremde Nachrichten anhand der `senderId`. Eigene Nachrichten werden rechts und fremde Nachrichten links dargestellt.

**S4 – Raumwechsel**

Beim Wechsel in einen anderen Chatraum wird zuerst die bisherige SSE-Verbindung mit `EventSource.close()` geschlossen. Anschliessend wird der Verlauf des neuen Raums geladen und eine neue SSE-Verbindung geöffnet. So werden keine Nachrichten aus dem vorherigen Raum angezeigt und unnötige Verbindungen vermieden.

**S5 – Wiederherstellung nach einem Neustart**

Wenn die Verbindung unterbrochen wird, versucht `EventSource` automatisch, die Verbindung wiederherzustellen. Dabei wird die zuletzt empfangene Nachrichten-ID über `Last-Event-ID` mitgeschickt.

Falls der gateway während eines Neustarts einen Fehler wie HTTP 502 zurückgibt, gibt `EventSource` die Verbindung auf. In diesem Fall muss die Webseite selbstständig in regelmässigen Abständen eine neue Verbindung aufbauen.

Bei einer solchen selbst gestarteten Neuverbindung wird keine `Last-Event-ID` mitgeschickt. Deshalb weiss der Server nicht, welche Nachrichten dem Browser fehlen. Aus diesem Grund lädt die Webseite nach jeder selbst gestarteten Neuverbindung den Nachrichtenverlauf erneut aus PostgreSQL.

Nach einem Neustart des chat-service ist zusätzlich der Zwischenspeicher im RAM leer. Deshalb kann eine alte Nachrichten-ID unbekannt sein. Der Server sendet in diesem Fall `resync`. Die Webseite lädt daraufhin ebenfalls den Nachrichtenverlauf erneut.

Damit keine Nachrichten doppelt erscheinen, speichert die Anwendung die IDs aller bereits angezeigten Nachrichten. Wenn eine Nachricht mit derselben ID erneut empfangen wird, wird sie ignoriert. Dadurch werden sowohl doppelte Nachrichten aus dem Verlauf und Stream als auch doppelte Nachrichten nach einer Wiederverbindung verhindert.

Der Verbindungsstatus wird bei einer erfolgreichen Verbindung als verbunden angezeigt. Bei einem Verbindungsabbruch erscheint eine entsprechende Fehlermeldung.

**S6 – Sicherheit und lange Nachrichten**

Nachrichten werden ausschliesslich als Text mit `textContent` in die Webseite eingefügt. `innerHTML` wird nicht verwendet, weil fremde Benutzer sonst schädlichen HTML- oder JavaScript-Code einschleusen könnten. Dadurch wird das Risiko von Cross-Site Scripting (XSS) verhindert.

Für sehr lange Nachrichten, beispielsweise 2000 Zeichen ohne Leerzeichen, wird die CSS-Eigenschaft `overflow-wrap: anywhere` verwendet. Dadurch werden auch lange Zeichenfolgen umgebrochen und das Layout bleibt erhalten.

Leere Nachrichten und Nachrichten, die nur aus Leerzeichen bestehen, können nicht versendet werden. Der Senden-Button wird in diesem Fall deaktiviert. Zusätzlich kontrolliert der Server den Inhalt mit `@NotBlank` und lehnt ungültige Nachrichten mit HTTP 400 ab.

**S7 – Nachrichtenversand und Fehlerbehandlung**

Beim Senden einer Nachricht wird eine POST-Anfrage an den chat-service geschickt. Das Eingabefeld wird erst geleert, wenn der Server HTTP 202 Accepted zurückgibt.

Bei einem Fehler, beispielsweise HTTP 502, HTTP 503 oder einem fehlenden Netzwerk, bleibt der eingegebene Text erhalten. Zusätzlich wird eine verständliche Fehlermeldung angezeigt. So geht der geschriebene Text nicht verloren.

**S8 – Quelltext und README**

Der Quelltext der Benutzeroberfläche wird übersichtlich und verständlich aufgebaut. Jede Funktion erhält einen Kommentar, der ihre Aufgabe beschreibt. Variablen und Funktionen erhalten sprechende Namen, damit der Code einfach nachvollziehbar und wartbar ist.

Das README erklärt, wie die Anwendung gestartet wird und welche Voraussetzungen dafür notwendig sind. Ausserdem wird beschrieben, wie die Tests ausgeführt werden.

Die Datei `.env` und der Ordner `node_modules/` dürfen nicht im Git-Repository enthalten sein. Die benötigten Umgebungsvariablen werden über die vorhandene `.env.example` dokumentiert. Die Tests werden mit dem eingebauten Test-Runner von Node.js und jsdom ausgeführt.

## 6. Extras – Smileys

Als zusätzliche Funktion werden Smileys unterstützt. Bestimmte Zeichenfolgen werden bei der Darstellung automatisch durch Emojis ersetzt.

| Zeichenfolge | Darstellung |
|---|---|
| `:)` | 🙂 |
| `:(` | 🙁 |
| `:D` | 😄 |
| `;)` | 😉 |
| `<3` | ❤️ |
| `(y)` | 👍 |
| `:P` | 😛 |

Die Umwandlung findet ausschliesslich im Browser bei der Anzeige statt. Der Originaltext wird unverändert an den Server geschickt und in der Datenbank gespeichert.

Am API-Vertrag muss nichts verändert werden. Es werden keine zusätzlichen Felder oder Nachrichtentypen benötigt. Deshalb sind auch keine Änderungen am chat-service, batch-writer oder an PostgreSQL erforderlich.

Die Smileys werden als normale Textzeichen eingefügt. Der bestehende XSS-Schutz bleibt erhalten, da weiterhin `textContent` und nicht `innerHTML` verwendet wird.

## 7. Abnahmekriterien

Die folgenden Kriterien werden verwendet, um die Funktion der Benutzeroberfläche zu überprüfen.

| Szenario | Durchführung | Erwartetes Ergebnis |
|---|---|---|
| S1 – Frischer Klon | Repository frisch klonen und mit Docker starten. Anschliessend `docker compose ps` ausführen. | Anwendung ist unter `localhost:8080` erreichbar. Nur beim gateway wird ein Port nach aussen veröffentlicht. |
| S2 – Verlauf | Einen Raum auswählen und den Nachrichtenverlauf laden. | Die letzten 100 Nachrichten erscheinen chronologisch und enthalten jeweils Absender und Uhrzeit. |
| S3 – Live-Nachrichten | Zwei Browserfenster öffnen und in einem Fenster eine Nachricht senden. | Die Nachricht erscheint im anderen Fenster innerhalb von höchstens 2 Sekunden, ohne Neuladen und genau einmal. |
| S4 – Raumwechsel | Zwischen zwei verschiedenen Räumen wechseln und Nachrichten empfangen. | Es erscheinen nur Nachrichten des aktuell ausgewählten Raums. Die alte SSE-Verbindung wird geschlossen. |
| S5 – Wiederverbindung | Eine Nachricht senden, den chat-service neu starten und die Verbindung wiederherstellen. | Der Verlauf wird erneut geladen. Bereits angezeigte Nachrichten erscheinen nicht doppelt. |
| S6 – Sicherheit | HTML-Code als Nachricht versenden und zusätzlich eine sehr lange Nachricht testen. | HTML wird als normaler Text angezeigt, JavaScript wird nicht ausgeführt und lange Nachrichten beschädigen das Layout nicht. Leere Nachrichten können nicht versendet werden. |
| S7 – Fehlerbehandlung | Eine Nachricht bei nicht erreichbarem Server senden. | Der Text bleibt im Eingabefeld und eine verständliche Fehlermeldung erscheint. Bei HTTP 202 wird das Feld geleert. |
| S8 – Quelltext und README | Quelltext kontrollieren, README lesen und Repository auf `.env` und `node_modules/` prüfen. | Jede Funktion besitzt einen Kommentar, Namen sind verständlich, Start und Tests sind dokumentiert und `.env` sowie `node_modules/` sind nicht im Repository enthalten. |

### 7.1 Test für S6 – Sicherheit

Als Nachricht wird folgender Inhalt versendet:

```html
<img src=x onerror=alert(1)>
```

Der Test ist bestanden, wenn der Inhalt als normaler Text angezeigt wird und kein JavaScript ausgeführt wird.

### 7.2 Test für S5 – Keine doppelten Nachrichten

Zuerst wird eine Nachricht versendet und angezeigt. Anschliessend wird die Verbindung unterbrochen und eine Neuverbindung durchgeführt. Danach wird kontrolliert, ob die Nachricht aus dem Verlauf und dem Live-Stream nur einmal angezeigt wird.

Der Test ist bestanden, wenn jede Nachrichten-ID in der Oberfläche nur einmal vorkommt.

### 7.3 Testwerkzeug

Die Oberfläche wird mit dem eingebauten Test-Runner von Node.js und jsdom getestet. jsdom stellt eine Browserumgebung für die Tests bereit, sodass beispielsweise die Darstellung von Nachrichten und die Behandlung von HTML-Code überprüft werden können.

Die Tests laufen in Docker. Dadurch müssen auf dem Rechner keine zusätzlichen Entwicklungswerkzeuge installiert werden. Für die Ausführung der Tests wird Docker benötigt.

### 7.4 Gesamte Testsuite

Alle Tests der Benutzeroberfläche werden mit dem im README dokumentierten Docker-Befehl ausgeführt. Der genaue Befehl wird nach der Einrichtung des Test-Runners im README festgehalten.

Der Testlauf ist bestanden, wenn alle Tests erfolgreich abgeschlossen werden. Insbesondere müssen der Sicherheitstest für S6 und der Duplikat-Test für S5 erfolgreich sein.

## 8. Offene Punkte und Grenzen

Die Chat-Oberfläche besitzt einige Einschränkungen.

Benutzernamen sind nicht geschützt. Jeder Benutzer kann einen beliebigen Namen eingeben und sich auch unter dem Namen einer anderen Person anmelden. Eine Authentifizierung ist nicht Bestandteil dieser Umsetzung.

Die Räume sind fest im JavaScript hinterlegt. Neue Räume können nicht über die Benutzeroberfläche erstellt werden.

Der Nachrichtenverlauf ist auf die letzten 100 Nachrichten pro Raum beschränkt. Ältere Nachrichten werden in dieser Oberfläche nicht angezeigt.

Wenn PostgreSQL nicht erreichbar ist, kann der Verlauf nicht geladen werden. Die Live-Zustellung ist davon unabhängig.

Nach einem Neustart des chat-service kann es kurz dauern, bis die Verbindung wiederhergestellt und der Nachrichtenverlauf neu geladen wurde. Nachrichten, die während dieser Wiederherstellung eingehen, können deshalb mit einer kurzen Verzögerung angezeigt werden.

Die Smileys werden nur bei der Darstellung im Browser umgewandelt. Der gespeicherte Nachrichtentext enthält weiterhin die ursprünglichen Zeichenfolgen.

Bei einer vollständigen Netzwerkunterbrechung können keine Nachrichten versendet werden. Der eingegebene Text bleibt jedoch erhalten, bis der Benutzer ihn erneut versendet oder selbst löscht.

Die Anwendung bietet somit eine einfache Chat-Oberfläche mit Nachrichtenverlauf, Live-Zustellung und grundlegender Fehlerbehandlung, besitzt aber keine Benutzerverwaltung oder erweiterten Verwaltungsfunktionen.
