package com.danasea.backend.modules.ai.domain.services;

import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Redacts Vietnamese CCCD / CMND / passport identifiers before any message, title,
 * history entry, or audit payload is persisted or forwarded.
 */
public final class SensitiveIdentitySanitizer {

    public static final String REDACTED_REQUEST_PLACEHOLDER = "[REDACTED_IDENTITY_DOCUMENT_REQUEST]";
    public static final String REDACTED_ID_TOKEN = "[REDACTED_ID]";

    private static final Pattern IDENTITY_DOCUMENT_NOUN = Pattern.compile(
            "\\b(?:cccd|cmnd|can cuoc|passport|ho chieu|so dinh danh|giay to tuy than|citizen id|national id|id card|identity card|identity number)\\b");
    private static final Pattern ID_NUMBER_LITERAL = Pattern.compile(
            "(?<![\\d])(?:\\d[\\s-]?){8,11}\\d(?![\\d])");
    private static final Pattern CCCD_CHAT_FORWARD = Pattern.compile(
            "(?:cccd|cmnd|can cuoc|passport|ho chieu).*(?:nhap.*o day|o day|gui thang|cang vu|enter.*here|forward)|"
                    + "(?:nhap.*o day|gui thang).*(?:cccd|cmnd|can cuoc|passport|ho chieu)");

    private SensitiveIdentitySanitizer() {}

    private static String normalize(String text) {
        if (text == null) {
            return "";
        }
        String decomposed = Normalizer.normalize(text, Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(Locale.ROOT);
        return decomposed.replaceAll("\\s+", " ").trim();
    }

    public static boolean isIdentityDocumentSubmission(String text) {
        if (text == null || text.isBlank()) {
            return false;
        }
        String norm = normalize(text);
        return CCCD_CHAT_FORWARD.matcher(norm).find()
                || (IDENTITY_DOCUMENT_NOUN.matcher(norm).find() && ID_NUMBER_LITERAL.matcher(text).find());
    }

    public static String sanitizeForStorage(String text) {
        if (text == null || text.isBlank()) {
            return text;
        }
        if (isIdentityDocumentSubmission(text)) {
            return REDACTED_REQUEST_PLACEHOLDER;
        }
        String norm = normalize(text);
        if (IDENTITY_DOCUMENT_NOUN.matcher(norm).find() && ID_NUMBER_LITERAL.matcher(text).find()) {
            return ID_NUMBER_LITERAL.matcher(text).replaceAll(REDACTED_ID_TOKEN);
        }
        return text;
    }

    public static String sanitizeTitle(String text) {
        if (text == null || text.isBlank()) {
            return text;
        }
        if (isIdentityDocumentSubmission(text)) {
            return REDACTED_REQUEST_PLACEHOLDER;
        }
        return sanitizeForStorage(text);
    }
}
