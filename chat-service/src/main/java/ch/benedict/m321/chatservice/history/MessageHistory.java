package ch.benedict.m321.chatservice.history;

import ch.benedict.m321.chatservice.dto.ChatMessage;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * Liest den Verlauf eines Raums aus der Tabelle message (Spezifikation 4.2).
 *
 * Der chat-service liest hier nur. Geschrieben wird die Tabelle weiterhin
 * allein vom batch-writer. Gebraucht wird der Verlauf, wenn ein Client einen
 * Raum betritt und nach einem Neustart des chat-service, weil dessen
 * Zwischenspeicher im RAM dann leer ist.
 */
@Repository
public class MessageHistory {

    /**
     * Die neuesten Nachrichten des Raums holen (innere Abfrage, absteigend
     * nach Zeit, begrenzt) und sie dann in die Lesereihenfolge drehen:
     * die älteste zuerst. So steht die älteste oben auf der Seite (S2).
     */
    private static final String SELECT_LATEST_IN_ROOM = """
            SELECT id, room_id, sender_id, sender_name, content, sent_at
            FROM (
                SELECT id, room_id, sender_id, sender_name, content, sent_at
                FROM message
                WHERE room_id = ?
                ORDER BY sent_at DESC
                LIMIT ?
            ) AS latest
            ORDER BY sent_at ASC
            """;

    private final JdbcTemplate jdbcTemplate;

    /** Höchstens so viele Nachrichten pro Abfrage, aus application.yml. */
    private final int maxMessages;

    /** Die Grenze kommt aus application.yml, damit sie an einer Stelle steht. */
    public MessageHistory(JdbcTemplate jdbcTemplate,
                          @Value("${history.max-messages}") int maxMessages) {
        this.jdbcTemplate = jdbcTemplate;
        this.maxMessages = maxMessages;
    }

    /**
     * Liefert die neuesten Nachrichten eines Raums, die älteste zuerst.
     *
     * Ist PostgreSQL nicht erreichbar, wirft JdbcTemplate eine
     * DataAccessException. Daraus macht MessageExceptionHandler ein 503.
     */
    public List<ChatMessage> findLatestInRoom(UUID roomId) {
        return jdbcTemplate.query(SELECT_LATEST_IN_ROOM, this::toChatMessage, roomId, maxMessages);
    }

    /**
     * Macht aus einer Zeile der Tabelle eine ChatMessage, also dasselbe
     * Format, das auch im Stream als data: hinausgeht (Spezifikation 4.2).
     */
    private ChatMessage toChatMessage(ResultSet row, int rowNumber) throws SQLException {
        UUID id = row.getObject("id", UUID.class);
        UUID roomId = row.getObject("room_id", UUID.class);
        String senderId = row.getString("sender_id");
        String senderName = row.getString("sender_name");
        String content = row.getString("content");
        OffsetDateTime sentAtWithOffset = row.getObject("sent_at", OffsetDateTime.class);
        Instant sentAt = sentAtWithOffset.toInstant();
        return new ChatMessage(id, roomId, senderId, senderName, content, sentAt);
    }
}
