/**
 * Tests der Bausteine aus chat.js mit dem eingebauten Test-Runner von
 * Node.js (node:test). jsdom stellt ein Dokument bereit, wie es der Browser
 * hat, damit createMessageElement echte Elemente baut (Spezifikation 7.3).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createMessageElement, describeSendError, formatTime, insertMessageIfNew, isBlank, isOwnMessage, replaceSmileys } from '../chat.js';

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

/** Eine Nachricht mit eigener ID und Zeit, für die Tests mit mehreren Nachrichten. */
function buildMessageWithId(id, content, sentAt) {
    const message = buildMessage(content, 'fremde-id');
    message.id = id;
    message.sentAt = sentAt;
    return message;
}

/** Zählt, wie oft eine Nachrichten-ID in der Liste vorkommt. */
function countMessagesWithId(list, id) {
    let count = 0;
    for (const child of list.children) {
        if (child.dataset.messageId === id) {
            count = count + 1;
        }
    }
    return count;
}

/**
 * S5: Eine Nachricht kommt zuerst im Verlauf, dann nochmals über den Stream und
 * nach der Neuverbindung ein drittes Mal mit dem neu geladenen Verlauf. Sie
 * erscheint trotzdem genau einmal.
 */
test('nach einer Neuverbindung erscheint keine Nachricht doppelt', () => {
    const document = createDocument();
    const list = document.getElementById('list');
    const displayedIds = new Set();
    const first = buildMessageWithId('aaaaaaaa-0000-4000-8000-000000000001', 'vor dem Neustart', '2026-12-17T10:00:00Z');
    const second = buildMessageWithId('aaaaaaaa-0000-4000-8000-000000000002', 'während dem Neustart', '2026-12-17T10:01:00Z');

    const fromHistory = insertMessageIfNew(document, list, displayedIds, first, 'eigene-id');
    const fromStream = insertMessageIfNew(document, list, displayedIds, first, 'eigene-id');
    const reloadedFirst = insertMessageIfNew(document, list, displayedIds, first, 'eigene-id');
    const reloadedSecond = insertMessageIfNew(document, list, displayedIds, second, 'eigene-id');

    assert.equal(fromHistory, true);
    assert.equal(fromStream, false);
    assert.equal(reloadedFirst, false);
    assert.equal(reloadedSecond, true);
    assert.equal(list.children.length, 2);
    assert.equal(countMessagesWithId(list, first.id), 1);
    assert.equal(countMessagesWithId(list, second.id), 1);
});

/**
 * Kommt eine ältere Nachricht später an (zum Beispiel beim Neuladen des
 * Verlaufs), steht sie trotzdem an ihrem Platz: die älteste oben (S2).
 */
test('Nachrichten bleiben nach Zeit sortiert', () => {
    const document = createDocument();
    const list = document.getElementById('list');
    const displayedIds = new Set();
    const older = buildMessageWithId('bbbbbbbb-0000-4000-8000-000000000001', 'älter', '2026-12-17T10:00:00Z');
    const newer = buildMessageWithId('bbbbbbbb-0000-4000-8000-000000000002', 'neuer', '2026-12-17T10:05:00Z');

    insertMessageIfNew(document, list, displayedIds, newer, 'eigene-id');
    insertMessageIfNew(document, list, displayedIds, older, 'eigene-id');

    const firstElement = list.children[0];
    const secondElement = list.children[1];
    assert.equal(firstElement.dataset.messageId, older.id);
    assert.equal(secondElement.dataset.messageId, newer.id);
});

/** Extra Smileys: die Zeichenfolgen aus Spezifikation 6 werden zu Emojis. */
test('Smileys werden zu Emojis', () => {
    const replaced = replaceSmileys('Hallo :) super :D (y)');

    assert.equal(replaced, 'Hallo 🙂 super 😄 👍');
});

/**
 * Smileys geben den Schutz aus S6 nicht auf: HTML mit Smiley erscheint als
 * Text mit Emoji, und es entsteht trotzdem kein Element img.
 */
test('Smileys und HTML: Emoji erscheint, HTML bleibt Text', () => {
    const document = createDocument();
    const message = buildMessage('<img src=x onerror=alert(1)> :)', 'fremde-id');

    const element = createMessageElement(document, message, 'eigene-id');
    const list = document.getElementById('list');
    list.append(element);

    const text = element.querySelector('.message-text');
    assert.equal(text.textContent, '<img src=x onerror=alert(1)> 🙂');
    assert.equal(document.querySelector('img'), null);
});
