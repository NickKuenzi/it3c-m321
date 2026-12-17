package ch.benedict.m321.chatservice.controller;

import org.junit.jupiter.api.Test;
import org.springframework.amqp.AmqpException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.ResponseEntity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * Ist RabbitMQ nicht erreichbar, darf der Benutzer keine 500 sehen und
 * schon gar kein stilles "ok". 503 heisst: nimm es nochmal, später.
 */
class MessageExceptionHandlerTest {

    /** Ist der Broker weg, antwortet der Dienst mit 503 und einer Erklärung. */
    @Test
    void answersWithServiceUnavailable() {
        MessageExceptionHandler handler = new MessageExceptionHandler();
        AmqpException exception = new AmqpException("Broker nicht erreichbar");

        ResponseEntity<String> response = handler.handleBrokerNotAvailable(exception);

        assertEquals(503, response.getStatusCode().value());
        assertNotNull(response.getBody());
    }

    /** Ist PostgreSQL weg, antwortet der Verlauf mit 503 statt 500 (Spezifikation 4.2). */
    @Test
    void answersWithServiceUnavailableWhenDatabaseIsDown() {
        MessageExceptionHandler handler = new MessageExceptionHandler();
        DataAccessResourceFailureException exception =
                new DataAccessResourceFailureException("Datenbank nicht erreichbar");

        ResponseEntity<String> response = handler.handleDatabaseNotAvailable(exception);

        assertEquals(503, response.getStatusCode().value());
        assertNotNull(response.getBody());
    }
}
