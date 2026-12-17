/**
 * Die Chat-Oberfläche im Browser: verbindet die Seite (index.html) mit dem
 * Server. Alle Aufrufe gehen an denselben gateway, von dem die Seite kommt,
 * darum reichen Pfade wie /api/messages und es braucht kein CORS.
 *
 * Was man ohne Browser testen kann, steht in chat.js.
 */
import { ROOMS, describeSendError, insertMessageIfNew, isBlank } from './chat.js';

/**
 * Die Absender-ID dieses Fensters. Jedes Fenster erzeugt beim Laden eine neue,
 * darum sind zwei Fenster auch mit demselben Namen unterscheidbar (5.4).
 */
const ownSenderId = crypto.randomUUID();

/** Der Name, den die Person auf dem Startbildschirm eingegeben hat. */
let ownName = '';

/** Der Raum, der gerade angezeigt wird, oder null vor der ersten Wahl. */
let currentRoomId = null;

/** Die IDs aller Nachrichten, die gerade angezeigt werden (gegen Doppelte, S5). */
let displayedIds = new Set();

/** Die offene Live-Verbindung (SSE) zum aktuellen Raum, oder null. */
let eventSource = null;

/** Timer für die nächste eigene Neuverbindung, oder null, wenn keine geplant ist. */
let reconnectTimer = null;

/** Muss nach dem nächsten Öffnen des Streams der Verlauf neu geladen werden? */
let reloadHistoryWhenOpen = false;

/** So lange wartet die Seite, bevor sie nach einem Abbruch selbst neu verbindet. */
const RECONNECT_DELAY_MS = 2000;

/**
 * Nach einer Neuverbindung wird der Verlauf ein zweites Mal geladen, so viel
 * später. Der batch-writer schreibt in Stapeln, eine Nachricht kann darum
 * einen Moment nach dem ersten Laden erst in der Datenbank stehen.
 */
const SECOND_HISTORY_RELOAD_MS = 3000;

/** Die Elemente der Seite, die der Code braucht. */
const startScreen = document.getElementById('start-screen');
const nameForm = document.getElementById('name-form');
const nameInput = document.getElementById('name-input');
const joinButton = document.getElementById('join-button');
const chatScreen = document.getElementById('chat-screen');
const roomList = document.getElementById('room-list');
const roomTitle = document.getElementById('room-title');
const messageList = document.getElementById('message-list');
const errorMessage = document.getElementById('error-message');
const messageForm = document.getElementById('message-form');
const messageInput = document.getElementById('message-input');
const sendButton = document.getElementById('send-button');
const connectionStatus = document.getElementById('connection-status');

/** Läuft gerade ein Sendeversuch? Dann bleibt der Knopf gesperrt. */
let sending = false;

/**
 * Startbildschirm: Der Knopf «Beitreten» ist nur aktiv, wenn ein Name dasteht,
 * der nicht nur aus Leerzeichen besteht (Spezifikation 5.1).
 */
function updateJoinButton() {
    const nameIsBlank = isBlank(nameInput.value);
    joinButton.disabled = nameIsBlank;
}

/**
 * Beitreten: Name merken, Startbildschirm aus, Chatbildschirm an. Danach
 * wird gleich der erste Raum geöffnet, damit sofort etwas zu sehen ist.
 */
function joinChat(event) {
    event.preventDefault();
    if (isBlank(nameInput.value)) {
        return;
    }
    ownName = nameInput.value.trim();
    startScreen.hidden = true;
    chatScreen.hidden = false;
    const firstRoom = ROOMS[0];
    selectRoom(firstRoom.id);
    messageInput.focus();
}

/** Baut links die Liste der Räume, je einen Knopf pro Raum (Spezifikation 5.3). */
function showRoomList() {
    for (const room of ROOMS) {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'room-button';
        button.dataset.roomId = room.id;
        button.textContent = room.name;
        button.addEventListener('click', () => selectRoom(room.id));
        item.append(button);
        roomList.append(item);
    }
}

/** Hebt in der Raumliste den gewählten Raum hervor. */
function markSelectedRoom(roomId) {
    const buttons = roomList.querySelectorAll('.room-button');
    for (const button of buttons) {
        const isSelected = button.dataset.roomId === roomId;
        button.classList.toggle('selected', isSelected);
    }
}

/** Sucht den Namen eines Raums für die Überschrift. */
function findRoomName(roomId) {
    for (const room of ROOMS) {
        if (room.id === roomId) {
            return room.name;
        }
    }
    return '';
}

