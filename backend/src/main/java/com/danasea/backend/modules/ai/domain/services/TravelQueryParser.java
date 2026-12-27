package com.danasea.backend.modules.ai.domain.services;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.Normalizer;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Collection;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.danasea.backend.modules.ai.domain.models.TravelContext;

public final class TravelQueryParser {
    public enum DayPart {
        MORNING, AFTERNOON, EVENING;

        public static DayPart of(LocalTime start) {
            if (start == null) return null;
            if (start.isBefore(LocalTime.NOON)) return MORNING;
            if (start.isBefore(EVENING_START)) return AFTERNOON;
            return EVENING;
        }
    }

    private record ActivityEntry(String normalizedValue, Pattern pattern) {}

    private record BudgetMatch(int end, int priority, BigDecimal amount) {}

    private static final LocalTime MORNING_START = LocalTime.of(5, 0);
    private static final LocalTime AFTERNOON_END = LocalTime.of(18, 30);
    private static final LocalTime EVENING_START = LocalTime.of(18, 0);
    private static final LocalTime EVENING_END = LocalTime.of(22, 0);

    private static final BigDecimal ONE_MILLION = new BigDecimal("1000000");
    private static final BigDecimal HALF_MILLION = new BigDecimal("500000");
    private static final BigDecimal ONE_HUNDRED_THOUSAND = new BigDecimal("100000");
    private static final BigDecimal FIFTY_THOUSAND = new BigDecimal("50000");
    private static final BigDecimal ONE_THOUSAND = new BigDecimal("1000");
    private static final int MAX_RECOMMENDED_ACTIVITIES = 5;

    private static final Set<String> MILLION_UNITS = Set.of("trieu", "tr", "cu", "million");
    private static final Set<String> HUNDRED_THOUSAND_UNITS = Set.of("xi", "lit");
    private static final Set<String> THOUSAND_UNITS = Set.of("nghin", "ngan", "k");
    private static final Set<String> CURRENCY_UNITS = Set.of("vnd", "dong", "d", "₫", "viet nam dong");

    private static final String BUDGET_UNITS = "trieu|tr|cu|million|xi|lit|nghin|ngan|k|viet\\s+nam\\s+dong|vnd|dong|d|₫";
    private static final String BUDGET_UNITS_WITH_M = BUDGET_UNITS + "|m";
    private static final String BUDGET_NUMBER = "(?<![\\d.,])(\\d{1,3}(?:[.,]\\d{3})+|\\d+(?:[.,]\\d+)?)(?![.,]\\d)";
    private static final String MILLION_SUFFIX = "(?:\\s+(ruoi)(?![\\p{L}\\d])"
            + "|\\s+(\\d{1,3})\\s*(?:nghin|ngan|k)(?![\\p{L}\\d])"
            + "|\\s+(\\d{1,3})(?![\\p{L}\\d])(?!\\s*(?:nguoi|khach|vo chong|ngay|dem|gio|h\\b|phut|hoat dong|trai nghiem|tour|dich vu|ca|slot|cho|ve|people|pax|guests?|days?|hours?|activities?)))?";
    private static final String BUDGET_PREFIX = "(?:(?:duoi|toi da|under|below|max|up to|around|about|khoang|tam|tu|from|tong(?:\\s+la)?|total(?:\\s+of)?|nang len|doi thanh|sua thanh|gia(?:\\s+duoi)?)\\s+"
            + "|(?:ngan sach|budget|chi phi|kinh phi)(?:\\s*[:\\-]\\s*|\\s+(?:[^.,;?!\\n]{0,45}?\\s+)??)"
            + "|cho\\s+\\d{1,2}\\s*(?:nguoi|ng|khach|ban|dua|pax|people|guests?)\\s+)";
    private static final String RANGE_SEP = "(?:\\s*[-–~]\\s*|\\s+(?:den|toi|to)\\s+)";
    private static final String LOWER_AMOUNT = "(?<![\\d.,])(?:\\d+(?:tr|cu|m)\\d{1,3}|(?:\\d{1,3}(?:[.,]\\d{3})+|\\d+(?:[.,]\\d+)?)(?:\\s*(?:" + BUDGET_UNITS_WITH_M + "))?)(?![\\p{L}\\d])";

