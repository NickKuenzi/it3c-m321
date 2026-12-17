/**
 * Bausteine der Chat-Oberfläche, die man ohne Browser testen kann.
 *
 * Diese Datei kennt keine Buttons und keinen Server. Sie baut nur Dinge:
 * ein Element für eine Nachricht, eine Uhrzeit, eine Prüfung. app.js holt
 * die Daten und hängt das Ergebnis in die Seite. So können die Tests in
 * web-ui/tests genau diese Funktionen mit jsdom prüfen (Spezifikation 7.3).
 */

/**
 * Die festen Räume (Spezifikation 5.3). Räume anlegen gehört nicht zur
 * Aufgabe, darum stehen sie hier. Die IDs von «Allgemein» und «Projekt» sind
 * dieselben wie Raum A und B in scripts/send.sh aus Bewertung 2.
 */
export const ROOMS = [
    { id: '5e2a9c10-1111-4d7e-8a3b-2c4d6e8f0a1b', name: 'Allgemein' },
    { id: '7c4e1d22-2222-4f9a-9b5c-3d5e7f9a1b2c', name: 'Projekt' },
    { id: '9a6f3e44-3333-4a1b-8c7d-4e6f8a0b2c3d', name: 'Freizeit' },
];

/**
 * Ist der Text leer oder besteht er nur aus Leerzeichen? Dann darf er nicht
 * gesendet werden (S6), und ein Name aus Leerzeichen ist auch kein Name.
 */
export function isBlank(text) {
    const trimmedText = text.trim();
    return trimmedText.length === 0;
}

/**
 * Die Meldung, wenn eine Nachricht nicht angenommen wurde (S7). status ist der
 * HTTP-Status der Antwort, oder null, wenn gar keine Antwort kam (kein Netz).
 * 502 kommt vom gateway, wenn der chat-service nicht läuft, 503 vom
 * chat-service, wenn RabbitMQ nicht erreichbar ist.
 */
export function describeSendError(status) {
    if (status === 400) {
        return 'Die Nachricht wurde abgelehnt, weil sie ungültig ist.';
    }
    if (status === 502 || status === 503 || status === 504) {
        return 'Der Chat-Server ist gerade nicht erreichbar. Deine Nachricht steht noch im Eingabefeld, versuche es gleich nochmals.';
    }
    if (status === null) {
        return 'Keine Verbindung zum Server. Deine Nachricht steht noch im Eingabefeld, versuche es gleich nochmals.';
    }
    return 'Die Nachricht konnte nicht gesendet werden (Fehler ' + status + '). Sie steht noch im Eingabefeld.';
}

/**
 * Macht aus sentAt (ISO-Zeit vom Server, in UTC) die Uhrzeit HH:mm in der
 * Zeitzone des Browsers (Spezifikation 5.5).
 */
export function formatTime(sentAt) {
    const date = new Date(sentAt);
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return hours + ':' + minutes;
}

/**
 * Stammt die Nachricht aus diesem Fenster? Entscheidend ist die senderId,
 * nicht der Name: Zwei Fenster mit demselben Namen bleiben so verschieden
 * (Spezifikation 5.4).
 */
export function isOwnMessage(message, ownSenderId) {
    return message.senderId === ownSenderId;
}

/**
 * Die Smileys aus Spezifikation 6: Zeichenfolge und das Emoji, das beim
 * Anzeigen dafür erscheint. Emojis sind gewöhnliche Textzeichen.
 */
export const SMILEYS = [
    { code: ':)', emoji: '🙂' },
    { code: ':(', emoji: '🙁' },
    { code: ':D', emoji: '😄' },
    { code: ';)', emoji: '😉' },
    { code: '<3', emoji: '❤️' },
    { code: '(y)', emoji: '👍' },
    { code: ':P', emoji: '😛' },
];

/**
 * Ersetzt die Smileys im Text durch Emojis (Spezifikation 6). Das passiert nur
 * beim Anzeigen: Gesendet und gespeichert wird der Originaltext.
 *
 * Das Ergebnis ist weiterhin reiner Text. createMessageElement setzt es mit
 * textContent ein, darum bleibt der Schutz aus S6 bestehen.
 */
export function replaceSmileys(text) {
    let result = text;
    for (const smiley of SMILEYS) {
        const parts = result.split(smiley.code);
        result = parts.join(smiley.emoji);
    }
    return result;
}

/**
 * Baut das Listenelement für eine Nachricht: Absender, Uhrzeit, Text.
 *
 * Alles, was vom Server kommt, wird mit textContent eingesetzt und nie mit
 * innerHTML, auch nachdem die Smileys ersetzt wurden. textContent behandelt <img src=x onerror=…> als gewöhnliche
 * Zeichen, der Browser baut daraus kein Element und führt nichts aus (S6).
 *
 * document wird übergeben, damit die Tests das Dokument von jsdom
 * hineingeben können.
 */
export function createMessageElement(document, message, ownSenderId) {
    const item = document.createElement('li');
    const isOwn = isOwnMessage(message, ownSenderId);
    item.className = isOwn ? 'message own' : 'message foreign';
    item.dataset.messageId = message.id;

    const header = document.createElement('div');
    header.className = 'message-header';

    const sender = document.createElement('span');
    sender.className = 'message-sender';
    sender.textContent = message.senderName;

    const time = document.createElement('span');
    time.className = 'message-time';
    time.textContent = formatTime(message.sentAt);

    const text = document.createElement('p');
    text.className = 'message-text';
    const textWithSmileys = replaceSmileys(message.content);
    text.textContent = textWithSmileys;

    header.append(sender, time);
    item.append(header, text);
    return item;
}

/**
 * Fügt eine Nachricht in die Liste ein, aber nur, wenn ihre ID noch nicht
 * angezeigt wird. displayedIds merkt sich alle angezeigten IDs. Die ID vergibt
 * der Server, darum ist sie im Verlauf und im Stream dieselbe. So erscheint
 * eine Nachricht genau einmal, auch wenn sie nach einer Neuverbindung aus dem
 * Verlauf und aus dem Stream kommt (S3, S5).
 *
 * Die Liste bleibt nach sentAt sortiert: Kommt eine ältere Nachricht später an
 * (zum Beispiel beim Neuladen des Verlaufs), rutscht sie an ihren Platz.
 *
 * Gibt true zurück, wenn die Nachricht neu war und eingefügt wurde.
 */
export function insertMessageIfNew(document, list, displayedIds, message, ownSenderId) {
    if (displayedIds.has(message.id)) {
        return false;
    }
    displayedIds.add(message.id);

    const element = createMessageElement(document, message, ownSenderId);
    const sentAtMillis = Date.parse(message.sentAt);
    element.dataset.sentAtMillis = String(sentAtMillis);
    const laterElement = findFirstLaterMessage(list, sentAtMillis);
    list.insertBefore(element, laterElement);
    return true;
}

/**
 * Sucht in der Liste die erste Nachricht, die später gesendet wurde. Vor ihr
 * gehört die neue Nachricht hin. Gibt es keine, ist das Ergebnis null, und
 * insertBefore hängt die Nachricht ans Ende.
 */
function findFirstLaterMessage(list, sentAtMillis) {
    for (const child of list.children) {
        const childMillis = Number(child.dataset.sentAtMillis);
        if (childMillis > sentAtMillis) {
            return child;
        }
    }
    return null;
}
