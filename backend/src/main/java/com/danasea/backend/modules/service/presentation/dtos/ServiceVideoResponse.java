package com.danasea.backend.modules.service.presentation.dtos;

import java.util.UUID;

public record ServiceVideoResponse(
        UUID serviceId,
        String videoUrl
) {
}
