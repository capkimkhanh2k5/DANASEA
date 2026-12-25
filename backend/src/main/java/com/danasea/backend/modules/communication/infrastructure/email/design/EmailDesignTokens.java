package com.danasea.backend.modules.communication.infrastructure.email.design;

import java.math.BigDecimal;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.NumberFormat;
import java.util.Locale;

import com.danasea.backend.shared.i18n.SupportedLanguage;

/**
 * Brand design tokens aligned with the DANASEA web design system and Gmail-safe inline CSS rules.
 */
public final class EmailDesignTokens {

    public static final String BRAND_NAME = "DANASEA";
    public static final String DEFAULT_SUPPORT_PHONE = "1900 6868";
    public static final String DEFAULT_SUPPORT_EMAIL = "support@danasea.vn";

    // Surfaces & Borders (aligned with frontend/src/index.css)
    public static final String BG_CANVAS = "#f2f6f7";
    public static final String BG_CARD = "#ffffff";
    public static final String BG_SUBTLE = "#f5fafb";
    public static final String BORDER_DEFAULT = "#dbe4e6";
    public static final String BORDER_DIVIDER = "#e6eef0";

    // Brand Colors
    public static final String PRIMARY = "#00646f";
    public static final String PRIMARY_DARK = "#004f57";
    public static final String ACCENT_CORAL = "#aa3524";

    // Typography Colors
    public static final String TEXT_PRIMARY = "#171d1e";
    public static final String TEXT_SECONDARY = "#4b585b";
    public static final String TEXT_MUTED = "#6e797b";

    // Email-Safe Font Stacks
    public static final String FONT_STACK =
            "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
    public static final String FONT_MONO =
            "'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";

    public enum Tone {
        BRAND("#e6f4f6", "#005a64", "#b8dfe4", "#00646f", "#f5fafb", "#00646f"),
        SUCCESS("#e6f4ef", "#0f6b4b", "#b6e2d0", "#0f6b4b", "#f4fbf8", "#00646f"),
        WARNING("#fef5e7", "#9a5804", "#f6d79c", "#b45309", "#fffaf0", "#00646f"),
        DANGER("#fdecec", "#b42318", "#f5c2c0", "#b42318", "#fef6f6", "#b42318");

        private final String pillBg;
        private final String pillText;
        private final String pillBorder;
        private final String calloutBorder;
        private final String calloutBg;
        private final String ctaBg;

        Tone(String pillBg, String pillText, String pillBorder,
             String calloutBorder, String calloutBg, String ctaBg) {
            this.pillBg = pillBg;
            this.pillText = pillText;
            this.pillBorder = pillBorder;
            this.calloutBorder = calloutBorder;
            this.calloutBg = calloutBg;
            this.ctaBg = ctaBg;
        }

        public String pillBg() {
            return pillBg;
        }

        public String pillText() {
            return pillText;
        }

        public String pillBorder() {
            return pillBorder;
        }

        public String calloutBorder() {
            return calloutBorder;
        }

        public String calloutBg() {
            return calloutBg;
        }

        public String ctaBg() {
            return ctaBg;
        }
    }

    private EmailDesignTokens() {
    }

    /**
     * Formats currency consistently using "VND" across both Vietnamese and English emails.
     */
    public static String formatVnd(BigDecimal amount, SupportedLanguage lang) {
        if (amount == null) {
            return "0 VND";
        }
        Locale locale = lang == SupportedLanguage.EN ? Locale.US : Locale.forLanguageTag("vi-VN");
        NumberFormat nf = NumberFormat.getNumberInstance(locale);
        nf.setMaximumFractionDigits(0);
        return nf.format(amount) + " VND";
    }

    public static String formatVnd(Object amountObj, SupportedLanguage lang) {
        if (amountObj == null) {
            return "0 VND";
        }
        try {
            if (amountObj instanceof BigDecimal bd) {
                return formatVnd(bd, lang);
            }
            if (amountObj instanceof Number num) {
                return formatVnd(BigDecimal.valueOf(num.doubleValue()), lang);
            }
            return formatVnd(new BigDecimal(amountObj.toString().trim()), lang);
        } catch (Exception e) {
            return amountObj.toString() + " VND";
        }
    }

    public static String buildGoogleMapsUrl(Double lat, Double lng, String addressOrLocation) {
        if (lat != null && lng != null && (Math.abs(lat) > 0.0001 || Math.abs(lng) > 0.0001)) {
            return String.format(Locale.ROOT, "https://www.google.com/maps/search/?api=1&query=%.6f,%.6f", lat, lng);
        }
        if (addressOrLocation != null && !addressOrLocation.isBlank()) {
            return "https://www.google.com/maps/search/?api=1&query="
                    + URLEncoder.encode(addressOrLocation.trim(), StandardCharsets.UTF_8);
        }
        return null;
    }

    public static String escapeHtml(String input) {
        if (input == null) {
            return "";
        }
        return input
                .replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&#39;");
    }
}
