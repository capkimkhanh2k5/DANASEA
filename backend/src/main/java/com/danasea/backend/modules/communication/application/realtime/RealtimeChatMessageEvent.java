package com.danasea.backend.modules.communication.application.realtime;

import com.danasea.backend.modules.communication.application.dtos.MessageResponse;
import java.util.UUID;

public record RealtimeChatMessageEvent(
        UUID customerUserId,
        UUID vendorUserId,
        MessageResponse message
) {}