    private static final Pattern BUDGET_RANGE_SHORTHAND_TR = Pattern.compile(
            "(?:" + BUDGET_PREFIX + ")?" + LOWER_AMOUNT + RANGE_SEP + "(?<![\\d.,])(\\d+)(tr|cu|m)(\\d{1,3})(?![\\p{L}\\d])");
    private static final Pattern BUDGET_RANGE = Pattern.compile(
            "(?:" + BUDGET_PREFIX + ")?" + LOWER_AMOUNT + RANGE_SEP + BUDGET_NUMBER + "\\s*(" + BUDGET_UNITS + ")(?![\\p{L}\\d])" + MILLION_SUFFIX);
    private static final Pattern BUDGET_RANGE_M = Pattern.compile(
            BUDGET_PREFIX + LOWER_AMOUNT + RANGE_SEP + BUDGET_NUMBER + "\\s*(m)(?![\\p{L}\\d])");
    private static final Pattern BUDGET = Pattern.compile(
            BUDGET_PREFIX + BUDGET_NUMBER + "\\s*(" + BUDGET_UNITS + ")(?![\\p{L}\\d])" + MILLION_SUFFIX);
    private static final Pattern BUDGET_M = Pattern.compile(
            BUDGET_PREFIX + BUDGET_NUMBER + "\\s*(m)(?![\\p{L}\\d])");
    private static final Pattern BUDGET_SHORTHAND_TR = Pattern.compile(
            BUDGET_PREFIX + "(?<![\\d.,])(\\d+)(tr|cu|m)(\\d{1,3})(?![\\p{L}\\d])");
    private static final Pattern BUDGET_WORD_AMOUNT = Pattern.compile(
            BUDGET_PREFIX + "\\b(mot|hai|ba|bon|tu|nam|sau|bay|tam|chin|muoi)\\s+(trieu|cu|xi|lit|tram\\s+(?:nghin|ngan))(?:\\s+(ruoi))?(?![\\p{L}\\d])");
    private static final Pattern STANDALONE_BUDGET = Pattern.compile(
            BUDGET_NUMBER + "\\s*(" + BUDGET_UNITS + ")(?![\\p{L}\\d])" + MILLION_SUFFIX);
    private static final Pattern PER_PERSON_STANDALONE_BUDGET = Pattern.compile(
            BUDGET_NUMBER + "\\s*(" + BUDGET_UNITS + ")\\s*(?:/|\\s+(?:moi|per|each|1|mot)?\\s*)(?:nguoi|ng|khach|dau nguoi|person|pax|guest)s?(?![\\p{L}\\d])");
    private static final Pattern OPTION_PRIVATE_CUE = Pattern.compile(
            "\\b(?:private|goi rieng|thue rieng|rieng tu|bao tron|charter)\\b");
    private static final Pattern OPTION_SHARED_CUE = Pattern.compile(
            "\\b(?:shared|ghep doan|ghep khach)\\b");
    private static final Pattern PROMO_QUESTION_CUE = Pattern.compile(
            "\\b(?:promo|promotion|khuyen mai|uu dai|flash sale|giam gia|cheaper)\\b");
    private static final Pattern STANDALONE_SHORTHAND_TR = Pattern.compile(
            "(?<![\\d.,])(\\d+)(tr|cu)(\\d{1,3})(?![\\p{L}\\d])");
    private static final Pattern STANDALONE_WORD_AMOUNT = Pattern.compile(
            "\\b(mot|hai|ba|bon|tu|nam|sau|bay|tam|chin|muoi)\\s+(trieu|cu|xi|lit|tram\\s+(?:nghin|ngan))(?:\\s+(ruoi))?(?![\\p{L}\\d])");
    private static final Pattern MALFORMED_VND_BUDGET = Pattern.compile(
            "(?<![\\d.,])\\d+(?:[.,]\\d+){2,}\\s*(?:" + BUDGET_UNITS + ")(?![\\p{L}\\d])");
    private static final Pattern USD_BUDGET_RANGE = Pattern.compile(
            "(?:\\$|\\busd\\s*)?\\d+(?:[.,]\\d+)*(?:\\s*(?:\\$|usd|dollars?|bucks?))?" + RANGE_SEP
                    + "(?:(?:\\$|\\busd)\\s*(\\d+(?:[.,]\\d+)*)(?!\\d)|(\\d+(?:[.,]\\d+)*)\\s*(?:\\$|usd|dollars?|bucks?)(?![\\p{L}\\d]))");
    private static final Pattern USD_BUDGET_PREFIX = Pattern.compile(
            "(?:duoi|toi da|ngan sach(?:\\s+la)?|under|below|max|up to|budget(?:\\s+of)?|for|around|about|khoang|tam|gia(?:\\s+duoi)?)?\\s*(?:\\$|\\busd)\\s*(\\d+(?:[.,]\\d+)*)(?!\\d)");
    private static final Pattern USD_BUDGET_SUFFIX = Pattern.compile(
            "(?:duoi|toi da|ngan sach(?:\\s+la)?|under|below|max|up to|budget(?:\\s+of)?|for|around|about|khoang|tam|gia(?:\\s+duoi)?)?\\s*(\\d+(?:[.,]\\d+)*)\\s*(?:\\$|usd|dollars?|bucks?)(?![\\p{L}\\d])");
    private static final Pattern BUDGET_REQUEST = Pattern.compile("\\b(?:ngan sach|budget)\\b|"
            + "\\b(?:duoi|toi da|under|below|max|up to)\\s+\\$\\s*\\d[\\d.,]*|"
            + "\\b(?:duoi|toi da|under|below|max|up to)\\s+\\d[\\d.,]*\\s*(?:tr\\d{1,3}|" + BUDGET_UNITS + "|\\$|usd|dollars?|bucks?|eur)(?![\\p{L}\\d])");
    private static final Pattern NO_BUDGET_LIMIT = Pattern.compile(
            "\\b(?:khong gioi han ngan sach|khong gioi han ve ngan sach|no budget limit|unlimited budget)\\b");
    private static final Pattern THOUSANDS_GROUPED_NUMBER = Pattern.compile("\\d{1,3}(?:[.,]\\d{3})+");
    private static final Pattern TRAILING_BUDGET_UNITS = Pattern.compile("\\s*(?:" + BUDGET_UNITS + ")$");
    private static final Pattern USD_COMMA_GROUPED = Pattern.compile("\\d{1,3}(?:,\\d{3})+(\\.\\d{1,2})?");
    private static final Pattern USD_DOT_DECIMAL = Pattern.compile("\\d+(?:\\.\\d{1,2})?");
    private static final Pattern USD_COMMA_DECIMAL = Pattern.compile("\\d+,\\d{1,2}");
    private static final Pattern WHITESPACE_RUN = Pattern.compile("\\s+");
    private static final Pattern COMBINING_MARKS = Pattern.compile("\\p{M}");

