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

    private static final String REDACTED_CARD_TOKEN = "[REDACTED_CARD]";
    private static final String REDACTED_PASSPORT_TOKEN = "[REDACTED_PASSPORT]";
    private static final String REDACTED_PHONE_TOKEN = "[REDACTED_PHONE]";
    private static final String REDACTED_EMAIL_TOKEN = "[REDACTED_EMAIL]";
    private static final java.util.regex.Pattern OFFICIAL_SUPPORT_EMAIL = java.util.regex.Pattern.compile(
            "(?i)\\bsupport@danasea\\.vn\\b");
    private static final java.util.regex.Pattern UUID_PATTERN = java.util.regex.Pattern.compile(
            "\\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\\b");
    private static final java.util.regex.Pattern PAYMENT_CARD_CANDIDATE = java.util.regex.Pattern.compile(
            "(?<![+\\dA-Za-z._-])(?:\\d[ -]?){12,18}\\d(?![\\dA-Za-z._-])");
    private static final java.util.regex.Pattern PASSPORT_WITH_CUE = java.util.regex.Pattern.compile(
            "(?iu)\\b(hộ\\s*chiếu|ho\\s*chieu|passport)\\b(\\s*(?:[:#]|\\b(?:số|so|no\\.?|number)\\b[:\\s]*)?\\s*)([A-Z]{1,2}\\d{6,8}|\\d{7,9})\\b");
    private static final java.util.regex.Pattern STANDALONE_CCCD = java.util.regex.Pattern.compile(
            "(?<![+\\d.,-])\\d{12}(?![\\d.,-])");
    private static final java.util.regex.Pattern VN_PHONE = java.util.regex.Pattern.compile(
            "(?<![\\w+])(?:\\+84|84|0)(?:[ .-]?(?:3|5|7|8|9)\\d(?:[ .-]?\\d){7})(?!\\d)");
    private static final java.util.regex.Pattern EMAIL_PATTERN = java.util.regex.Pattern.compile(
            "(?<![\\w.%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}(?![\\w-])");

    public static String sanitizeForStorage(String text) {
        if (text == null || text.isBlank()) {
            return text;
        }
        if (isIdentityDocumentSubmission(text)) {
            return REDACTED_REQUEST_PLACEHOLDER;
        }
        java.util.List<String> preservedTokens = new java.util.ArrayList<>();
        java.util.List<String> preservedValues = new java.util.ArrayList<>();
        String sanitized = preservePattern(text, UUID_PATTERN, preservedTokens, preservedValues);
        sanitized = preservePattern(sanitized, OFFICIAL_SUPPORT_EMAIL, preservedTokens, preservedValues);

        String norm = normalize(sanitized);
        if (IDENTITY_DOCUMENT_NOUN.matcher(norm).find() && ID_NUMBER_LITERAL.matcher(sanitized).find()) {
            sanitized = ID_NUMBER_LITERAL.matcher(sanitized).replaceAll(REDACTED_ID_TOKEN);
        }
        sanitized = redactLuhnCards(sanitized);
        sanitized = PASSPORT_WITH_CUE.matcher(sanitized).replaceAll("$1$2" + REDACTED_PASSPORT_TOKEN);
        sanitized = STANDALONE_CCCD.matcher(sanitized).replaceAll(REDACTED_ID_TOKEN);
        sanitized = VN_PHONE.matcher(sanitized).replaceAll(REDACTED_PHONE_TOKEN);
        sanitized = EMAIL_PATTERN.matcher(sanitized).replaceAll(REDACTED_EMAIL_TOKEN);

        for (int i = preservedTokens.size() - 1; i >= 0; i--) {
            sanitized = sanitized.replace(preservedTokens.get(i), preservedValues.get(i));
        }
        return sanitized;
    }

    public static String sanitizeTitle(String text) {
        return sanitizeForStorage(text);
    }

    public static String sanitizeForLog(String text) {
        if (text == null || text.isBlank()) {
            return text;
        }
        String sanitized = sanitizeForStorage(text);
        if (sanitized.length() <= 500) {
            return sanitized;
        }
        return sanitized.substring(0, 500) + "...(truncated)";
    }

    private static String preservePattern(
            String input,
            java.util.regex.Pattern pattern,
            java.util.List<String> tokens,
            java.util.List<String> values) {
        java.util.regex.Matcher matcher = pattern.matcher(input);
        StringBuffer sb = new StringBuffer();
        while (matcher.find()) {
            String token;
            int idx = tokens.size();
            do {
                token = alphabeticToken(idx++);
            } while (input.contains(token) || tokens.contains(token));
            tokens.add(token);
            values.add(matcher.group());
            matcher.appendReplacement(sb, java.util.regex.Matcher.quoteReplacement(token));
        }
        matcher.appendTail(sb);
        return sb.toString();
    }

    private static String alphabeticToken(int index) {
        int n = index;
        char[] suffix = new char[4];
        for (int i = 3; i >= 0; i--) {
            suffix[i] = (char) ('A' + (n % 26));
            n /= 26;
        }
        return "__DANASEA_PRESERVED_" + new String(suffix) + "__";
    }

    private static String redactLuhnCards(String input) {
        java.util.regex.Matcher matcher = PAYMENT_CARD_CANDIDATE.matcher(input);
        StringBuffer sb = new StringBuffer();
        while (matcher.find()) {
            String raw = matcher.group();
            String digits = raw.replaceAll("\\D", "");
            if (digits.length() >= 13 && digits.length() <= 19 && isValidLuhn(digits)) {
                matcher.appendReplacement(sb, java.util.regex.Matcher.quoteReplacement(REDACTED_CARD_TOKEN));
            } else {
                matcher.appendReplacement(sb, java.util.regex.Matcher.quoteReplacement(raw));
            }
        }
        matcher.appendTail(sb);
        return sb.toString();
    }

    private static boolean isValidLuhn(String digits) {
        int sum = 0;
        boolean alternate = false;
        for (int i = digits.length() - 1; i >= 0; i--) {
            int n = digits.charAt(i) - '0';
            if (n < 0 || n > 9) {
                return false;
            }
            if (alternate) {
                n *= 2;
                if (n > 9) {
                    n -= 9;
                }
            }
            sum += n;
            alternate = !alternate;
        }
        return sum % 10 == 0;
    }
}
