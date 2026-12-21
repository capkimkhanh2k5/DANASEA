package com.danasea.backend.modules.ai.domain.services;

import java.text.Normalizer;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

import com.danasea.backend.shared.i18n.SupportedLanguage;

/**
 * Resolves the effective turn language (strictly {@link SupportedLanguage#VI} or
 * {@link SupportedLanguage#EN}) from the user message while falling back to the
 * client UI language for short/ambiguous inputs or unsupported third languages.
 */
public final class MessageLanguageResolver {

    private static final Pattern VIETNAMESE_DIACRITIC = Pattern.compile(
            "[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ"
                    + "ÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ]");

    private static final Pattern NON_LATIN_SCRIPT = Pattern.compile(
            "[\\p{IsHan}\\p{IsHiragana}\\p{IsKatakana}\\p{IsHangul}\\p{IsCyrillic}"
                    + "\\p{IsArabic}\\p{IsThai}\\p{IsDevanagari}\\p{IsGreek}]");

    private static final Pattern THIRD_LANGUAGE_MARKERS = Pattern.compile(
            "\\b(?:bonjour|salut|merci|pouvez|comment|pourquoi|annulation|remboursement|francais|"
                    + "hola|gracias|buenos|dias|donde|cuando|cuanto|cual|reembolso|cancelacion|politica|espanol|"
                    + "hallo|danke|bitte|warum|stornierung|deutsch|"
                    + "ciao|grazie|perche|obrigado|obrigada|terima|kasih|bagaimana|berapa)\\b|[ñ¿¡ßäöüç]");

    private static final Pattern UNACCENTED_VI_PHRASES = Pattern.compile(
            "\\b(?:chinh sach|hoan tien|bao nhieu|huong dan|quy trinh|huy don|doi lich|doi ca|"
                    + "khieu nai|tranh chap|thoi tiet|danh gia|rui ro|kiem duyet|don hang|gian hang|"
                    + "doanh thu|quyet toan|chi tra|nhu the nao|the nao|ngay mai|hom nay|ghep doan|"
                    + "biet boi|tre em|cam ket|giu cho|thanh toan|cho toi|cho minh|giup toi|giup minh|"
                    + "tai sao|o dau|khi nao|bao gio|co duoc|khong duoc|co the|ve viec|khuyen nghi|"
                    + "du bao|an toan|bao cao|thong ke|xem truoc|kiem tra|dat tour|dat cho|lich trinh|"
                    + "xin chao|cam on|vui long|vi sao|la gi)\\b");

    private static final Set<String> UNACCENTED_VI_WORDS = Set.of(
            "khong", "duoc", "toi", "minh", "giup", "nhe", "nhieu", "nhung", "cac",
            "nhu", "vay", "chao", "hoan", "huy", "kiem", "duyet", "khieu", "tranh", "chap",
            "nguoi", "khach", "chuyen", "thuyen", "phao", "ngay", "thang", "tuan", "truoc",
            "sau", "dang", "nhap", "xuat", "ben", "song", "gio", "mua", "bao", "cao",
            "chinh", "sach", "tien", "don", "gia", "rui", "ro", "huong", "dan");

    private static final Set<String> ENGLISH_MARKERS = Set.of(
            "what", "how", "when", "where", "why", "which", "who", "whom", "whose",
            "can", "could", "should", "would", "will", "do", "does", "did",
            "is", "are", "was", "were", "have", "has", "had",
            "please", "recommend", "recommends", "recommended", "recommendation",
            "policy", "policies", "refund", "refunds", "cancel", "cancelled", "cancellation",
            "reschedule", "weather", "forecast", "booking", "bookings", "book",
            "dispute", "disputes", "payout", "payouts", "settlement", "settlements",
            "review", "reviews", "itinerary", "itineraries", "compare", "find", "search",
            "help", "hello", "hi", "hey", "explain", "check", "show", "tell",
            "the", "for", "about", "with", "this", "that", "these", "those",
            "my", "our", "your", "their", "from", "price", "cost", "ticket", "tickets",
            "order", "orders", "service", "services", "departure", "departures",
            "safety", "waiver", "checkin", "support", "privacy", "data",
            "moderate", "assess", "risk", "content", "respond", "request",
            "under", "before", "after", "today", "tomorrow", "family", "kids", "swim");

    private static final Pattern TOKEN_SPLITTER = Pattern.compile("[^a-z0-9]+");
    private static final Pattern COMBINING_MARKS = Pattern.compile("\\p{M}+");

    private MessageLanguageResolver() {
    }

    public static SupportedLanguage resolve(String message, SupportedLanguage fallbackUiLanguage) {
        SupportedLanguage fallback = fallbackUiLanguage != null ? fallbackUiLanguage : SupportedLanguage.VI;
        if (message == null || message.isBlank()) {
            return fallback;
        }
        String trimmed = message.trim();

        // Branch 4a: non-Latin scripts (Korean, Japanese, Chinese, Thai, Cyrillic, Arabic, etc.)
        if (NON_LATIN_SCRIPT.matcher(trimmed).find()) {
            return fallback;
        }

        String normalized = normalize(trimmed);
        if (normalized.isBlank()) {
            return fallback;
        }

        // Branch 4b: common Latin third-language markers MUST run before accented-VI check
        // because Spanish/French share acute/grave/circumflex accents (e.g. á, í, é, è, ê).
        String lower = trimmed.toLowerCase(Locale.ROOT);
        if (THIRD_LANGUAGE_MARKERS.matcher(lower).find()
                || THIRD_LANGUAGE_MARKERS.matcher(normalized).find()) {
            return fallback;
        }

        // Branch 1a: accented Vietnamese characters
        if (VIETNAMESE_DIACRITIC.matcher(trimmed).find()) {
            return SupportedLanguage.VI;
        }

        // Branch 1b: unaccented Vietnamese multi-word phrases and unambiguous single words
        if (UNACCENTED_VI_PHRASES.matcher(normalized).find()) {
            return SupportedLanguage.VI;
        }
        String[] tokens = TOKEN_SPLITTER.split(normalized);
        int viHits = 0;
        int enHits = 0;
        for (String token : tokens) {
            if (token.isBlank()) {
                continue;
            }
            if (UNACCENTED_VI_WORDS.contains(token)) {
                viHits++;
            }
            if (ENGLISH_MARKERS.contains(token)) {
                enHits++;
            }
        }
        if (viHits > 0 && viHits >= enHits) {
            return SupportedLanguage.VI;
        }

        // Branch 2: clear English words/structure
        if (enHits > 0) {
            return SupportedLanguage.EN;
        }

        // Branch 3: short/ambiguous inputs ("OK", "#ORD-12345678", "?")
        return fallback;
    }

    private static String normalize(String input) {
        String replaced = input.replace('\u0111', 'd').replace('\u0110', 'D');
        String decomposed = Normalizer.normalize(replaced, Normalizer.Form.NFD);
        return COMBINING_MARKS.matcher(decomposed)
                .replaceAll("")
                .toLowerCase(Locale.ROOT)
                .trim();
    }
}
