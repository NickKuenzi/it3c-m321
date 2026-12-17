/**
 * Die Chat-Oberfläche im Browser: verbindet die Seite (index.html) mit dem
 * Server. Alle Aufrufe gehen an denselben gateway, von dem die Seite kommt,
 * darum reichen Pfade wie /api/messages und es braucht kein CORS.
 *
 * Was man ohne Browser testen kann, steht in chat.js.
 */
import { ROOMS, createMessageElement, describeSendError, isBlank } from './chat.js';

/**
 * Die Absender-ID dieses Fensters. Jedes Fenster erzeugt beim Laden eine neue,
 * darum sind zwei Fenster auch mit demselben Namen unterscheidbar (5.4).
 */
const ownSenderId = crypto.randomUUID();

/** Der Name, den die Person auf dem Startbildschirm eingegeben hat. */
let ownName = '';

/** Der Raum, der gerade angezeigt wird, oder null vor der ersten Wahl. */
let currentRoomId = null;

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
 * Raum wählen: Anzeige leeren, Überschrift setzen, Verlauf laden (S2).
 */
async function selectRoom(roomId) {
    currentRoomId = roomId;
    markSelectedRoom(roomId);
    roomTitle.textContent = findRoomName(roomId);
    messageList.replaceChildren();
    hideError();
    await loadHistory(roomId);
}

/**
 * Lädt den Verlauf des Raums über den gateway (Spezifikation 4.2) und zeigt
 * ihn an, die älteste Nachricht oben.
 *
 * Wechselt die Person den Raum, bevor die Antwort da ist, gehört die Antwort
 * zum alten Raum und wird verworfen.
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

/** Hängt eine Nachricht unten an die Liste und scrollt zu ihr. */
function showMessage(message) {
    const messageElement = createMessageElement(document, message, ownSenderId);
    messageList.append(messageElement);
    messageList.scrollTop = messageList.scrollHeight;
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
