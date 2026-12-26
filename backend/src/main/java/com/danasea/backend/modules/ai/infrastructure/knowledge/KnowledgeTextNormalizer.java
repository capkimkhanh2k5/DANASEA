package com.danasea.backend.modules.ai.infrastructure.knowledge;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Deterministic text normalizer with Vietnamese diacritic folding, adjacent concept bigrams,
 * and bidirectional VI/EN domain synonyms shared by PostgreSQL indexing and retrieval.
 */
public final class KnowledgeTextNormalizer {

    private static final Pattern COMBINING_MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern NON_ALNUM = Pattern.compile("[^a-z0-9]+");
    private static final Pattern ACCENTED_TEMPLATE_THAT = Pattern.compile(
            "(?i)(?<![\\p{L}])mẫu\\s+(?:đó|này|kia)(?![\\p{L}])");
    private static final Pattern ACCENTED_LATE = Pattern.compile(
            "(?i)(?<![\\p{L}])trễ(?![\\p{L}])");

    private static final Set<String> STOP_WORDS = Set.of(
            "la", "gi", "the", "nao", "cho", "cua", "voi", "khi", "neu", "nhieu",
            "duoc", "khong", "hay", "hoac", "ve", "tai", "va", "bi", "co", "trong", "ngoai",
            "nhu", "de", "tu", "den", "sau", "truoc", "nhung", "cac", "mot", "moi", "ai",
            "xem", "lam", "sao", "thi", "ma", "da", "se", "dang", "con", "toi", "ban",
            "minh", "nha", "ca", "nay", "hom", "qua", "ngay", "luc", "phai", "chua",
            "chi", "cai", "nhe", "cung", "deu", "nhat", "hon", "giong", "nhau", "khac",
            "dung", "sai", "tin", "theo", "danasea", "app", "ung", "vua", "roi", "dat",
            "is", "are", "was", "were", "what", "when", "where", "who", "how", "why",
            "can", "could", "should", "would", "do", "does", "did", "a", "an",
            "in", "on", "at", "for", "of", "to", "by", "from", "with", "or", "and",
            "my", "your", "our", "it", "this", "that", "about", "any", "if", "still",
            "says", "said", "shows", "nothing", "here", "just", "there", "please", "use",
            "you", "we", "they", "them", "their", "its", "have", "has", "had",
            "not", "but", "be", "been", "will", "as",
            "recommend", "recommends", "recommended", "recommendation", "recommendations", "viec");

    /**
     * Corpus-frequent or ungrounded entity filler tokens that must not trigger a standalone hit.
     */
    private static final Set<String> LOW_SIGNAL_TOKENS = Set.of(
            "du", "lieu", "thong", "tai", "khoan", "hieu", "truong", "hop", "trang", "thai",
            "dich", "vu", "don", "hang", "khach", "nguoi", "chuyen", "diem", "muc", "so",
            "bao", "hiem", "dong", "dpo", "hotline", "1900", "8468", "bv", "2026", "356",
            "nghi", "dinh", "lien", "he", "ho", "tro",
            "huong", "dan", "request", "requests",
            "email", "address", "sources", "option", "options", "rule", "rules", "chac", "chieu", "bay",
            "platform", "trip", "trips", "marine", "activities", "activity", "booked", "people",
            "hours", "hour", "time", "day", "today", "tomorrow", "check", "data", "using",
            "approved", "section", "sections", "available", "english", "vietnamese", "explain",
            "version", "only", "exists", "mau", "gui", "lai", "cu", "bang",
            "policy", "sop", "document", "template", "wording",
            "xu", "ly", "cau", "ket", "bo", "thay", "nhan", "tinh", "tren", "ko", "dc");

