package com.danasea.backend.modules.communication.application.realtime;

import java.util.UUID;

public record RealtimeNotificationReadEvent(
        UUID userId,
        UUID notificationId,
        boolean readAll
) {}