    private static final Pattern MAX_ACTIVITIES = Pattern.compile(
            "(?:\\b(?:toi da|max|maximum|up to)\\s+)?(?<!\\d)(\\d{1,3})\\s*(?:hoat dong|trai nghiem|activities|activity)\\b");
    private static final Pattern ACCENTED_DIVING = Pattern.compile("(?<![\\p{L}])lặn(?![\\p{L}])");
    private static final Pattern ACCENTED_MORNING = Pattern.compile("(?<![\\p{L}])sáng(?![\\p{L}])");
    private static final Pattern ACCENTED_EVENING = Pattern.compile("(?<![\\p{L}])tối(?![\\p{L}])(?!\\s+(?:đa|thiểu)(?![\\p{L}]))");
    private static final Pattern ACTIVITY_CLAUSE_BOUNDARY = Pattern.compile("\\b(nhung|but|ma|instead|chon|tim|choose|find|thi|chi|only)\\b");
    private static final Pattern TIME_EXPRESSION = Pattern.compile(
            "(?<!\\d)(\\d{1,2})(?:h|gio|:)(\\d{2})?(?!\\d)(?:\\s*(morning_sang|sang|trua|chieu|buoi toi|evening_toi|dem|am|pm)(?![a-z_]))?");
    private static final Pattern TIME_RANGE_CUE = Pattern.compile(
            TIME_EXPRESSION.pattern()
                    + "\\s*(?:-|–|—|~|\\b(?:den|toi|to|until|till)\\b)\\s*"
                    + TIME_EXPRESSION.pattern());
    private static final Pattern BETWEEN_TIME_CUE = Pattern.compile("\\b(?:giua|between)\\b");
    private static final Pattern MORNING_CUE = Pattern.compile(
            "\\b(?:buoi sang|sang som|sang nay|sang mai|binh minh|morning_sang|morning|sunrise)\\b");
    private static final Pattern AFTERNOON_CUE = Pattern.compile(
            "\\b(?:buoi chieu|chieu nay|chieu mai|hoang hon|afternoon|sunset)\\b|(?<!\\b(?:mot|1|hai|2)\\s)\\bchieu\\b(?!\\s+(?:cao|dai|rong|sau|ngang)\\b)");
    private static final Pattern EVENING_CUE = Pattern.compile(
            "\\b(?:buoi toi|ban dem|toi nay|cau muc dem|evening_toi|evening|night|tonight)\\b");
    private static final Pattern BEFORE_TIME_CUE = Pattern.compile("\\b(?:truoc|before)\\b");
    private static final Pattern NEGATION_CUE = Pattern.compile(
            "\\b(?:khong|tranh|tru|ngoai tru|dung|bo qua|thay vi|not|except|no|without|dont|don't|avoid|dislike|never|instead of)\\b");
    private static final Pattern LOGISTICS_TIME_CLAUSE = Pattern.compile(
            "(?<!du\\s)\\bbay\\b|\\b(?:chuyen bay|may bay|san bay|flight|airport|check[- ]?in\\s+(?:khach san|hotel|resort|homestay|phong|san bay|airport|chuyen bay|flight)|check[- ]?out|tra phong|nhan phong)\\b");
    private static final Pattern CLAUSE_SPLIT = Pattern.compile(
            "[,.;?!\\n]+|(?i)(?<=\\s)(?:và|va|rồi|roi|sau đó|sau do|nhưng|nhung|mà|ma|chỉ|chi|thì|thi|vì|vi|and|then|plus|but|only|because)(?=\\s|$)");

    private static final Pattern MULTI_ACTIVITY_BOTH_CUE = Pattern.compile("\\bvua\\b.*\\bvua\\b");
    private static final Pattern MULTI_ACTIVITY_ADDITIONAL_CUE = Pattern.compile(
            "\\b(va|cung|ket hop|roi|and|with|then)\\b.*\\b("
                    + "trai nghiem bien|hoat dong bien|tour bien|du lich bien|kham pha bien|"
                    + "marine experience|sea experience|"
                    + "them\\s+(?:(?:mot|1|cac|nhieu)\\s+)?(?:hoat dong|trai nghiem)|"
                    + "(?:mot|1|cac|nhieu)\\s+(?:hoat dong|trai nghiem)\\s+(?:khac|buoi sang|buoi chieu|buoi toi)|"
                    + "(?:hoat dong|trai nghiem)\\s+khac|"
                    + "(?:another|other|additional|extra|more)\\s+(?:activity|activities|experience|experiences)"
                    + ")\\b");

    private static final Pattern COMPOUND_PARTY_SIZE = Pattern.compile(
            "(?:(?<!\\d)(\\d{1,2})\\s*(?:nguoi lon|lon|vo chong|adults?)|\\b(vo chong)(?:\\s+(?:minh|toi|em))?)\\s*(?:,|\\+|\\b(?:va|cung|kem|voi|and|with)\\b)?\\s*(\\d{1,2})\\s*(?:tre em|tre nho|em be|con nho|nho|be|children|child|kids?)\\b"
                    + "(?:\\s*(?:,|\\+|\\b(?:va|and)\\b)\\s*(\\d{1,2})\\s*(?:nguoi lon tuoi|nguoi gia|seniors?|elders?)\\b)?");
    private static final Pattern NUMERIC_PARTY_SIZE = Pattern.compile(
            "(?<!\\d)(\\d{1,2})\\s*(?:nguoi|ng|khach|vo chong|dua|ban|anh em|chi em|people|pax|guests?|travelers?|persons?)\\b");
    private static final Pattern WORD_PARTY_SIZE = Pattern.compile(
            "\\b(hai|ba|bon|nam|sau|bay|tam|chin|muoi|two|three|four|five|six|seven|eight|nine|ten)\\s+(?:nguoi|khach|vo chong|dua|ban|people|pax|guests?|travelers?|persons?)\\b");
    private static final Pattern SOLO_PARTY_SIZE = Pattern.compile(
            "\\b(?:mot minh|1 minh|di minh|di mot minh|solo|alone|just me|only me)\\b");
    private static final Pattern COUPLE_PARTY_SIZE = Pattern.compile("\\b(?:cap doi|couple|for us both|us both|both of us)\\b");
    private static final Pattern COLLECTIVE_GROUP = Pattern.compile(
            ".*\\b(gia dinh|nhom|hoi ban|ban be|doan|cong ty|team|family|group|friends)\\b.*");
    private static final Pattern SELF_CORRECTION_CUE = Pattern.compile(
            "\\b(?:a khong|nham|sua thanh|doi thanh|actually|make it)\\b");
    private static final Pattern PER_PERSON_BUDGET_CUE = Pattern.compile(
            "moi nguoi|/nguoi|/dau nguoi|dau nguoi|/1 nguoi|/mot nguoi|/khach|per person|each person|per guest|/person|/pax");
    private static final Pattern TODAY_EXPLICIT_CUE = Pattern.compile(
            "\\b(?:hom nay|sang nay|chieu nay|toi nay|today|tonight|this afternoon|this evening)\\b");

