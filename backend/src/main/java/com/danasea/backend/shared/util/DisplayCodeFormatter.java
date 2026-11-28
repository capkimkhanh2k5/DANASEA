package com.danasea.backend.shared.util;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Single source of truth for DANASEA standardized entity display codes.
 * Canonical prefixes:
 * <ul>
 *   <li>DB-persisted (13 tables): {@code ORD}, {@code SUB}, {@code DISP}, {@code REF},
 *       {@code PAYV} (vendor payout), {@code PAYU} (customer payment), {@code STL},
 *       {@code SRV}, {@code SLOT}, {@code ITIN}, {@code EQP}, {@code REV}, {@code VEN}</li>
 *   <li>Display-only: {@code USR}, {@code CASE}, {@code APP}, {@code DOC}, {@code LOG}</li>
 * </ul>
 * Mirrors Web {@code displayCode.ts}.
 */
public final class DisplayCodeFormatter {

    public static final String PREFIX_ORDER = "ORD";
    public static final String PREFIX_SUB_ORDER = "SUB";
    public static final String PREFIX_DISPUTE = "DISP";
    public static final String PREFIX_REFUND = "REF";
    public static final String PREFIX_PAYOUT = "PAYV";
    public static final String PREFIX_PAYMENT = "PAYU";
    public static final String PREFIX_SETTLEMENT = "STL";
    public static final String PREFIX_SERVICE = "SRV";
    public static final String PREFIX_SLOT = "SLOT";
    public static final String PREFIX_ITINERARY = "ITIN";
    public static final String PREFIX_EQUIPMENT = "EQP";
    public static final String PREFIX_REVIEW = "REV";
    public static final String PREFIX_VENDOR = "VEN";
    public static final String PREFIX_USER = "USR";
    public static final String PREFIX_CASE = "CASE";
    public static final String PREFIX_APPLICATION = "APP";
    public static final String PREFIX_DOCUMENT = "DOC";
    public static final String PREFIX_LOG = "LOG";

    private static final Pattern ALREADY_PREFIXED = Pattern.compile("^[A-Z]{2,6}-[0-9A-F]{6,12}(?:-\\d+)?$");
    private static final Pattern SEED_CODE = Pattern.compile(
            "^(?:ORD|SUB|DNS|DISP|REF|PAYV|PAYU|PAY|STL|SRV|SVC|SLOT|ITIN|EQP|EQ|REV|VEN|VND|USR|CUST|USER|CASE|APP|DOC|LOG)-([0-9A-F]{4})([0-9A-F]{4})(?:-\\d+)?$");

    private static final Map<String, String> LEGACY_PREFIX_ALIASES = Map.of(
            "CUST", PREFIX_USER,
            "USER", PREFIX_USER,
            "SVC", PREFIX_SERVICE,
            "EQ", PREFIX_EQUIPMENT,
            "VND", PREFIX_VENDOR,
            "DNS", PREFIX_ORDER
    );

    private static final List<String> ZERO_PAD_SEED_PREFIXES = List.of(
            "00010000", "00020000", "00040000", "00050000", "00060000",
            "00080000", "00090000", "b0010000", "b0020000", "00000000"
    );

    private static final Set<String> ZERO_PAD_SEED_HEADS = Set.of(
            "0001", "0002", "0004", "0005", "0006", "0008", "0009", "b001", "b002", "0000"
    );

    private static final Set<String> REPEAT_SEED_HEADS = Set.of(
            "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999",
            "aaaa", "bbbb", "cccc", "dddd", "eeee", "ffff"
    );

    private DisplayCodeFormatter() {
    }

    public static String canonicalPrefix(String rawPrefix) {
        if (rawPrefix == null || rawPrefix.isBlank()) {
            return PREFIX_ORDER;
        }
        String upper = rawPrefix.trim().toUpperCase(Locale.ROOT);
        return LEGACY_PREFIX_ALIASES.getOrDefault(upper, upper);
    }