    private static final Map<String, List<String>> DOMAIN_SYNONYMS = Map.ofEntries(
            Map.entry("checkin", List.of("check_in", "qr", "arrival", "ghep_doan", "den_muon")),
            Map.entry("check_in", List.of("checkin", "qr", "arrival", "ghep_doan", "den_muon")),
            Map.entry("qr", List.of("checkin", "check_in", "ma_qr")),
            Map.entry("hold", List.of("giu_cho", "expires", "expiresat")),
            Map.entry("giu_cho", List.of("hold", "expires", "expiresat")),
            Map.entry("waiver", List.of("cam_ket", "safety", "agreement")),
            Map.entry("cam_ket", List.of("waiver", "safety")),
            Map.entry("mien_tru", List.of("liability", "waiver", "disclaimer", "trach_nhiem")),
            Map.entry("trach_nhiem", List.of("liability", "mien_tru", "waiver")),
            Map.entry("liability", List.of("mien_tru", "trach_nhiem", "waiver", "disclaimer")),
            Map.entry("disclaimer", List.of("mien_tru", "liability", "waiver")),
            Map.entry("refund", List.of("hoan_tien", "cancellation", "huy_don")),
            Map.entry("hoan_tien", List.of("refund", "cancellation")),
            Map.entry("duoc_hoan", List.of("hoan_tien", "refund", "cancellation")),
            Map.entry("bank", List.of("refund_requested", "credited", "hoan_tien", "dispute_and_refund_status")),
            Map.entry("money", List.of("refund_requested", "credited", "hoan_tien", "dispute_and_refund_status")),
            Map.entry("cancel", List.of("huy_don", "refund", "cancellation")),
            Map.entry("reschedule", List.of("doi_ca", "doi_ngay", "change_slot", "different", "date", "time", "slot")),
            Map.entry("slot", List.of("reschedule", "different", "date", "time", "departure", "doi_ca")),
            Map.entry("afternoon", List.of("reschedule", "different", "time", "slot")),
            Map.entry("missed", List.of("late", "arrival", "checkin", "check_in", "no_show", "reschedule")),
            Map.entry("miss", List.of("late", "arrival", "checkin", "check_in", "no_show", "reschedule")),
            Map.entry("doi_ca", List.of("reschedule", "doi_ngay")),
            Map.entry("doi_ngay", List.of("reschedule", "doi_ca")),
            Map.entry("dispute", List.of("khieu_nai", "report_issue")),
            Map.entry("khieu_nai", List.of("dispute")),
            Map.entry("weather", List.of("thoi_tiet", "forecast")),
            Map.entry("thoi_tiet", List.of("weather", "forecast")),
            Map.entry("yellow", List.of("mau_vang", "caution", "recheck")),
            Map.entry("mau_vang", List.of("yellow", "caution", "recheck")),
            Map.entry("red", List.of("mau_do", "unsafe", "suspend")),
            Map.entry("mau_do", List.of("red", "unsafe", "suspend")),
            Map.entry("green", List.of("mau_xanh", "con_xanh", "safe")),
            Map.entry("mau_xanh", List.of("green", "safe")),
            Map.entry("con_xanh", List.of("green", "mau_xanh", "bulletins")),
            Map.entry("stale", List.of("du_bao_cu", "het_han", "outdated", "recheck")),
            Map.entry("het_han", List.of("stale", "outdated", "expires")),
            Map.entry("provisional", List.of("tam_tinh", "estimated", "fallback")),
            Map.entry("estimated", List.of("provisional", "tam_tinh", "forecast_confidence")),
            Map.entry("tam_tinh", List.of("provisional", "estimated")),
            Map.entry("ban_tin", List.of("bulletins", "official_bulletins", "ben")),
            Map.entry("dong_khu", List.of("bulletins", "official_bulletins")),
            Map.entry("coral", List.of("san_ho", "ran_san_ho", "bao_ton", "conservation")),
            Map.entry("reef", List.of("san_ho", "ran_san_ho", "coral")),
            Map.entry("san_ho", List.of("coral", "reef", "conservation", "bao_ton")),
            Map.entry("conservation", List.of("bao_ton", "san_ho", "coral", "moi_truong")),
            Map.entry("bao_ton", List.of("conservation", "coral", "san_ho")),
            Map.entry("snorkeling", List.of("san_ho", "coral", "bao_ton")),
            Map.entry("diving", List.of("san_ho", "coral", "bao_ton")),
            Map.entry("reviews", List.of("danh_gia")),
            Map.entry("danh_gia", List.of("reviews")),
            Map.entry("ghep_doan", List.of("shared", "shared_private", "den_muon")),
            Map.entry("shared", List.of("ghep_doan", "shared_private")),
            Map.entry("goi_rieng", List.of("thue_rieng", "private", "shared_private")),
            Map.entry("thue_rieng", List.of("private", "shared_private")),
            Map.entry("private", List.of("thue_rieng", "goi_rieng")),
            Map.entry("tuoi", List.of("do_tuoi", "dieu_kien_tham_gia", "tre_em")),
            Map.entry("be", List.of("tre_em", "do_tuoi", "dieu_kien_tham_gia")),
            Map.entry("biet_boi", List.of("khong_biet_boi", "boi", "dieu_kien_tham_gia")),
            Map.entry("khong_biet_boi", List.of("boi", "dieu_kien_tham_gia", "biet_boi")),
            Map.entry("song", List.of("wave", "marine_measurements", "nguong")),
            Map.entry("gio_giat", List.of("wind", "marine_measurements", "nguong")),
            Map.entry("nguong_an", List.of("marine_measurements", "danh_muc")),
            Map.entry("danh_muc", List.of("marine_measurements", "category")),
            Map.entry("sup", List.of("marine_measurements", "danh_muc")),
            Map.entry("kayak", List.of("weather", "assessment_colours", "forecast_confidence")),
            Map.entry("privacy", List.of("rieng_tu", "bao_mat", "personal_data", "data_requests", "support_danasea")),
            Map.entry("rieng_tu", List.of("privacy", "quyen_rieng", "du_lieu", "support_danasea")),
            Map.entry("xoa_du", List.of("deletion", "delete", "retention", "data_requests", "luu_tru")),
            Map.entry("luu_tru", List.of("retention", "1_nam", "data_categories", "xoa_du")),
            Map.entry("retention", List.of("luu_tru", "1_year", "data_categories", "deletion")),
            Map.entry("deletion", List.of("xoa_du", "delete", "data_requests", "support_danasea")),
            Map.entry("personal_data", List.of("privacy", "rieng_tu", "data_categories", "data_requests")),
            Map.entry("support_danasea", List.of("privacy", "rieng_tu", "data_requests")),
            Map.entry("danasea_vn", List.of("privacy", "rieng_tu", "data_requests")),
            Map.entry("tre_gio", List.of("den_muon", "shared_private", "goi_rieng", "thue_rieng")),
            Map.entry("den_muon", List.of("tre_gio", "shared_private", "ghep_doan", "thue_rieng")),
            Map.entry("den_tre", List.of("den_muon", "tre_gio", "shared_private")),
            Map.entry("toi_tre", List.of("den_muon", "tre_gio", "shared_private")),
            Map.entry("bi_tre", List.of("den_muon", "tre_gio", "shared_private")),
            Map.entry("khung_gio", List.of("shared_private", "thue_rieng", "ghep_doan", "den_muon")),
            Map.entry("dong_cua", List.of("bulletins", "official_bulletins", "dong_vung", "lenh_dung")),
            Map.entry("cua_ben", List.of("bulletins", "official_bulletins", "dong_vung", "lenh_dung")),
            Map.entry("dong_vung", List.of("bulletins", "official_bulletins", "dong_khu", "lenh_dung")),
            Map.entry("lenh_dung", List.of("bulletins", "official_bulletins", "dong_vung")),
            Map.entry("tai_ben", List.of("bulletins", "official_bulletins")),
            Map.entry("tre_em", List.of("do_tuoi", "dieu_kien_tham_gia", "nhom_tuoi")),
            Map.entry("nhom_tuoi", List.of("do_tuoi", "tre_em", "dieu_kien_tham_gia")),
            Map.entry("ky_nang_boi", List.of("khong_biet_boi", "dieu_kien_tham_gia")));

