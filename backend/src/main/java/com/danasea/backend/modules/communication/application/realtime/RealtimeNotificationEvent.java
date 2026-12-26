package com.danasea.backend.modules.communication.application.realtime;

import com.danasea.backend.modules.communication.presentation.dtos.NotificationResponse;
import java.util.UUID;

public record RealtimeNotificationEvent(
        UUID recipientUserId,
        NotificationResponse notification
) {}