    public static String formatOrExisting(String storedCode, UUID id, String prefix) {
        if (storedCode != null && !storedCode.isBlank()) {
            return normalizeCode(storedCode);
        }
        return format(id, prefix);
    }

    public static String format(UUID id, String prefix) {
        return id == null ? "" : format(id.toString(), prefix);
    }

    public static String format(String rawId, String prefix) {
        if (rawId == null || rawId.isBlank()) {
            return "";
        }
        String trimmed = rawId.trim();
        String upper = trimmed.startsWith("#") ? trimmed.substring(1).trim().toUpperCase(Locale.ROOT)
                : trimmed.toUpperCase(Locale.ROOT);
        if (ALREADY_PREFIXED.matcher(upper).matches()) {
            int dash = upper.indexOf('-');
            String existingPrefix = upper.substring(0, dash);
            String canonicalExisting = LEGACY_PREFIX_ALIASES.getOrDefault(existingPrefix, existingPrefix);
            return canonicalExisting + upper.substring(dash);
        }
        String effectivePrefix = canonicalPrefix(prefix);
        String clean = trimmed.replace("-", "").toLowerCase(Locale.ROOT);
        if (clean.length() < 8) {
            return effectivePrefix + "-" + clean.toUpperCase(Locale.ROOT);
        }
        String code = isSeedHex(clean)
                ? clean.substring(0, 4) + clean.substring(clean.length() - 4)
                : clean.substring(0, 8);
        return effectivePrefix + "-" + code.toUpperCase(Locale.ROOT);
    }

    public static String formatWithHash(UUID id, String prefix) {
        String code = format(id, prefix);
        return code.isEmpty() ? "" : "#" + code;
    }

    public static String formatWithHash(String storedCode, UUID id, String prefix) {
        String code = formatOrExisting(storedCode, id, prefix);
        return code.isEmpty() ? "" : "#" + code;
    }

    public static String normalizeCode(String raw) {
        if (raw == null) {
            return "";
        }
        String cleaned = raw.trim();
        if (cleaned.startsWith("#")) {
            cleaned = cleaned.substring(1).trim();
        }
        return cleaned.toUpperCase(Locale.ROOT);
    }

    public static boolean isSeedHex(String cleanHex) {
        if (cleanHex == null || cleanHex.length() < 8) {
            return false;
        }
        String lower = cleanHex.replace("-", "").toLowerCase(Locale.ROOT);
        for (String prefix : ZERO_PAD_SEED_PREFIXES) {
            if (lower.startsWith(prefix)) {
                return true;
            }
        }
        return lower.substring(0, 8).chars().distinct().count() <= 2;
    }

    /**
     * Reconstructs a full 36-char seed UUID ONLY when the 4-char head matches known
     * deterministic seed prefixes ({@code 0001}, {@code b001}, {@code 7777}, {@code eeee}, ...).
     * Never fabricates fake UUIDs for random UUIDv4 display codes.
     */
    public static Optional<UUID> tryReconstructSeedUuid(String rawCode) {
        String normalized = normalizeCode(rawCode);
        Matcher matcher = SEED_CODE.matcher(normalized);
        if (!matcher.matches()) {
            return Optional.empty();
        }
        String head = matcher.group(1).toLowerCase(Locale.ROOT);
        String tail = matcher.group(2).toLowerCase(Locale.ROOT);
        if (ZERO_PAD_SEED_HEADS.contains(head)) {
            return Optional.of(UUID.fromString(head + "0000-0000-0000-0000-00000000" + tail));
        }
        if (REPEAT_SEED_HEADS.contains(head)) {
            char d = head.charAt(0);
            String block8 = String.valueOf(d).repeat(8);
            String block4 = String.valueOf(d).repeat(4);
            return Optional.of(UUID.fromString(block8 + "-" + block4 + "-" + block4 + "-" + block4 + "-" + block8 + tail));
        }
        return Optional.empty();
    }
}