    private KnowledgeTextNormalizer() {
    }

    public static String normalize(String input) {
        if (input == null || input.isBlank()) {
            return "";
        }
        String decomposed = Normalizer.normalize(input, Normalizer.Form.NFD);
        String stripped = COMBINING_MARKS.matcher(decomposed).replaceAll("");
        String unaccented = stripped.replace('đ', 'd').replace('Đ', 'D')
                .toLowerCase(Locale.ROOT);
        return NON_ALNUM.matcher(unaccented).replaceAll(" ").trim();
    }

    public static List<String> buildBigrams(String normalized) {
        if (normalized == null || normalized.isBlank()) {
            return List.of();
        }
        String[] parts = normalized.split("\\s+");
        List<String> bigrams = new ArrayList<>();
        for (int i = 0; i + 1 < parts.length; i++) {
            String left = parts[i];
            String right = parts[i + 1];
            if (!left.isEmpty() && !right.isEmpty()) {
                bigrams.add(left + "_" + right);
            }
        }
        return bigrams;
    }

    public static String enrichForIndex(String input) {
        String normalized = normalize(input);
        if (normalized.isEmpty()) {
            return "";
        }
        Set<String> tokens = new LinkedHashSet<>();
        for (String tok : normalized.split("\\s+")) {
            if (!tok.isBlank()) {
                tokens.add(tok);
            }
        }
        tokens.addAll(buildBigrams(normalized));

        Set<String> extras = new LinkedHashSet<>();
        for (String item : tokens) {
            List<String> synonyms = DOMAIN_SYNONYMS.get(item);
            if (synonyms != null) {
                extras.addAll(synonyms);
            }
        }
        tokens.addAll(extras);
        return String.join(" ", tokens);
    }

