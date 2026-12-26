package com.danasea.backend.modules.communication.application.realtime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

class RealtimeEventBrokerTest {

    @Test
    void subscribeCapsConnectionsPerUserAndShutdownCleansUp() {
        RealtimeEventBroker broker = new RealtimeEventBroker();
        UUID userId = UUID.randomUUID();

        for (int i = 0; i < RealtimeEventBroker.MAX_EMITTERS_PER_USER + 2; i++) {
            SseEmitter emitter = broker.subscribe(userId);
            assertNotNull(emitter);
        }

        assertEquals(RealtimeEventBroker.MAX_EMITTERS_PER_USER, broker.activeConnectionsCount(userId));
        broker.sendToUser(userId, "notification.created", Map.of("id", "n1"));
        broker.sendHeartbeats();
        broker.shutdown();
        assertEquals(0, broker.activeConnectionsCount(userId));
    }

    @Test
    void subscribeRejectsNullUserId() {
        RealtimeEventBroker broker = new RealtimeEventBroker();
        assertThrows(IllegalArgumentException.class, () -> broker.subscribe(null));
    }
}
