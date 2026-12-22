package com.danasea.backend.modules.service.presentation.dtos;

import jakarta.validation.constraints.NotBlank;

public record ConfirmServiceVideoRequest(
        @NotBlank String publicId,
        @NotBlank String version,
        @NotBlank String signature
) {
}
