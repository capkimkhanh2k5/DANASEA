package com.danasea.backend.modules.communication.infrastructure.email;

import java.time.OffsetDateTime;
import java.util.UUID;

import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.danasea.backend.modules.communication.application.email.EmailRequest;
import com.danasea.backend.modules.communication.application.email.TransactionalEmailPort;
import com.danasea.backend.modules.communication.domain.models.EmailDeliveryMode;
import com.danasea.backend.modules.communication.infrastructure.email.repositories.JpaTransactionalEmailDeliveryRepository;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Slf4j
@Component
@RequiredArgsConstructor
public class TransactionalEmailOutboxWriter implements TransactionalEmailPort {

    private final JpaTransactionalEmailDeliveryRepository repository;
    private final TransactionalEmailProperties properties;
    private final ObjectMapper objectMapper;

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean enqueue(EmailRequest request) {
        if (request == null || !properties.allows(request)) {
            return false;
        }

        EmailDeliveryMode mode = properties.getDeliveryMode();

        String payloadJson = "{}";
        try {
            if (request.payload() != null && !request.payload().isEmpty()) {
                payloadJson = objectMapper.writeValueAsString(request.payload());
            }
        } catch (JacksonException e) {
            log.error("Failed to serialize transactional email payload for businessKey={}", request.businessKey(), e);
            throw new IllegalArgumentException("Invalid payload for email request", e);
        }

        OffsetDateTime now = OffsetDateTime.now();
        UUID id = UUID.randomUUID();
        return repository.insertOnConflictDoNothing(
                id,
                request.type().name(),
                request.businessKey(),
                request.recipientKey(),
                request.family().name(),
                mode.name(),
                request.payloadVersion(),
                payloadJson,
                request.occurredAt(),
                request.dueAt(),
                request.expiresAt(),
                now
        ) > 0;
    }
}
