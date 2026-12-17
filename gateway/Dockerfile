# Der gateway: nginx mit unserer Konfiguration und den Dateien der Oberfläche.
# Kein Build-Werkzeug nötig: HTML, CSS und JavaScript werden so ausgeliefert,
# wie sie im Ordner web-ui/ liegen (Spezifikation 2).
#
# Gebaut wird aus dem Hauptordner (context: . in docker-compose.yml), damit
# sowohl gateway/ als auch web-ui/ erreichbar sind.
FROM nginx:1.27-alpine

# Ersetzt die Standard-Konfiguration von nginx (die auf Port 80 hört).
COPY gateway/nginx.conf /etc/nginx/conf.d/default.conf

# Die Dateien der Oberfläche. Die Tests der Oberfläche gehören nicht auf
# den Webserver und werden darum wieder entfernt.
COPY web-ui/ /usr/share/nginx/html/
RUN rm -rf /usr/share/nginx/html/tests

EXPOSE 8080