    private static final Pattern ISO_DATE = Pattern.compile("(?<!\\d)(20\\d{2}-\\d{2}-\\d{2})(?!\\d)");
    private static final Pattern SLASH_DATE = Pattern.compile("(?<!\\d)(\\d{1,2})/(\\d{1,2})(?:/(20\\d{2}))?(?!\\d)");
    private static final Pattern DASH_DATE = Pattern.compile("(?<!\\d)(\\d{1,2})-(\\d{1,2})-(20\\d{2})(?!\\d)");
    private static final String[] VI_WEEKDAYS = {"thu hai", "thu ba", "thu tu", "thu nam", "thu sau", "thu bay", "chu nhat"};
    private static final String[] EN_WEEKDAYS = {"monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"};

    private static final Map<String, Integer> WORD_NUMBERS = Map.ofEntries(
            Map.entry("mot", 1), Map.entry("hai", 2), Map.entry("ba", 3), Map.entry("bon", 4), Map.entry("tu", 4),
            Map.entry("nam", 5), Map.entry("sau", 6), Map.entry("bay", 7), Map.entry("tam", 8), Map.entry("chin", 9), Map.entry("muoi", 10),
            Map.entry("two", 2), Map.entry("three", 3), Map.entry("four", 4), Map.entry("five", 5),
            Map.entry("six", 6), Map.entry("seven", 7), Map.entry("eight", 8), Map.entry("nine", 9), Map.entry("ten", 10));

    private static final List<String> COASTAL_AREAS = List.of(
            "man thai", "bai rang", "bai nam", "my khe", "non nuoc",
            "ngu hanh son", "cu lao cham", "nam o", "xuan thieu", "song han", "son tra");
    private static final Map<String, Pattern> AREA_PATTERNS = buildAreaPatterns();
    private static final List<ActivityEntry> ACTIVITY_ENTRIES = buildActivityEntries();

    private static volatile BigDecimal usdToVndRate = new BigDecimal("25775");

    private TravelQueryParser() {}

    private static Map<String, Pattern> buildAreaPatterns() {
        Map<String, Pattern> patterns = new LinkedHashMap<>();
        for (String area : COASTAL_AREAS) {
            patterns.put(area, Pattern.compile("(?<![a-z])" + Pattern.quote(area) + "(?![a-z])"));
        }
        return Map.copyOf(patterns);
    }

    private static List<ActivityEntry> buildActivityEntries() {
        Map<String, String> aliases = Map.ofEntries(
                Map.entry("sup", "SUP"),
                Map.entry("paddleboard", "SUP"),
                Map.entry("paddleboarding", "SUP"),
                Map.entry("stand up paddle", "SUP"),
                Map.entry("kayak", "kayak"),
                Map.entry("kayaking", "kayak"),
                Map.entry("lan bien", "lặn"),
                Map.entry("lan sau", "lặn"),
                Map.entry("lan ngam san ho", "lặn"),
                Map.entry("lan san ho", "lặn"),
                Map.entry("snorkel", "lặn"),
                Map.entry("snorkeling", "lặn"),
                Map.entry("diving", "lặn"),
                Map.entry("scuba", "lặn"),
                Map.entry("cano", "cano"),
                Map.entry("canoe", "cano"),
                Map.entry("speedboat", "cano"),
                Map.entry("du thuyen", "du thuyền"),
                Map.entry("yacht", "du thuyền"),
                Map.entry("cruise", "du thuyền"),
                Map.entry("boat", "du thuyền"),
                Map.entry("cau muc", "câu mực"),
                Map.entry("squid fishing", "câu mực"),
                Map.entry("mo to nuoc", "mô tô nước"),
                Map.entry("jetski", "mô tô nước"),
                Map.entry("jet ski", "mô tô nước"),
                Map.entry("jet-ski", "mô tô nước"),
                Map.entry("du bay", "dù bay"),
                Map.entry("parasailing", "dù bay"),
                Map.entry("parasail", "dù bay"),
                Map.entry("phao chuoi", "phao chuối"),
                Map.entry("banana boat", "phao chuối"),
                Map.entry("luot song", "lướt sóng"),
                Map.entry("surfing", "lướt sóng"),
                Map.entry("cau ca", "câu cá"),
                Map.entry("fishing", "câu cá"));
        List<ActivityEntry> entries = new ArrayList<>(aliases.size());
        for (var entry : aliases.entrySet()) {
            Pattern pattern = Pattern.compile("(?<![a-z])" + Pattern.quote(entry.getKey()) + "(?![a-z])");
            entries.add(new ActivityEntry(normalize(entry.getValue()), pattern));
        }
        return List.copyOf(entries);
    }

    public static String requestedOptionType(String text) {
        String normalized = normalize(text).replace('-', ' ');
        if (normalized.isBlank()) return null;
        boolean affirmPrivate = false;
        boolean negatePrivate = false;
        boolean affirmShared = false;
        boolean negateShared = false;
        for (String clause : ACTIVITY_CLAUSE_BOUNDARY.split(normalized.replaceAll("[,.;?!\\n]+", ","))) {
            String trimmed = clause == null ? "" : clause.trim();
            if (trimmed.isBlank()) continue;
            Matcher pm = OPTION_PRIVATE_CUE.matcher(trimmed);
            while (pm.find()) {
                if (NEGATION_CUE.matcher(trimmed.substring(0, pm.start())).find()) {
                    negatePrivate = true;
                } else {
                    affirmPrivate = true;
                }
            }
            Matcher sm = OPTION_SHARED_CUE.matcher(trimmed);
            while (sm.find()) {
                if (NEGATION_CUE.matcher(trimmed.substring(0, sm.start())).find()) {
                    negateShared = true;
                } else {
                    affirmShared = true;
                }
            }
        }
        if (affirmPrivate && !affirmShared) return "PRIVATE";
        if (affirmShared && !affirmPrivate) return "SHARED";
        if (negatePrivate && !negateShared) return "SHARED";
        if (negateShared && !negatePrivate) return "PRIVATE";
        return null;
    }

    public static String locationKeyword(String text) {
        List<String> areas = coastalAreas(text);
        return areas.size() == 1 ? areas.getFirst() : null;
    }

