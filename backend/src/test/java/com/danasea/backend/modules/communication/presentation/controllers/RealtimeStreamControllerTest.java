package com.danasea.backend.modules.communication.presentation.controllers;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.danasea.backend.modules.communication.application.realtime.RealtimeEventBroker;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

class RealtimeStreamControllerTest {

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void streamRequiresAuthenticatedUser() {
        RealtimeEventBroker broker = mock(RealtimeEventBroker.class);
        RealtimeStreamController controller = new RealtimeStreamController(broker);
        HttpServletResponse response = new MockHttpServletResponse();

        assertThrows(AccessDeniedException.class, () -> controller.stream(response));
    }

    @Test
    void streamSetsNoBufferingHeadersAndSubscribesCurrentUser() {
        UUID userId = UUID.randomUUID();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(userId, null, List.of())
        );

        RealtimeEventBroker broker = mock(RealtimeEventBroker.class);
        SseEmitter expected = new SseEmitter();
        when(broker.subscribe(userId)).thenReturn(expected);

        RealtimeStreamController controller = new RealtimeStreamController(broker);
        MockHttpServletResponse response = new MockHttpServletResponse();

        SseEmitter actual = controller.stream(response);

        assertSame(expected, actual);
        assertEquals("no", response.getHeader("X-Accel-Buffering"));
        assertEquals("no-cache, no-transform", response.getHeader("Cache-Control"));
        verify(broker).subscribe(userId);
    }
}
