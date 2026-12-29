package com.danasea.backend.shared.presentation;

import com.danasea.backend.modules.ai.domain.exceptions.AiConversationLocaleMismatchException;
import com.danasea.backend.security.authentication.domain.exceptions.EmailNotVerifiedException;
import com.danasea.backend.security.authentication.domain.exceptions.InvalidCredentialsException;
import com.danasea.backend.security.authentication.infrastructure.security.CookieUtils;
import com.danasea.backend.security.authentication.infrastructure.security.JwtProperties;
import org.springframework.beans.factory.annotation.Autowired;
import com.danasea.backend.security.authorization.domain.exceptions.AccessDeniedException;
import com.danasea.backend.shared.i18n.LocalizedException;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Locale;
import java.util.stream.Collectors;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.TypeMismatchException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@RestControllerAdvice
@Slf4j
public class GlobalExceptionHandler {

    private final LocalizedMessageService messages;
    private boolean cookieSecure = true;

    public GlobalExceptionHandler(LocalizedMessageService messages) {
        this.messages = messages;
    }

    public GlobalExceptionHandler() {
        this(LocalizedMessageService.standalone());
    }

    @Autowired(required = false)
    void setJwtProperties(JwtProperties jwtProperties) {
        this.cookieSecure = jwtProperties.cookieSecure();
    }

    @ExceptionHandler(LocalizedException.class)
    public ResponseEntity<ErrorResponse> handleLocalizedException(LocalizedException exception) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(new ErrorResponse(exception.getErrorCode(), messages.get(exception.getMessageRef())));
    }

    @ExceptionHandler(AiConversationLocaleMismatchException.class)
    public ResponseEntity<ErrorResponse> handleAiConversationLocaleMismatch(
            AiConversationLocaleMismatchException exception) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new ErrorResponse(exception.getErrorCode(), messages.get(exception.getMessageRef())));
    }

    @ExceptionHandler(InvalidCredentialsException.class)
    public ResponseEntity<ErrorResponse> handleInvalidCredentials(
            InvalidCredentialsException exception,
            HttpServletRequest request,
            HttpServletResponse response) {

        String requestUri = request != null ? request.getRequestURI() : null;
        if (requestUri == null || requestUri.startsWith("/api/auth/")) {
            CookieUtils.clearRefreshTokenCookie(response, cookieSecure);
        }

        if (exception instanceof EmailNotVerifiedException) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(new ErrorResponse("EMAIL_NOT_VERIFIED", messages.get("error.email_not_verified")));
        }

        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(new ErrorResponse("INVALID_CREDENTIALS", messages.get("error.invalid_credentials")));
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ErrorResponse> handleAccessDeniedException(AccessDeniedException ex) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(new ErrorResponse("ACCESS_DENIED", messages.get("error.access_denied")));
    }

    @ExceptionHandler(org.springframework.security.access.AccessDeniedException.class)
    public ResponseEntity<ErrorResponse> handleSpringAccessDeniedException(
            org.springframework.security.access.AccessDeniedException ex) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(new ErrorResponse("ACCESS_DENIED", messages.get("error.access_denied")));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ErrorResponse> handleIllegalArgumentException(IllegalArgumentException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(new ErrorResponse("INVALID_INPUT", messages.get("error.invalid_input")));
    }

    @ExceptionHandler({TypeMismatchException.class, HttpMessageNotReadableException.class,
            ServletRequestBindingException.class})
    public ResponseEntity<ErrorResponse> handleInvalidRequest(Exception exception) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(new ErrorResponse("INVALID_INPUT", messages.get("error.invalid_input")));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleMethodArgumentNotValid(MethodArgumentNotValidException exception) {
        String message = exception.getBindingResult().getFieldErrors().stream()
                .map(error -> error.getField() + ": " + error.getDefaultMessage())
                .collect(Collectors.joining(", "));

        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(new ErrorResponse("INVALID_INPUT", message));
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ErrorResponse> handleMissingEndpoint(NoResourceFoundException exception) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(new ErrorResponse("ENDPOINT_NOT_FOUND", messages.get("error.endpoint_not_found")));
    }

    @ExceptionHandler(ApiConflictException.class)
    public ResponseEntity<ErrorResponse> handleApiConflict(ApiConflictException exception) {
        String code = exception.getCode();
        String message = messages.getOrDefault("error." + code.toLowerCase(Locale.ROOT), exception.getReason());
        return ResponseEntity.status(HttpStatus.CONFLICT).body(new ErrorResponse(code, message));
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<ErrorResponse> handleResponseStatus(ResponseStatusException exception) {
        int status = exception.getStatusCode().value();
        String code;
        String messageKey;
        if (status == 409) {
            code = "RESCHEDULE_CONFLICT";
            messageKey = "error.reschedule_conflict";
        } else if (status == 404) {
            code = "ENDPOINT_NOT_FOUND";
            messageKey = "error.endpoint_not_found";
        } else if (status == 403) {
            code = "ACCESS_DENIED";
            messageKey = "error.access_denied";
        } else {
            code = "INVALID_INPUT";
            messageKey = "error.invalid_input";
        }
        return ResponseEntity.status(exception.getStatusCode()).body(new ErrorResponse(code, messages.get(messageKey)));
    }

    @ExceptionHandler(AsyncRequestNotUsableException.class)
    public void handleAsyncRequestNotUsable(AsyncRequestNotUsableException exception) {
        log.debug("Client disconnected before async/SSE response completed: {}", exception.getMessage());
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleUnexpectedException(
            Exception exception,
            HttpServletResponse response) {
        if (response != null && (response.isCommitted()
                || (response.getContentType() != null
                && response.getContentType().startsWith(MediaType.TEXT_EVENT_STREAM_VALUE)))) {
            log.debug("Skipping JSON error response for committed or SSE response: {}", exception.getMessage());
            return null;
        }
        log.error("Unhandled request failure", exception);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(new ErrorResponse("INTERNAL_ERROR", messages.get("error.internal")));
    }
}