/**
 * Raum wählen (S2, S4): Zuerst wird der Stream des alten Raums geschlossen,
 * damit von dort nichts mehr ankommt. Dann Anzeige leeren, Stream des neuen
 * Raums öffnen und den Verlauf laden.
 *
 * Der Stream wird vor dem Verlauf geöffnet: Eine Nachricht, die genau in
 * diesem Moment gesendet wird, kommt so über den Stream, auch wenn sie noch
 * nicht in der Datenbank steht. Kommt sie doppelt, verhindert displayedIds
 * die zweite Anzeige.
 */
async function selectRoom(roomId) {
    closeStream();
    currentRoomId = roomId;
    markSelectedRoom(roomId);
    roomTitle.textContent = findRoomName(roomId);
    displayedIds = new Set();
    messageList.replaceChildren();
    hideError();
    openStream(roomId);
    await loadHistory(roomId);
}

/**
 * Öffnet den Live-Stream für einen Raum über den gateway (Spezifikation 4.4).
 * EventSource ist die Browser-Schnittstelle für SSE: Sie hält die Verbindung
 * offen und verbindet nach einem kurzen Abbruch selbst neu, mit Last-Event-ID.
 */
function openStream(roomId) {
    const encodedRoomId = encodeURIComponent(roomId);
    const streamUrl = '/api/stream?roomId=' + encodedRoomId;
    const newEventSource = new EventSource(streamUrl);
    newEventSource.addEventListener('open', handleStreamOpen);
    newEventSource.addEventListener('message', handleStreamMessage);
    newEventSource.addEventListener('resync', handleResync);
    newEventSource.addEventListener('error', handleStreamError);
    eventSource = newEventSource;
}

/**
 * Schliesst den Stream des aktuellen Raums (S4) und vergisst eine geplante
 * Neuverbindung. Ohne close() bliebe die alte Verbindung offen, und Nachrichten
 * des alten Raums kämen weiter an.
 */
function closeStream() {
    if (eventSource !== null) {
        eventSource.close();
        eventSource = null;
    }
    if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
    reloadHistoryWhenOpen = false;
}

/**
 * Der Stream ist verbunden. War das eine eigene Neuverbindung, hat sie keine
 * Last-Event-ID mitgeschickt, darum wird jetzt der Verlauf neu geladen (S5).
 */
function handleStreamOpen() {
    showConnectionStatus(true);
    if (reloadHistoryWhenOpen) {
        reloadHistoryWhenOpen = false;
        reloadHistoryTwice(currentRoomId);
    }
}

/** Eine neue Nachricht aus dem Stream: anzeigen, falls sie noch nicht da ist (S3). */
function handleStreamMessage(event) {
    const message = JSON.parse(event.data);
    if (message.roomId !== currentRoomId) {
        return;
    }
    showMessage(message);
}

/**
 * Der Server kennt die Last-Event-ID nicht mehr, zum Beispiel weil der
 * chat-service neu gestartet wurde und sein Zwischenspeicher leer ist. Dann
 * weiss niemand, was fehlt, und die Seite lädt den Verlauf neu (S5).
 */
function handleResync() {
    reloadHistoryTwice(currentRoomId);
}

/**
 * Die Verbindung ist weg. Solange EventSource selbst neu verbindet (Zustand
 * CONNECTING), wartet die Seite. Hat EventSource aufgegeben (Zustand CLOSED,
 * zum Beispiel weil der gateway mit 502 antwortete), plant die Seite eine
 * eigene Neuverbindung (S5).
 */
function handleStreamError() {
    showConnectionStatus(false);
    if (eventSource !== null && eventSource.readyState === EventSource.CLOSED) {
        scheduleReconnect();
    }
}

/** Plant eine eigene Neuverbindung in RECONNECT_DELAY_MS, aber nur eine auf einmal. */
function scheduleReconnect() {
    if (reconnectTimer !== null) {
        return;
    }
    reconnectTimer = setTimeout(reconnect, RECONNECT_DELAY_MS);
}

/**
 * Eigene Neuverbindung: neuer Stream für denselben Raum. Klappt sie, lädt
 * handleStreamOpen den Verlauf neu. Klappt sie nicht, meldet der neue Stream
 * wieder einen Fehler, und es wird erneut geplant.
 */
function reconnect() {
    reconnectTimer = null;
    if (eventSource !== null) {
        eventSource.close();
    }
    reloadHistoryWhenOpen = true;
    openStream(currentRoomId);
}

