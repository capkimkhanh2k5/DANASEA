package com.danasea.backend.modules.communication.application.email;

import java.util.Objects;

/**
 * Binary inline CID attachment carried alongside a rendered HTML email.
 */
public record EmailInlineAsset(
        String contentId,
        String contentType,
        byte[] bytes
) {
    public EmailInlineAsset {
        if (contentId == null || contentId.isBlank()) {
            throw new IllegalArgumentException("contentId must not be null or blank");
        }
        if (contentType == null || contentType.isBlank()) {
            throw new IllegalArgumentException("contentType must not be null or blank");
        }
        bytes = Objects.requireNonNull(bytes, "bytes must not be null").clone();
    }

    @Override
    public byte[] bytes() {
        return bytes.clone();
    }
}