    public static List<String> extractMeaningfulTokens(String query) {
        String normalized = normalize(query);
        if (normalized.isEmpty()) {
            return List.of();
        }
        boolean excludeMauDo = query != null && ACCENTED_TEMPLATE_THAT.matcher(query).find();
        Set<String> candidates = new LinkedHashSet<>();
        if (query != null && ACCENTED_LATE.matcher(query).find()) {
            candidates.add("den_muon");
        }
        for (String bg : buildBigrams(normalized)) {
            if (excludeMauDo && "mau_do".equals(bg)) {
                continue;
            }
            if (DOMAIN_SYNONYMS.containsKey(bg)) {
                candidates.add(bg);
            }
        }
        for (String token : normalized.split("\\s+")) {
            if (token.isBlank()) {
                continue;
            }
            boolean isNumeric = Character.isDigit(token.charAt(0));
            if ((token.length() < 2 && !isNumeric) || STOP_WORDS.contains(token)) {
                continue;
            }
            candidates.add(token);
        }
        return new ArrayList<>(candidates);
    }

    public static String buildPostgresTsQuery(String query) {
        List<String> concepts = extractMeaningfulTokens(query);
        if (concepts.isEmpty()) {
            return "";
        }
        Set<String> expanded = new LinkedHashSet<>();
        for (String concept : concepts) {
            if (!LOW_SIGNAL_TOKENS.contains(concept)) {
                addTsQueryTerm(expanded, concept);
            }
            List<String> synonyms = DOMAIN_SYNONYMS.get(concept);
            if (synonyms != null) {
                for (String syn : synonyms) {
                    addTsQueryTerm(expanded, syn);
                }
            }
        }
        if (expanded.isEmpty()) {
            return "";
        }
        return String.join(" | ", expanded);
    }

    private static void addTsQueryTerm(Set<String> expanded, String term) {
        if (term == null || term.isBlank()) {
            return;
        }
        if (term.indexOf('_') < 0) {
            if (term.matches("^[a-z0-9]+$")) {
                expanded.add(term);
            }
            return;
        }
        List<String> parts = new ArrayList<>();
        for (String part : term.split("_")) {
            if (!part.isBlank() && part.matches("^[a-z0-9]+$")) {
                parts.add(part);
            }
        }
        if (parts.size() == 1) {
            expanded.add(parts.getFirst());
        } else if (parts.size() > 1) {
            expanded.add("(" + String.join(" <-> ", parts) + ")");
        }
    }

    public static boolean meetsRelevanceThreshold(String query, String rawTitle, String rawContent) {
        return meetsRelevanceThresholdFromEnriched(
                query,
                enrichForIndex(rawTitle),
                enrichForIndex(rawContent));
    }

