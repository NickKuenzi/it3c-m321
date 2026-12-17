package ch.benedict.m321.chatservice.controller;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.containers.RabbitMQContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Prüft GET /messages gegen eine echte PostgreSQL (Spezifikation 4.2, S2).
 *
 * Die Tabelle legt sonst der batch-writer an. Hier gibt es keinen
 * batch-writer, darum legt der Test sie mit derselben Struktur selbst an.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
class HistoryControllerIntegrationTest {

    /** Der chat-service startet nur mit Broker, darum auch hier ein RabbitMQ. */
    @Container
    @ServiceConnection
    static RabbitMQContainer rabbitMq = new RabbitMQContainer("rabbitmq:3.13-management");

    /** Die Datenbank, aus der der Verlauf gelesen wird. */
    @Container
    @ServiceConnection
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:17");

    /** Dieselbe Tabelle wie in batch-writer/src/main/resources/schema.sql. */
    private static final String CREATE_TABLE = """
            CREATE TABLE IF NOT EXISTS message (
                id          UUID        PRIMARY KEY,
                room_id     UUID        NOT NULL,
                sender_id   VARCHAR     NOT NULL,
                sender_name VARCHAR     NOT NULL,
                content     TEXT        NOT NULL,
                sent_at     TIMESTAMPTZ NOT NULL
            )
            """;

    private static final String INSERT_MESSAGE =
            "INSERT INTO message (id, room_id, sender_id, sender_name, content, sent_at) VALUES (?, ?, ?, ?, ?, ?)";

    /** Fester Startzeitpunkt, damit die Reihenfolge der Testnachrichten eindeutig ist. */
    private static final Instant START = Instant.parse("2026-12-17T10:00:00Z");

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    /** Vor jedem Test: Tabelle anlegen und leeren, damit sich Tests nicht stören. */
    @BeforeEach
    void prepareEmptyTable() {
        jdbcTemplate.execute(CREATE_TABLE);
        jdbcTemplate.execute("TRUNCATE message");
    }

    /**
     * Nur die Nachrichten des gewünschten Raums kommen zurück, die älteste
     * zuerst, mit allen Feldern wie im Stream.
     */
    @Test
    void returnsMessagesOfOneRoomOldestFirst() throws Exception {
        UUID roomA = UUID.randomUUID();
        UUID roomB = UUID.randomUUID();
        insertMessage(roomA, "erste", 1);
        insertMessage(roomB, "anderer Raum", 2);
        insertMessage(roomA, "zweite", 3);

        mockMvc.perform(get("/messages").param("roomId", roomA.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].content").value("erste"))
                .andExpect(jsonPath("$[1].content").value("zweite"))
                .andExpect(jsonPath("$[0].id").exists())
                .andExpect(jsonPath("$[0].roomId").value(roomA.toString()))
                .andExpect(jsonPath("$[0].senderId").value("sender-1"))
                .andExpect(jsonPath("$[0].senderName").value("Anna"))
                .andExpect(jsonPath("$[0].sentAt").value("2026-12-17T10:00:01Z"));
    }

    /**
     * Bei mehr als 100 Nachrichten kommen genau die 100 neuesten, und auch
     * diese die älteste zuerst. Von 105 fallen also die ersten 5 weg.
     */
    @Test
    void returnsAtMostTheNewestHundredMessages() throws Exception {
        UUID room = UUID.randomUUID();
        for (int i = 1; i <= 105; i++) {
            insertMessage(room, "Nachricht " + i, i);
        }

        mockMvc.perform(get("/messages").param("roomId", room.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(100))
                .andExpect(jsonPath("$[0].content").value("Nachricht 6"))
                .andExpect(jsonPath("$[99].content").value("Nachricht 105"));
    }

    /** Ein Raum ohne Nachrichten liefert eine leere Liste, keinen Fehler. */
    @Test
    void returnsEmptyListForRoomWithoutMessages() throws Exception {
        UUID emptyRoom = UUID.randomUUID();

        mockMvc.perform(get("/messages").param("roomId", emptyRoom.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    /** Eine roomId, die keine UUID ist, ergibt 400 (Spezifikation 4.2). */
    @Test
    void rejectsInvalidRoomId() throws Exception {
        mockMvc.perform(get("/messages").param("roomId", "kein-raum"))
                .andExpect(status().isBadRequest());
    }

    /** Ohne roomId gibt es keinen Raum, also ebenfalls 400. */
    @Test
    void rejectsMissingRoomId() throws Exception {
        mockMvc.perform(get("/messages"))
                .andExpect(status().isBadRequest());
    }

    /**
     * Schreibt eine Nachricht direkt in die Tabelle, so wie es sonst der
     * batch-writer tut. secondsAfterStart bestimmt die Reihenfolge.
     */
    private void insertMessage(UUID roomId, String content, int secondsAfterStart) {
        UUID id = UUID.randomUUID();
        Instant sentAt = START.plusSeconds(secondsAfterStart);
        Timestamp sentAtTimestamp = Timestamp.from(sentAt);
        jdbcTemplate.update(INSERT_MESSAGE, id, roomId, "sender-1", "Anna", content, sentAtTimestamp);
    }
}
