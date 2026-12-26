package com.danasea.backend.modules.communication.application.realtime;

import java.util.LinkedHashMap;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
@RequiredArgsConstructor
public class RealtimeEventListener {

    private final RealtimeEventBroker broker;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onChatMessage(RealtimeChatMessageEvent event) {
        if (event == null || event.message() == null) {
            return;
        }
        if (event.customerUserId() != null) {
            broker.sendToUser(event.customerUserId(), "chat.message", event.message());
        }
        if (event.vendorUserId() != null && !event.vendorUserId().equals(event.customerUserId())) {
            broker.sendToUser(event.vendorUserId(), "chat.message", event.message());
        }
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onNotificationCreated(RealtimeNotificationEvent event) {
        if (event == null || event.recipientUserId() == null || event.notification() == null) {
            return;
        }
        broker.sendToUser(event.recipientUserId(), "notification.created", event.notification());
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onNotificationRead(RealtimeNotificationReadEvent event) {
        if (event == null || event.userId() == null) {
            return;
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("readAll", event.readAll());
        if (event.notificationId() != null) {
            payload.put("notificationId", event.notificationId());
        }
        broker.sendToUser(event.userId(), "notification.read", payload);
    }
}
