package com.danasea.backend.modules.communication.application.email;

import java.util.Map;

import lombok.Builder;

@Builder
public record RenderedEmail(
        String to,
        String subject,
        String textBody,
        String htmlBody,
        Map<String, EmailInlineAsset> inlineAssets
) {
    public RenderedEmail {
        if (to == null || to.isBlank()) {
            throw new IllegalArgumentException("Recipient email must not be null or blank");
        }
        if (subject == null || subject.isBlank()) {
            throw new IllegalArgumentException("Email subject must not be null or blank");
        }
        inlineAssets = (inlineAssets == null || inlineAssets.isEmpty())
                ? Map.of()
                : Map.copyOf(inlineAssets);
    }

    public RenderedEmail(String to, String subject, String textBody, String htmlBody) {
        this(to, subject, textBody, htmlBody, Map.of());
    }
}