/**
 * Lädt den Verlauf jetzt und nach SECOND_HISTORY_RELOAD_MS nochmals. Doppelte
 * entstehen dabei nicht, displayedIds lässt jede ID nur einmal durch.
 */
function reloadHistoryTwice(roomId) {
    loadHistory(roomId);
    setTimeout(() => loadHistory(roomId), SECOND_HISTORY_RELOAD_MS);
}

/** Zeigt oben rechts «Verbunden» (grün) oder «Verbindung unterbrochen» (rot). */
function showConnectionStatus(connected) {
    connectionStatus.hidden = false;
    connectionStatus.textContent = connected ? 'Verbunden' : 'Verbindung unterbrochen';
    connectionStatus.classList.toggle('connected', connected);
    connectionStatus.classList.toggle('disconnected', !connected);
}

/**
 * Lädt den Verlauf des Raums über den gateway (Spezifikation 4.2) und zeigt
 * ihn an, die älteste Nachricht oben.
 *
 * Wechselt die Person den Raum, bevor die Antwort da ist, gehört die Antwort
 * zum alten Raum und wird verworfen. Nachrichten, die schon angezeigt werden,
 * erscheinen nicht nochmals (showMessage prüft die ID).
 */
async function loadHistory(roomId) {
    const encodedRoomId = encodeURIComponent(roomId);
    const historyUrl = '/api/messages?roomId=' + encodedRoomId;
    let messages;
    try {
        const response = await fetch(historyUrl);
        if (!response.ok) {
            showError('Der Verlauf konnte nicht geladen werden (Fehler ' + response.status + ').');
            return;
        }
        messages = await response.json();
    } catch (networkError) {
        showError('Der Verlauf konnte nicht geladen werden: keine Verbindung zum Server.');
        return;
    }
    if (roomId !== currentRoomId) {
        return;
    }
    hideError();
    for (const message of messages) {
        showMessage(message);
    }
}

/**
 * Der Knopf «Senden» ist nur aktiv, wenn Text dasteht, der nicht nur aus
 * Leerzeichen besteht, und gerade kein anderer Sendeversuch läuft (S6).
 */
function updateSendButton() {
    const textIsBlank = isBlank(messageInput.value);
    sendButton.disabled = textIsBlank || sending;
}

/**
 * Sendet die Nachricht an POST /api/messages (Spezifikation 4.3).
 *
 * Das Eingabefeld wird erst geleert, wenn der Server mit 202 antwortet. Bei
 * jedem anderen Ergebnis, auch wenn gar keine Antwort kommt, bleibt der Text
 * stehen und eine Meldung erscheint (S7).
 */
async function sendMessage(event) {
    event.preventDefault();
    const text = messageInput.value;
    if (isBlank(text) || sending || currentRoomId === null) {
        return;
    }
    const request = {
        roomId: currentRoomId,
        senderId: ownSenderId,
        senderName: ownName,
        content: text,
    };
    const requestBody = JSON.stringify(request);

    sending = true;
    updateSendButton();
    let status;
    try {
        const response = await fetch('/api/messages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: requestBody,
        });
        status = response.status;
    } catch (networkError) {
        status = null;
    }
    sending = false;

    if (status === 202) {
        messageInput.value = '';
        hideError();
    } else {
        const errorText = describeSendError(status);
        showError(errorText);
    }
    updateSendButton();
    messageInput.focus();
}

/**
 * Zeigt eine Nachricht an, falls sie noch nicht angezeigt wird, und scrollt
 * nach unten zur neuesten.
 */
function showMessage(message) {
    const inserted = insertMessageIfNew(document, messageList, displayedIds, message, ownSenderId);
    if (inserted) {
        messageList.scrollTop = messageList.scrollHeight;
    }
}

/** Zeigt eine verständliche Fehlermeldung unter den Nachrichten. */
function showError(text) {
    errorMessage.textContent = text;
    errorMessage.hidden = false;
}

/** Blendet die Fehlermeldung wieder aus. */
function hideError() {
    errorMessage.textContent = '';
    errorMessage.hidden = true;
}

/** Meldet die Ereignisse an und baut die Raumliste. Läuft einmal beim Laden. */
function start() {
    nameInput.addEventListener('input', updateJoinButton);
    nameForm.addEventListener('submit', joinChat);
    messageInput.addEventListener('input', updateSendButton);
    messageForm.addEventListener('submit', sendMessage);
    showRoomList();
    updateJoinButton();
}

start();