    public static boolean asksAboutPromotion(String text) {
        String normalized = normalize(text);
        return !normalized.isBlank() && PROMO_QUESTION_CUE.matcher(normalized).find();
    }

    public static void setUsdToVndRate(BigDecimal rate) {
        if (rate != null && rate.compareTo(BigDecimal.ZERO) > 0) {
            usdToVndRate = rate;
        }
    }

    public static BigDecimal usdToVndRate() {
        return usdToVndRate;
    }

    public static String normalize(String text) {
        if (text == null) return "";
        String decomposed = Normalizer.normalize(text, Normalizer.Form.NFD);
        return COMBINING_MARKS.matcher(decomposed).replaceAll("")
                .replace('đ', 'd').replace('Đ', 'D').toLowerCase(Locale.ROOT);
    }

    public static String activityKeyword(String text) {
        List<String> unique = includedActivities(text);
        return unique.size() == 1 ? unique.getFirst() : null;
    }

    public static List<String> includedActivities(String text) { return activities(text, false); }
    public static List<String> excludedActivities(String text) { return activities(text, true); }

    private static List<String> activities(String text, boolean negative) {
        String prepared = text == null ? "" : ACCENTED_DIVING.matcher(text.toLowerCase(Locale.ROOT)).replaceAll("lan bien");
        String normalized = ACTIVITY_CLAUSE_BOUNDARY.matcher(normalize(prepared).replace('-', ' ')).replaceAll(",");
        List<String> found = new ArrayList<>();
        for (ActivityEntry entry : ACTIVITY_ENTRIES) {
            Matcher matcher = entry.pattern().matcher(normalized);
            while (matcher.find()) {
                int clauseStart = Math.max(normalized.lastIndexOf(',', matcher.start()), normalized.lastIndexOf('.', matcher.start())) + 1;
                boolean excluded = NEGATION_CUE.matcher(normalized.substring(clauseStart, matcher.start())).find();
                if (excluded == negative) found.add(entry.normalizedValue());
            }
        }
        return found.stream().distinct().sorted().toList();
    }

    public static Integer maxActivities(String text) {
        if (text == null || text.isBlank()) return null;
        Matcher matcher = MAX_ACTIVITIES.matcher(normalize(text));
        if (!matcher.find()) return null;
        return Math.max(1, Math.min(MAX_RECOMMENDED_ACTIVITIES, Integer.parseInt(matcher.group(1))));
    }

    public static List<String> coastalAreas(String text) {
        String normalized = normalize(text);
        if (normalized.isBlank()) return List.of();
        List<String> areas = new ArrayList<>();
        for (var entry : AREA_PATTERNS.entrySet()) {
            if (entry.getValue().matcher(normalized).find()) {
                areas.add(entry.getKey());
            }
        }
        return List.copyOf(areas);
    }

    public static String primaryArea(String name, String address, String description, Collection<String> requestedAreas) {
        List<String> candidates = (requestedAreas == null || requestedAreas.isEmpty())
                ? COASTAL_AREAS
                : COASTAL_AREAS.stream().filter(requestedAreas::contains).toList();
        for (String field : List.of(normalize(name), normalize(description), normalize(address))) {
            if (field.isBlank()) continue;
            for (String area : candidates) {
                Pattern areaPattern = AREA_PATTERNS.get(area);
                if (areaPattern != null && areaPattern.matcher(field).find()) {
                    return area;
                }
            }
        }
        return null;
    }

    public static boolean isMultiActivityOrMultiAreaRequest(String text) {
        if (text == null || text.isBlank()) return false;
        if (includedActivities(text).size() >= 2 || coastalAreas(text).size() >= 2) return true;
        String normalized = normalize(text);
        if (MULTI_ACTIVITY_BOTH_CUE.matcher(normalized).find()) return true;
        return !includedActivities(text).isEmpty() && MULTI_ACTIVITY_ADDITIONAL_CUE.matcher(normalized).find();
    }

    public static Integer partySize(String text) {
        String normalized = normalize(text);
        Integer compound = parseCompoundPartySize(normalized);
        if (compound != null) return compound;
        Integer numeric = lastNumericPartySize(normalized);
        if (numeric != null) return numeric;
        Integer word = lastWordPartySize(normalized);
        if (word != null) return word;
        if (SOLO_PARTY_SIZE.matcher(normalized).find()) return 1;
        return COUPLE_PARTY_SIZE.matcher(normalized).find() ? 2 : null;
    }

    private static Integer parseCompoundPartySize(String normalized) {
        Matcher compound = COMPOUND_PARTY_SIZE.matcher(normalized);
        if (!compound.find()) return null;
        if (SELF_CORRECTION_CUE.matcher(normalized.substring(compound.end())).find()) return null;
        int adults = compound.group(1) != null ? Integer.parseInt(compound.group(1)) : 2;
        int total = adults + Integer.parseInt(compound.group(3));
        if (compound.group(4) != null) total += Integer.parseInt(compound.group(4));
        return total;
    }

    private static Integer lastNumericPartySize(String normalized) {
        Matcher matcher = NUMERIC_PARTY_SIZE.matcher(normalized);
        Integer last = null;
        while (matcher.find()) {
            last = Integer.parseInt(matcher.group(1));
        }
        return last;
    }

    private static Integer lastWordPartySize(String normalized) {
        Matcher matcher = WORD_PARTY_SIZE.matcher(normalized);
        Integer last = null;
        while (matcher.find()) {
            last = WORD_NUMBERS.get(matcher.group(1));
        }
        return last;
    }

    public static boolean mentionsCollectiveGroup(String text) {
        return COLLECTIVE_GROUP.matcher(normalize(text)).matches();
    }

    public static LocalDate date(String text) { return dates(text)[0]; }

