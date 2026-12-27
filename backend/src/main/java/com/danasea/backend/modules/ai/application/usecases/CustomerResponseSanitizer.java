package com.danasea.backend.modules.ai.application.usecases;

import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Strips internal system tokens, boolean/enum flags, table names, and unrequested
 * internal entity codes from customer-facing assistant prose while preserving
 * customer order/dispute codes and review highlight UUID citations.
 */
final class CustomerResponseSanitizer {

    private static final String INTERNAL_CODE_PREFIXES =
            "(?:SRV|SVC|SLOT|OPT|EQP|VEN|VND|PAYU|PAYV|STL|USR|CASE|APP|DOC|LOG)";

    private static final Pattern CODE_PATTERN = Pattern.compile(
            "(?<![A-Za-z0-9-])#?(" + INTERNAL_CODE_PREFIXES + "-[0-9A-Fa-f]{6,12})(?![A-Za-z0-9-])",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern INTERNAL_KV_PAREN = Pattern.compile(
            "[ \\t]*\\(\\s*(?:[^()\\r\\n]*?\\b(?:bookingAuthorized|booking_authorized|weatherStatus|weather_status|"
                    + "forecastTier|alertLevel|requiresRevalidation|errorCode|responseStatus|enabled\\s*=\\s*(?:true|false))\\b[^()\\r\\n]*)\\)",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern INTERNAL_KV_INLINE = Pattern.compile(
            "(?:^|(?<=[\\s(\\[,;]))`?\\b(?:bookingAuthorized|booking_authorized|weatherStatus|weather_status|"
                    + "forecastTier|alertLevel|requiresRevalidation|errorCode|responseStatus)\\b\\s*[:=]\\s*"
                    + "(?:true|false|[A-Z][A-Z0-9_]{1,40})`?",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern INTERNAL_PAREN_TOKEN = Pattern.compile(
            "[ \\t]*\\(\\s*(?:(?:mã\\s+lý\\s+do|reason)\\s+)?`?(?:"
                    + "YELLOW\\s*/\\s*CAUTION|GREEN\\s*/\\s*ACCEPTABLE|RED\\s*/\\s*UNSAFE|"
                    + "PRICE_CHANGED|out_of_stock|SLOT_UNAVAILABLE|SLOT_WEATHER_UNSAFE|"
                    + "ai_confirmation_outcomes|enabled\\s*=\\s*(?:true|false)|"
                    + "STANDARD_24H_V2|LEGACY_TIERED_V1|EXPLICIT_BOOKING_INTENT_REQUIRED|"
                    + "WAITING_FOR_FORECAST_BEYOND_16_DAYS|PROVISIONAL_9_TO_16_DAYS"
                    + ")`?\\s*\\)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE
    );

    private static final Pattern INTERNAL_INLINE_CONSTANTS = Pattern.compile(
            "`?(?:SLOT_WEATHER_UNSAFE|OUT_OF_FORECAST_HORIZON_16D|WAITING_FOR_FORECAST_BEYOND_16_DAYS|"
                    + "PROVISIONAL_9_TO_16_DAYS|WEATHER_SAFE_FILTER_UNVERIFIED_BEYOND_16_DAYS|"
                    + "UNFILLED_DAY_PART|MEALS_AND_TRANSFER_COSTS_NOT_INCLUDED|"
                    + "REVALIDATE_WEATHER_AND_INVENTORY_BEFORE_BOOKING|EXPLICIT_BOOKING_INTENT_REQUIRED|"
                    + "CURRENT_INVENTORY_REVALIDATED_AT_BOOKING|ai_confirmation_outcomes|"
                    + "YELLOW\\s*/\\s*CAUTION|GREEN\\s*/\\s*ACCEPTABLE|RED\\s*/\\s*UNSAFE)`?"
    );

    private static final Pattern CODE_IN_PAREN = Pattern.compile(
            "[ \\t]*\\(\\s*(?:(?:Mã(?:\\s+(?:dịch\\s+vụ|suất|ca|gói|tùy\\s+chọn|hệ\\s+thống|tham\\s+chiếu))?|"
                    + "Code|ID|Service(?:\\s+code)?|Slot(?:\\s+code)?|Option(?:\\s+code)?)\\s*[:\\-]?\\s*)?"
                    + "`?#?(" + INTERNAL_CODE_PREFIXES + "-[0-9A-Fa-f]{6,12})`?\\s*\\)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE
    );

    private static final Pattern CODE_STANDALONE = Pattern.compile(
            "(?:(?:Mã(?:\\s+(?:dịch\\s+vụ|suất|ca|gói|tùy\\s+chọn|hệ\\s+thống|tham\\s+chiếu))?|"
                    + "Code|ID)\\s*[:\\-]\\s*)?`?#?(" + INTERNAL_CODE_PREFIXES + "-[0-9A-Fa-f]{6,12})`?(?![A-Za-z0-9-])",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE
    );

    private static final Pattern EMPTY_PARENS = Pattern.compile("\\(\\s*(?:[:;,\\-/]+\\s*)?\\)");
    private static final Pattern OPEN_PAREN_SPACE = Pattern.compile("\\([ \\t]+");
    private static final Pattern SPACE_BEFORE_PUNCT = Pattern.compile("[ \\t]+([.,;:!?)])");
    private static final Pattern MULTI_HSPACE = Pattern.compile("[ \\t]{2,}");
    private static final Pattern DANGLING_PAREN_TAIL = Pattern.compile("\\(\\s*[:;\\-]+\\s*\\)");

    private CustomerResponseSanitizer() {}

    static String sanitize(String content, String userMessage) {
        if (content == null || content.isBlank()) {
            return content;
        }

        Set<String> userMentionedCodes = extractMentionedCodes(userMessage);
        String sanitized = INTERNAL_KV_PAREN.matcher(content).replaceAll("");
        sanitized = INTERNAL_KV_INLINE.matcher(sanitized).replaceAll("");
        sanitized = INTERNAL_PAREN_TOKEN.matcher(sanitized).replaceAll("");
        sanitized = INTERNAL_INLINE_CONSTANTS.matcher(sanitized).replaceAll("");
        sanitized = stripUnrequestedCodes(sanitized, CODE_IN_PAREN, userMentionedCodes);
        sanitized = stripUnrequestedCodes(sanitized, CODE_STANDALONE, userMentionedCodes);
        return cleanupFormatting(sanitized);
    }

    private static Set<String> extractMentionedCodes(String userMessage) {
        Set<String> codes = new HashSet<>();
        if (userMessage == null || userMessage.isBlank()) {
            return codes;
        }
        Matcher matcher = CODE_PATTERN.matcher(userMessage);
        while (matcher.find()) {
            codes.add(matcher.group(1).toUpperCase(Locale.ROOT));
        }
        return codes;
    }

    private static String stripUnrequestedCodes(String input, Pattern pattern, Set<String> userMentionedCodes) {
        Matcher matcher = pattern.matcher(input);
        StringBuilder out = new StringBuilder(input.length());
        while (matcher.find()) {
            String code = matcher.group(1).toUpperCase(Locale.ROOT);
            if (userMentionedCodes.contains(code)) {
                matcher.appendReplacement(out, Matcher.quoteReplacement(matcher.group(0)));
            } else {
                matcher.appendReplacement(out, "");
            }
        }
        matcher.appendTail(out);
        return out.toString();
    }

    private static String cleanupFormatting(String input) {
        String[] lines = input.split("\\n", -1);
        StringBuilder result = new StringBuilder(input.length());
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            line = EMPTY_PARENS.matcher(line).replaceAll("");
            line = DANGLING_PAREN_TAIL.matcher(line).replaceAll("");
            line = OPEN_PAREN_SPACE.matcher(line).replaceAll("(");
            line = SPACE_BEFORE_PUNCT.matcher(line).replaceAll("$1");
            line = MULTI_HSPACE.matcher(line).replaceAll(" ");
            line = line.replaceAll("[ \\t]+$", "");
            if (i > 0) {
                result.append('\n');
            }
            result.append(line);
        }
        return result.toString().trim();
    }
}
