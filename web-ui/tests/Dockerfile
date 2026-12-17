# Tests der Chat-Oberfläche (Spezifikation 7.3). Läuft ganz in Docker, damit
# auf dem Rechner weder Node.js noch npm nötig sind und node_modules nie im
# Repository landet.
#
# Gestartet wird mit: docker compose run --rm --build web-ui-tests
FROM node:22-alpine

WORKDIR /web-ui

# Zuerst nur package.json und npm install: Solange sich die Abhängigkeiten
# nicht ändern, nimmt Docker diese Schicht aus dem Zwischenspeicher.
# package.json liegt hier im Hauptordner, damit "type": "module" auch für
# chat.js gilt und Node die Datei als ES-Modul lädt.
COPY web-ui/tests/package.json ./package.json
RUN npm install --no-audit --no-fund

# Dann der Code der Oberfläche und die Tests.
COPY web-ui/*.js ./
COPY web-ui/tests/*.test.js ./tests/

# Der eingebaute Test-Runner von Node.js, alle Dateien *.test.js in einem Lauf.
CMD ["node", "--test", "tests/*.test.js"]