    public static LocalDate[] dates(String text) {
        String normalized = normalize(text);
        LocalDate today = LocalDate.now(TravelContext.ZONE);
        Matcher iso = ISO_DATE.matcher(normalized);
        List<LocalDate> explicit = new ArrayList<>();
        while (iso.find()) explicit.add(LocalDate.parse(iso.group(1)));
        if (!explicit.isEmpty()) return new LocalDate[]{explicit.getFirst(), explicit.getLast()};
        Matcher local = SLASH_DATE.matcher(normalized);
        if (local.find()) {
            LocalDate date = LocalDate.of(local.group(3) == null ? today.getYear() : Integer.parseInt(local.group(3)),
                    Integer.parseInt(local.group(2)), Integer.parseInt(local.group(1)));
            return new LocalDate[]{date, date};
        }
        Matcher dashLocal = DASH_DATE.matcher(normalized);
        if (dashLocal.find()) {
            LocalDate date = LocalDate.of(Integer.parseInt(dashLocal.group(3)),
                    Integer.parseInt(dashLocal.group(2)), Integer.parseInt(dashLocal.group(1)));
            return new LocalDate[]{date, date};
        }
        if (normalized.contains("ngay kia") || normalized.contains("ngay mot")
                || normalized.contains("sang kia") || normalized.contains("chieu kia") || normalized.contains("toi kia")
                || normalized.contains("sang mot") || normalized.contains("chieu mot")
                || normalized.contains("day after tomorrow")) {
            return new LocalDate[]{today.plusDays(2), today.plusDays(2)};
        }
        if (normalized.contains("ngay mai") || normalized.contains("sang mai")
                || normalized.contains("chieu mai") || normalized.contains("toi mai") || normalized.contains("trua mai")
                || normalized.contains("tomorrow")) {
            return new LocalDate[]{today.plusDays(1), today.plusDays(1)};
        }
        if (normalized.contains("hom nay") || normalized.contains("today")) return new LocalDate[]{today, today};
        if (normalized.contains("cuoi tuan") || normalized.contains("weekend")) {
            LocalDate saturday = today.with(TemporalAdjusters.nextOrSame(DayOfWeek.SATURDAY));
            if (today.getDayOfWeek() == DayOfWeek.SUNDAY) saturday = today;
            if (normalized.contains("tuan sau") || normalized.contains("next weekend")) {
                saturday = today.with(TemporalAdjusters.next(DayOfWeek.MONDAY)).with(TemporalAdjusters.nextOrSame(DayOfWeek.SATURDAY));
            }
            return new LocalDate[]{saturday, saturday.getDayOfWeek() == DayOfWeek.SUNDAY ? saturday : saturday.plusDays(1)};
        }
        for (int index = 0; index < VI_WEEKDAYS.length; index++) {
            if (normalized.contains(VI_WEEKDAYS[index]) || normalized.contains(EN_WEEKDAYS[index])) {
                LocalDate date = today.with(TemporalAdjusters.nextOrSame(DayOfWeek.of(index + 1)));
                return new LocalDate[]{date, date};
            }
        }
        return new LocalDate[]{null, null};
    }

    private static String prepareForTime(String text) {
        if (text == null || text.isBlank()) return "";
        String lower = text.toLowerCase(Locale.ROOT);
        lower = ACCENTED_MORNING.matcher(lower).replaceAll("morning_sang");
        lower = ACCENTED_EVENING.matcher(lower).replaceAll("evening_toi");
        return normalize(lower);
    }

    private static boolean isNegatedOrLogisticsClause(String clause) {
        String normalized = normalize(clause);
        return NEGATION_CUE.matcher(normalized).find() || LOGISTICS_TIME_CLAUSE.matcher(normalized).find();
    }

    private static Set<DayPart> dayPartsInClause(String clause) {
        if (clause == null || clause.isBlank() || isNegatedOrLogisticsClause(clause)) return Set.of();
        String prepared = prepareForTime(clause);
        EnumSet<DayPart> parts = EnumSet.noneOf(DayPart.class);
        if (MORNING_CUE.matcher(prepared).find()) parts.add(DayPart.MORNING);
        if (AFTERNOON_CUE.matcher(prepared).find()) parts.add(DayPart.AFTERNOON);
        if (EVENING_CUE.matcher(prepared).find()) parts.add(DayPart.EVENING);
        return parts.isEmpty() ? Set.of() : Set.copyOf(parts);
    }

    public static Set<DayPart> requestedDayParts(String text) {
        if (text == null || text.isBlank()) return Set.of();
        EnumSet<DayPart> parts = EnumSet.noneOf(DayPart.class);
        for (String clause : CLAUSE_SPLIT.split(text)) {
            parts.addAll(dayPartsInClause(clause));
        }
        return parts.isEmpty() ? Set.of() : Set.copyOf(parts);
    }

    public static Map<String, DayPart> activityDayParts(String text) {
        if (text == null || text.isBlank()) return Map.of();
        Map<String, DayPart> bindings = new LinkedHashMap<>();
        for (String clause : CLAUSE_SPLIT.split(text)) {
            if (clause == null || clause.isBlank() || isNegatedOrLogisticsClause(clause)) continue;
            List<String> acts = includedActivities(clause);
            Set<DayPart> parts = dayPartsInClause(clause);
            if (!acts.isEmpty() && parts.size() == 1) {
                DayPart part = parts.iterator().next();
                acts.forEach(act -> bindings.put(act, part));
            }
        }
        return Map.copyOf(bindings);
    }

    public static LocalTime[] times(String text) {
        if (text == null || text.isBlank()) return new LocalTime[]{null, null};
        List<LocalTime> found = extractExplicitTimes(text);
        Set<DayPart> parts = requestedDayParts(text);
        if (found.size() >= 2) {
            String prepared = prepareForTime(text);
            if (TIME_RANGE_CUE.matcher(prepared).find() || BETWEEN_TIME_CUE.matcher(prepared).find()) {
                return new LocalTime[]{found.getFirst(), found.get(1)};
            }
            LocalTime earliest = found.stream().min(LocalTime::compareTo).orElse(found.getFirst());
            return new LocalTime[]{earliest, null};
        }
        if (!found.isEmpty()) {
            if (BEFORE_TIME_CUE.matcher(normalize(text)).find()) return new LocalTime[]{null, found.getFirst()};
            LocalTime explicitEnd = parts.contains(DayPart.EVENING) ? EVENING_END : null;
            return new LocalTime[]{found.getFirst(), explicitEnd};
        }
        return resolveDayPartWindow(parts);
    }

