package com.danasea.backend.modules.ai.infrastructure.adapters;

import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Component;

import com.danasea.backend.modules.account.application.api.AccountInternalApi;
import com.danasea.backend.modules.account.domain.models.Role;
import com.danasea.backend.modules.ai.application.ports.CustomerSupportNoticePort;
import com.danasea.backend.modules.ai.application.ports.CustomerSupportRequestStorePort.Request;
import com.danasea.backend.modules.communication.application.dtos.NotificationCommand;
import com.danasea.backend.modules.communication.application.email.EmailRequest;
import com.danasea.backend.modules.communication.application.email.TransactionalEmailPort;
import com.danasea.backend.modules.communication.application.usecases.SendNotificationUseCase;
import com.danasea.backend.modules.communication.domain.models.NotificationChannel;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
import com.danasea.backend.shared.i18n.LocalizedMessageRef;

import lombok.RequiredArgsConstructor;

@Component
@RequiredArgsConstructor
public class CustomerSupportNoticeAdapter implements CustomerSupportNoticePort {
    private final AccountInternalApi accounts;
    private final SendNotificationUseCase notifications;

    @Autowired(required = false)
    private TransactionalEmailPort transactionalEmailPort;

    public void setTransactionalEmailPort(TransactionalEmailPort transactionalEmailPort) {
        this.transactionalEmailPort = transactionalEmailPort;
    }

    @Override public void created(Request request) {
        send(request.ownerId(), request, "notification.ai.support.received.title", "notification.ai.support.received.body", request.id());
        int page = 0;
        while (true) {
            var admins = accounts.findUsers(PageRequest.of(page, 100), Role.ADMIN, false, null);
            admins.getContent().forEach(admin -> send(admin.getId(), request, "notification.ai.support.queue.title", "notification.ai.support.queue.body", request.id()));
            if (!admins.hasNext()) break;
            page++;
        }
        if (transactionalEmailPort != null && request != null && request.id() != null) {
            OffsetDateTime now = OffsetDateTime.now();
            String message = request.message() != null ? request.message().trim() : "";
            if (message.length() > 400) {
                message = message.substring(0, 397) + "...";
            }
            Map<String, Object> payload = new HashMap<>();
            payload.put("requestId", request.id().toString());
            payload.put("orderId", request.orderId() != null ? request.orderId().toString() : "");
            payload.put("customerId", request.ownerId() != null ? request.ownerId().toString() : "");
            payload.put("kind", request.kind() != null ? request.kind() : "HANDOFF");
            payload.put("message", message);
            payload.put("desiredDate", request.desiredDate() != null ? request.desiredDate().toString() : "");
            payload.put("desiredSlotId", request.desiredSlotId() != null ? request.desiredSlotId().toString() : "");
            payload.put("occurredAt", now.toString());

            transactionalEmailPort.enqueue(new EmailRequest(
                    TransactionalEmailType.OPS_SUPPORT_REQUESTED,
                    "support-request:" + request.id() + ":created",
                    "OPS:SUPPORT",
                    now,
                    now,
                    null,
                    1,
                    payload
            ));
        }
    }
    @Override public void updated(Request request) {
        send(request.ownerId(), request, "notification.ai.support.updated.title", "notification.ai.support.updated.body", request.id(), request.status());
    }
    private void send(UUID recipient, Request request, String title, String body, Object... args) {
        notifications.execute(new NotificationCommand(recipient, "AI_SUPPORT_REQUEST", NotificationChannel.IN_APP,
                LocalizedMessageRef.of(title), LocalizedMessageRef.of(body, args), "AI_CUSTOMER_SUPPORT_REQUEST", request.id(), null));
    }
}
