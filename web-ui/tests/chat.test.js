/**
 * Tests der Bausteine aus chat.js mit dem eingebauten Test-Runner von
 * Node.js (node:test). jsdom stellt ein Dokument bereit, wie es der Browser
 * hat, damit createMessageElement echte Elemente baut (Spezifikation 7.3).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createMessageElement, describeSendError, formatTime, isBlank, isOwnMessage } from '../chat.js';

/** Eine Nachricht im Format des Servers (Spezifikation 4.2). */
function buildMessage(content, senderId) {
    return {
        id: '11111111-1111-4111-8111-111111111111',
        roomId: '5e2a9c10-1111-4d7e-8a3b-2c4d6e8f0a1b',
        senderId: senderId,
        senderName: 'Liam',
        content: content,
        sentAt: '2026-12-17T10:05:00Z',
    };
}

/** Ein frisches Dokument wie im Browser. */
function createDocument() {
    const dom = new JSDOM('<!doctype html><html><body><ul id="list"></ul></body></html>');
    return dom.window.document;
}

/**
 * S6: Fremder Text mit HTML erscheint als Text. Es entsteht kein Element img,
 * also kann auch kein onerror ausgeführt werden.
 */
test('fremder Text mit HTML erscheint als Text, nicht als Element', () => {
    const document = createDocument();
    const attack = '<img src=x onerror=alert(1)>';
    const message = buildMessage(attack, 'fremde-id');

    const element = createMessageElement(document, message, 'eigene-id');
    const list = document.getElementById('list');
    list.append(element);

    const text = element.querySelector('.message-text');
    assert.equal(text.textContent, attack);
    assert.equal(document.querySelector('img'), null);
});

/** Auch der Name des Absenders ist fremder Text und wird nicht als HTML gelesen. */
test('Absendername mit HTML erscheint als Text', () => {
    const document = createDocument();
    const message = buildMessage('Hallo', 'fremde-id');
    message.senderName = '<b>Liam</b>';

    const element = createMessageElement(document, message, 'eigene-id');

    const sender = element.querySelector('.message-sender');
    assert.equal(sender.textContent, '<b>Liam</b>');
    assert.equal(element.querySelector('b'), null);
});

/** Absender und Uhrzeit stehen bei jeder Nachricht (S2). */
test('Nachricht zeigt Absender, Uhrzeit und Text', () => {
    const document = createDocument();
    const message = buildMessage('Hallo zusammen', 'fremde-id');

    const element = createMessageElement(document, message, 'eigene-id');

    const sender = element.querySelector('.message-sender');
    const time = element.querySelector('.message-time');
    const text = element.querySelector('.message-text');
    const expectedTime = formatTime(message.sentAt);
    assert.equal(sender.textContent, 'Liam');
    assert.equal(time.textContent, expectedTime);
    assert.equal(text.textContent, 'Hallo zusammen');
    assert.equal(element.dataset.messageId, message.id);
});

/** Eigene und fremde Nachrichten bekommen verschiedene Klassen (S3, rechts und links). */
test('eigene und fremde Nachrichten sind unterscheidbar', () => {
    const document = createDocument();
    const ownMessage = buildMessage('von mir', 'eigene-id');
    const foreignMessage = buildMessage('von Liam', 'fremde-id');

    const ownElement = createMessageElement(document, ownMessage, 'eigene-id');
    const foreignElement = createMessageElement(document, foreignMessage, 'eigene-id');

    assert.ok(ownElement.classList.contains('own'));
    assert.ok(foreignElement.classList.contains('foreign'));
    assert.equal(isOwnMessage(ownMessage, 'eigene-id'), true);
    assert.equal(isOwnMessage(foreignMessage, 'eigene-id'), false);
});

/** Die Uhrzeit hat immer zwei Stellen für Stunden und Minuten (HH:mm, 5.5). */
test('Uhrzeit im Format HH:mm', () => {
    const time = formatTime('2026-12-17T08:05:00Z');

    assert.match(time, /^\d{2}:\d{2}$/);
});

/** Leer und nur Leerzeichen gelten als leer, alles andere nicht (S6). */
test('leerer Text wird erkannt', () => {
    assert.equal(isBlank(''), true);
    assert.equal(isBlank('   '), true);
    assert.equal(isBlank('\n\t '), true);
    assert.equal(isBlank('Hallo'), false);
    assert.equal(isBlank('  x  '), false);
});

/**
 * S7: Jeder Fehler beim Senden ergibt eine verständliche Meldung. Bei 502
 * (chat-service gestoppt) und ohne Antwort sagt sie, dass der Text noch im
 * Eingabefeld steht.
 */
test('Fehler beim Senden ergeben eine verständliche Meldung', () => {
    const serviceStopped = describeSendError(502);
    const noConnection = describeSendError(null);
    const rejected = describeSendError(400);

    assert.match(serviceStopped, /nicht erreichbar/);
    assert.match(serviceStopped, /Eingabefeld/);
    assert.match(noConnection, /Eingabefeld/);
    assert.match(rejected, /abgelehnt/);
});