    private static List<LocalTime> extractExplicitTimes(String text) {
        List<LocalTime> found = new ArrayList<>();
        for (String clause : CLAUSE_SPLIT.split(text)) {
            if (clause == null || clause.isBlank() || LOGISTICS_TIME_CLAUSE.matcher(normalize(clause)).find()) continue;
            Matcher matcher = TIME_EXPRESSION.matcher(prepareForTime(clause));
            while (matcher.find()) {
                int hour = adjustHourForPeriod(Integer.parseInt(matcher.group(1)), matcher.group(3));
                int minute = matcher.group(2) == null ? 0 : Integer.parseInt(matcher.group(2));
                found.add(LocalTime.of(hour, minute));
            }
        }
        return found;
    }

    private static int adjustHourForPeriod(int hour, String period) {
        if (period == null) return hour;
        if ("am".equals(period) && hour == 12) return 0;
        if (hour < 1 || hour > 11) return hour;
        if (Set.of("chieu", "buoi toi", "evening_toi", "pm").contains(period)) return hour + 12;
        if ("dem".equals(period) && hour >= 6) return hour + 12;
        return hour;
    }

    private static LocalTime[] resolveDayPartWindow(Set<DayPart> parts) {
        LocalTime start = null;
        LocalTime end = null;
        if (parts.contains(DayPart.MORNING)) {
            start = MORNING_START;
            end = LocalTime.NOON;
        }
        if (parts.contains(DayPart.AFTERNOON)) {
            if (start == null) start = LocalTime.NOON;
            end = AFTERNOON_END;
        }
        if (parts.contains(DayPart.EVENING)) {
            if (start == null) start = EVENING_START;
            end = EVENING_END;
        }
        return new LocalTime[]{start, start == null ? null : end};
    }

    public static boolean perPersonBudget(String text) {
        return PER_PERSON_BUDGET_CUE.matcher(normalize(text)).find();
    }

    public static boolean requestsBudget(String text) {
        String normalized = normalize(text);
        return BUDGET_REQUEST.matcher(normalized).find() && !NO_BUDGET_LIMIT.matcher(normalized).find();
    }

    public static boolean hasUsdBudget(String text) {
        return usdBudgetAmount(text) != null;
    }

    public static BigDecimal usdBudgetAmount(String text) {
        if (text == null || text.isBlank()) return null;
        String normalized = normalize(text);
        Matcher range = USD_BUDGET_RANGE.matcher(normalized);
        if (range.find()) {
            return parseUsdNumber(range.group(1) != null ? range.group(1) : range.group(2));
        }
        Matcher prefix = USD_BUDGET_PREFIX.matcher(normalized);
        if (prefix.find()) return parseUsdNumber(prefix.group(1));
        Matcher suffix = USD_BUDGET_SUFFIX.matcher(normalized);
        if (suffix.find()) return parseUsdNumber(suffix.group(1));
        return null;
    }

    private static BigDecimal parseUsdNumber(String raw) {
        if (raw == null || raw.isBlank()) return null;
        if (USD_COMMA_GROUPED.matcher(raw).matches()) return new BigDecimal(raw.replace(",", ""));
        if (USD_DOT_DECIMAL.matcher(raw).matches()) return new BigDecimal(raw);
        if (USD_COMMA_DECIMAL.matcher(raw).matches()) return new BigDecimal(raw.replace(',', '.'));
        return null;
    }

    public static BigDecimal budget(String text) {
        if (text == null || text.isBlank()) return null;
        BigDecimal usd = usdBudgetAmount(text);
        if (usd != null) return usd.multiply(usdToVndRate).setScale(0, RoundingMode.HALF_UP);
        String normalized = normalize(text);
        if (hasMalformedVndAmount(normalized)) return null;
        BudgetMatch best = pickBudgetMatch(normalized, false);
        if (best != null) return best.amount();
        if (!requestsBudget(text)) return null;
        BudgetMatch standalone = pickBudgetMatch(normalized, true);
        return standalone == null ? null : standalone.amount();
    }

    private static BudgetMatch pickBudgetMatch(String normalized, boolean standalone) {
        BudgetMatch best = null;
        if (!standalone) {
            best = pickLater(best, lastShorthandMatch(BUDGET_RANGE_SHORTHAND_TR.matcher(normalized), 4));
            best = pickLater(best, lastVndMatch(BUDGET_RANGE.matcher(normalized), 4));
            best = pickLater(best, lastSimpleMillionMatch(BUDGET_RANGE_M.matcher(normalized), 4));
            best = pickLater(best, lastShorthandMatch(BUDGET_SHORTHAND_TR.matcher(normalized), 3));
            best = pickLater(best, lastVndMatch(BUDGET.matcher(normalized), 2));
            best = pickLater(best, lastSimpleMillionMatch(BUDGET_M.matcher(normalized), 2));
            best = pickLater(best, lastWordMatch(BUDGET_WORD_AMOUNT.matcher(normalized), 2));
            best = pickLater(best, lastPerPersonVndMatch(PER_PERSON_STANDALONE_BUDGET.matcher(normalized), 2));
            return best;
        }
        best = pickLater(best, lastShorthandMatch(STANDALONE_SHORTHAND_TR.matcher(normalized), 2));
        best = pickLater(best, lastVndMatch(STANDALONE_BUDGET.matcher(normalized), 1));
        return pickLater(best, lastWordMatch(STANDALONE_WORD_AMOUNT.matcher(normalized), 1));
    }