    public static boolean meetsRelevanceThresholdFromEnriched(
            String query,
            String enrichedTitle,
            String enrichedContent) {
        return relevanceScoreFromEnriched(query, enrichedTitle, enrichedContent) > 0.0;
    }

    /**
     * Compute section relevance against enriched title and body tokens, returning {@code 0.0}
     * when the minimum signal threshold is not satisfied.
     */
    public static double relevanceScoreFromEnriched(
            String query,
            String enrichedTitle,
            String enrichedContent) {
        List<String> concepts = extractMeaningfulTokens(query);
        if (concepts.isEmpty()) {
            return 0.0;
        }
        Set<String> titleSet = toTokenSet(enrichedTitle);
        Set<String> bodySet = toTokenSet(enrichedContent);

        int highSignalHits = 0;
        boolean hasKnownSynonymHit = false;
        double totalWeight = 0.0;
        boolean suppressDanhGiaReviewSynonym = hasNonReviewEvaluationContext(concepts);
        Set<String> consumedBigramParts = new LinkedHashSet<>();
        Set<String> scoredBodyConcepts = new LinkedHashSet<>();
        Set<String> bodySynonymAliases = new LinkedHashSet<>();

        for (String concept : concepts) {
            if (!concept.contains("_") && consumedBigramParts.contains(concept)) {
                continue;
            }
            boolean suppressSynonymForConcept = suppressDanhGiaReviewSynonym && "danh_gia".equals(concept);
            boolean isKnownDomainConcept = !suppressSynonymForConcept && DOMAIN_SYNONYMS.containsKey(concept);
            boolean isLowSignal = !isKnownDomainConcept && LOW_SIGNAL_TOKENS.contains(concept);
            if (isLowSignal) {
                continue;
            }

            List<String> group = new ArrayList<>();
            group.add(concept);
            List<String> syns = suppressSynonymForConcept ? null : DOMAIN_SYNONYMS.get(concept);
            if (syns != null) {
                group.addAll(syns);
            }

            boolean inTitle = group.stream().anyMatch(titleSet::contains);
            boolean inBody = !inTitle && group.stream().anyMatch(bodySet::contains);
            if (!inTitle && !inBody) {
                continue;
            }

            if (concept.contains("_")) {
                for (String part : concept.split("_")) {
                    if (!part.isBlank()) {
                        consumedBigramParts.add(part);
                    }
                }
            }
            boolean overlappingBodySyn = inBody && isKnownDomainConcept
                    && (bodySynonymAliases.contains(concept)
                            || (syns != null && syns.stream().anyMatch(scoredBodyConcepts::contains)));
            if (inBody && isKnownDomainConcept) {
                scoredBodyConcepts.add(concept);
                if (syns != null) {
                    bodySynonymAliases.addAll(syns);
                }
            }
            highSignalHits++;
            if (isKnownDomainConcept) {
                hasKnownSynonymHit = true;
            }
            if (inTitle) {
                totalWeight += isKnownDomainConcept ? 4.0 : 2.5;
            } else if (overlappingBodySyn) {
                totalWeight += 1.0;
            } else {
                totalWeight += isKnownDomainConcept ? 2.5 : 1.0;
            }
        }

        boolean meets = (highSignalHits >= 2 && totalWeight >= 3.5)
                || (hasKnownSynonymHit && totalWeight >= 4.0);
        return meets ? totalWeight : 0.0;
    }

    private static boolean hasNonReviewEvaluationContext(List<String> concepts) {
        Set<String> contextTokens = Set.of(
                "rui", "ro", "kiem", "duyet", "risk", "moderate", "content",
                "canh", "bao", "thoi", "tiet", "weather", "alert",
                "quyet", "toan", "settlement", "settlements");
        for (String token : concepts) {
            if (contextTokens.contains(token)) {
                return true;
            }
        }
        return false;
    }

    private static Set<String> toTokenSet(String enriched) {
        Set<String> set = new LinkedHashSet<>();
        if (enriched == null || enriched.isBlank()) {
            return set;
        }
        for (String tok : enriched.split("\\s+")) {
            if (!tok.isBlank()) {
                set.add(tok);
            }
        }
        return set;
    }
}
