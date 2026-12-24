package com.danasea.backend.modules.flashsale.domain;

import java.time.Instant;
import java.util.UUID;

public record FlashSaleCampaign(
        UUID id,
        String name,
        String scopeType,
        UUID scopeTargetId,
        Instant startsAt,
        Instant endsAt,
        UUID createdBy,
        Instant createdAt
) {}
