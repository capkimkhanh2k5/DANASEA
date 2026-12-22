package com.danasea.backend.modules.service.presentation.dtos;

public record VideoUploadSignatureResponse(
        String cloudName,
        String apiKey,
        long timestamp,
        String folder,
        String eager,
        boolean eagerAsync,
        String allowedFormats,
        String signature,
        String uploadUrl
) {
}
