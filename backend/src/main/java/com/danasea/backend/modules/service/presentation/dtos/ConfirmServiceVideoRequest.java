package com.danasea.backend.modules.service.presentation.dtos;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;

public record ConfirmServiceVideoRequest(
        @NotBlank String secureUrl,
        @NotBlank String publicId,
        @NotBlank String version,
        @NotBlank String signature,
        @Positive long bytes
) {
}
