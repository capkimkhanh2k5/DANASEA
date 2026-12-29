package com.danasea.backend.shared.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;

class GlobalExceptionHandlerTest {

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new FailingController())
            .setControllerAdvice(handler)
            .build();

    @Test
    void asyncDisconnectOnSseStreamDoesNotFailWithNotWritable() throws Exception {
        mvc.perform(get("/test-errors/sse-disconnect"))
                .andExpect(status().isOk());
    }

    @Test
    void unexpectedExceptionSkipsJsonBodyWhenResponseIsSse() {
        MockHttpServletResponse response = new MockHttpServletResponse();
        response.setContentType(MediaType.TEXT_EVENT_STREAM_VALUE);

        ResponseEntity<ErrorResponse> result = handler.handleUnexpectedException(
                new IllegalStateException("stream closed"), response);

        assertThat(result).isNull();
    }

    @Test
    void unexpectedExceptionReturnsInternalErrorJsonForNormalRequests() throws Exception {
        mvc.perform(get("/test-errors/boom"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("INTERNAL_ERROR"));

        MockHttpServletResponse response = new MockHttpServletResponse();
        ResponseEntity<ErrorResponse> direct = handler.handleUnexpectedException(
                new RuntimeException("boom"), response);
        assertThat(direct).isNotNull();
        assertThat(direct.getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
    }

    @RestController
    static class FailingController {
        @GetMapping("/test-errors/sse-disconnect")
        void sseDisconnect(HttpServletResponse response) throws AsyncRequestNotUsableException {
            response.setContentType(MediaType.TEXT_EVENT_STREAM_VALUE);
            throw new AsyncRequestNotUsableException("Servlet container error notification for disconnected client");
        }

        @GetMapping("/test-errors/boom")
        void boom() {
            throw new IllegalStateException("unexpected");
        }
    }
}
