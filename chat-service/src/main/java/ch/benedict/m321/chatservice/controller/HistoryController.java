package ch.benedict.m321.chatservice.controller;

import ch.benedict.m321.chatservice.dto.ChatMessage;
import ch.benedict.m321.chatservice.history.MessageHistory;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * Der Verlauf eines Raums für die Oberfläche: GET /messages?roomId=…
 * (Spezifikation 4.2). Am gateway heisst der Pfad /api/messages.
 *
 * Bewusst eine eigene Klasse neben MessageController: Senden geht über
 * RabbitMQ, der Verlauf kommt aus PostgreSQL. Zwei Wege, zwei Klassen.
 */
@RestController
@RequiredArgsConstructor
public class HistoryController {

    private final MessageHistory messageHistory;

    /**
     * Liefert die neuesten Nachrichten des Raums, die älteste zuerst, mit 200.
     *
     * roomId als UUID: Fehlt sie oder ist sie keine UUID, antwortet Spring
     * selbst mit 400, noch bevor diese Methode läuft. Ist PostgreSQL weg,
     * antwortet MessageExceptionHandler mit 503.
     */
    @GetMapping("/messages")
    public List<ChatMessage> history(@RequestParam UUID roomId) {
        return messageHistory.findLatestInRoom(roomId);
    }
}