    private static BudgetMatch lastPerPersonVndMatch(Matcher matcher, int priority) {
        BudgetMatch last = null;
        while (matcher.find()) {
            String number = matcher.group(1);
            String unit = WHITESPACE_RUN.matcher(matcher.group(2)).replaceAll(" ");
            BigDecimal base = THOUSANDS_GROUPED_NUMBER.matcher(number).matches() && CURRENCY_UNITS.contains(unit)
                    ? new BigDecimal(number.replace(".", "").replace(",", ""))
                    : new BigDecimal(number.replace(',', '.'));
            BigDecimal amount = MILLION_UNITS.contains(unit) ? base.multiply(ONE_MILLION)
                    : HUNDRED_THOUSAND_UNITS.contains(unit) ? base.multiply(ONE_HUNDRED_THOUSAND)
                    : THOUSAND_UNITS.contains(unit) ? base.multiply(ONE_THOUSAND)
                    : base;
            last = new BudgetMatch(matcher.end(), priority, amount);
        }
        return last;
    }

    private static BudgetMatch pickLater(BudgetMatch current, BudgetMatch candidate) {
        if (candidate == null) return current;
        if (current == null) return candidate;
        if (candidate.end() != current.end()) return candidate.end() > current.end() ? candidate : current;
        return candidate.priority() >= current.priority() ? candidate : current;
    }

    private static boolean hasMalformedVndAmount(String normalized) {
        Matcher matcher = MALFORMED_VND_BUDGET.matcher(normalized);
        while (matcher.find()) {
            String token = TRAILING_BUDGET_UNITS.matcher(matcher.group()).replaceAll("").trim();
            if (!THOUSANDS_GROUPED_NUMBER.matcher(token).matches()) return true;
        }
        return false;
    }

    private static BudgetMatch lastShorthandMatch(Matcher matcher, int priority) {
        BudgetMatch last = null;
        while (matcher.find()) {
            BigDecimal major = new BigDecimal(matcher.group(1)).multiply(ONE_MILLION);
            last = new BudgetMatch(matcher.end(), priority, major.add(parseMillionSubAmount(matcher.group(3))));
        }
        return last;
    }

    private static BudgetMatch lastSimpleMillionMatch(Matcher matcher, int priority) {
        BudgetMatch last = null;
        while (matcher.find()) {
            BigDecimal amount = new BigDecimal(matcher.group(1).replace(',', '.')).multiply(ONE_MILLION);
            last = new BudgetMatch(matcher.end(), priority, amount);
        }
        return last;
    }

    private static BudgetMatch lastWordMatch(Matcher matcher, int priority) {
        BudgetMatch last = null;
        while (matcher.find()) {
            Integer count = WORD_NUMBERS.get(matcher.group(1));
            if (count == null) continue;
            String unit = WHITESPACE_RUN.matcher(matcher.group(2)).replaceAll(" ");
            boolean half = matcher.group(3) != null;
            BigDecimal multiplier = ("trieu".equals(unit) || "cu".equals(unit)) ? ONE_MILLION : ONE_HUNDRED_THOUSAND;
            BigDecimal amount = BigDecimal.valueOf(count).multiply(multiplier);
            if (half) amount = amount.add(multiplier.divide(BigDecimal.TWO, 0, RoundingMode.HALF_UP));
            last = new BudgetMatch(matcher.end(), priority, amount);
        }
        return last;
    }

    private static BudgetMatch lastVndMatch(Matcher matcher, int priority) {
        BudgetMatch last = null;
        while (matcher.find()) {
            last = new BudgetMatch(matcher.end(), priority, parseVndAmount(matcher));
        }
        return last;
    }

    private static BigDecimal parseVndAmount(Matcher matcher) {
        String number = matcher.group(1);
        String unit = WHITESPACE_RUN.matcher(matcher.group(2)).replaceAll(" ");
        boolean groupedThousands = THOUSANDS_GROUPED_NUMBER.matcher(number).matches();
        if (CURRENCY_UNITS.contains(unit) && groupedThousands) {
            return new BigDecimal(number.replace(".", "").replace(",", ""));
        }
        BigDecimal base = new BigDecimal(number.replace(',', '.'));
        boolean wholeNumber = !number.contains(".") && !number.contains(",");
        if (MILLION_UNITS.contains(unit)) {
            return applyMillionSuffix(base.multiply(ONE_MILLION), matcher, wholeNumber);
        }
        if (HUNDRED_THOUSAND_UNITS.contains(unit)) {
            BigDecimal amount = base.multiply(ONE_HUNDRED_THOUSAND);
            return (wholeNumber && matcher.group(3) != null) ? amount.add(FIFTY_THOUSAND) : amount;
        }
        if (THOUSAND_UNITS.contains(unit)) {
            return base.multiply(ONE_THOUSAND);
        }
        return groupedThousands ? new BigDecimal(number.replace(".", "").replace(",", "")) : base;
    }

    private static BigDecimal applyMillionSuffix(BigDecimal amount, Matcher matcher, boolean wholeNumber) {
        if (!wholeNumber) return amount;
        if (matcher.group(3) != null) return amount.add(HALF_MILLION);
        if (matcher.group(4) != null) return amount.add(new BigDecimal(matcher.group(4)).multiply(ONE_THOUSAND));
        if (matcher.group(5) != null) return amount.add(parseMillionSubAmount(matcher.group(5)));
        return amount;
    }

    private static BigDecimal parseMillionSubAmount(String sub) {
        int value = Integer.parseInt(sub);
        return switch (sub.length()) {
            case 1 -> BigDecimal.valueOf(value * 100_000L);
            case 2 -> BigDecimal.valueOf(value * 10_000L);
            default -> BigDecimal.valueOf(value * 1_000L);
        };
    }

    public static double distanceKm(double lat1, double lon1, double lat2, double lon2) {
        double dlat = Math.toRadians(lat2 - lat1);
        double dlon = Math.toRadians(lon2 - lon1);
        double a = Math.pow(Math.sin(dlat / 2), 2) + Math.cos(Math.toRadians(lat1))
                * Math.cos(Math.toRadians(lat2)) * Math.pow(Math.sin(dlon / 2), 2);
        return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
    }

    public static boolean mentionsToday(String text) {
        String normalized = normalize(text);
        if (normalized.isBlank()) return false;
        if (TODAY_EXPLICIT_CUE.matcher(normalized).find()) return true;
        LocalDate[] explicit = dates(text);
        return explicit[0] != null && explicit[0].equals(LocalDate.now(TravelContext.ZONE));
    }
}
