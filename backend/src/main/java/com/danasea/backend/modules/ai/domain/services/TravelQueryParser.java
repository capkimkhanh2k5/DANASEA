package com.danasea.backend.modules.ai.domain.services;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.Normalizer;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.DayOfWeek;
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
            if (start.isBefore(LocalTime.of(18, 0))) return AFTERNOON;
            return EVENING;
        }
    }

    private static volatile BigDecimal usdToVndRate = new BigDecimal("25775");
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
    private static final Pattern MAX_ACTIVITIES = Pattern.compile(
            "(?:\\b(?:toi da|max|maximum|up to)\\s+)?(?<!\\d)(\\d{1,3})\\s*(?:hoat dong|trai nghiem|activities|activity)\\b");
    private static final Pattern ACCENTED_DIVING = Pattern.compile("(?<![\\p{L}])lặn(?![\\p{L}])");
    private static final Pattern ACCENTED_MORNING = Pattern.compile("(?<![\\p{L}])sáng(?![\\p{L}])");
    private static final Pattern ACCENTED_EVENING = Pattern.compile("(?<![\\p{L}])tối(?![\\p{L}])(?!\\s+(?:đa|thiểu)(?![\\p{L}]))");
    private static final Pattern TIME_EXPRESSION = Pattern.compile(
            "(?<!\\d)(\\d{1,2})(?:h|gio|:)(\\d{2})?(?!\\d)(?:\\s*(morning_sang|sang|trua|chieu|buoi toi|evening_toi|dem|am|pm)(?![a-z_]))?");
    private static final Pattern MORNING_CUE = Pattern.compile(
            "\\b(?:buoi sang|sang som|sang nay|sang mai|binh minh|morning_sang|morning|sunrise)\\b");
    private static final Pattern AFTERNOON_CUE = Pattern.compile(
            "\\b(?:buoi chieu|chieu nay|chieu mai|hoang hon|afternoon|sunset)\\b|(?<!\\b(?:mot|1|hai|2)\\s)\\bchieu\\b(?!\\s+(?:cao|dai|rong|sau|ngang)\\b)");
    private static final Pattern EVENING_CUE = Pattern.compile(
            "\\b(?:buoi toi|ban dem|toi nay|cau muc dem|evening_toi|evening|night|tonight)\\b");
    private static final Pattern NEGATION_CUE = Pattern.compile(
            "\\b(?:khong|tranh|tru|ngoai tru|dung|bo qua|thay vi|not|except|no|without|dont|don't|avoid|dislike|never|instead of)\\b");
    private static final Pattern LOGISTICS_TIME_CLAUSE = Pattern.compile(
            "(?<!du\\s)\\bbay\\b|\\b(?:chuyen bay|may bay|san bay|flight|airport|check[- ]?in|check[- ]?out|tra phong|nhan phong)\\b");
    private static final Pattern CLAUSE_SPLIT = Pattern.compile(
            "[,.;?!\\n]+|(?i)(?<=\\s)(?:và|va|rồi|roi|sau đó|sau do|nhưng|nhung|mà|ma|chỉ|chi|thì|thi|vì|vi|and|then|plus|but|only|because)(?=\\s|$)");
    private static final List<String> COASTAL_AREAS = List.of(
            "man thai", "bai rang", "bai nam", "my khe", "non nuoc",
            "ngu hanh son", "cu lao cham", "nam o", "xuan thieu", "song han", "son tra");
    private static final Map<String, String> ACTIVITIES = Map.ofEntries(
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
            Map.entry("du bay", "dù bay"),
            Map.entry("parasailing", "dù bay"),
            Map.entry("parasail", "dù bay"),
            Map.entry("phao chuoi", "phao chuối"),
            Map.entry("banana boat", "phao chuối"),
            Map.entry("luot song", "lướt sóng"),
            Map.entry("surfing", "lướt sóng"),
            Map.entry("cau ca", "câu cá"),
            Map.entry("fishing", "câu cá"));

    private TravelQueryParser() {}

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
        return Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("\\p{M}", "")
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
        String normalized = normalize(prepared).replaceAll("\\b(nhung|but|ma|instead|chon|tim|choose|find|thi|chi|only)\\b", ",");
        List<String> found = new ArrayList<>();
        for (var entry : ACTIVITIES.entrySet()) {
            var matcher = Pattern.compile("(?<![a-z])" + Pattern.quote(entry.getKey()) + "(?![a-z])").matcher(normalized);
            while (matcher.find()) {
                int clause = Math.max(normalized.lastIndexOf(',', matcher.start()), normalized.lastIndexOf('.', matcher.start())) + 1;
                boolean excluded = NEGATION_CUE.matcher(normalized.substring(clause, matcher.start())).find();
                if (excluded == negative) found.add(normalize(entry.getValue()));
            }
        }
        return found.stream().distinct().sorted().toList();
    }

    public static Integer maxActivities(String text) {
        if (text == null || text.isBlank()) return null;
        var matcher = MAX_ACTIVITIES.matcher(normalize(text));
        if (!matcher.find()) return null;
        int parsed = Integer.parseInt(matcher.group(1));
        return Math.max(1, Math.min(5, parsed));
    }

    public static List<String> coastalAreas(String text) {
        String normalized = normalize(text);
        if (normalized.isBlank()) return List.of();
        List<String> areas = new ArrayList<>();
        for (String area : COASTAL_AREAS) {
            if (Pattern.compile("(?<![a-z])" + Pattern.quote(area) + "(?![a-z])").matcher(normalized).find()) {
                areas.add(area);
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
                if (Pattern.compile("(?<![a-z])" + Pattern.quote(area) + "(?![a-z])").matcher(field).find()) {
                    return area;
                }
            }
        }
        return null;
    }

    public static boolean isMultiActivityOrMultiAreaRequest(String text) {
        if (text == null || text.isBlank()) return false;
        if (includedActivities(text).size() >= 2) return true;
        if (coastalAreas(text).size() >= 2) return true;
        String normalized = normalize(text);
        if (normalized.matches(".*\\bvua\\b.*\\bvua\\b.*")) return true;
        return !includedActivities(text).isEmpty()
                && normalized.matches(".*\\b(va|cung|ket hop|roi|and|with|then)\\b.*\\b("
                        + "trai nghiem bien|hoat dong bien|tour bien|du lich bien|kham pha bien|"
                        + "marine experience|sea experience|"
                        + "them\\s+(?:(?:mot|1|cac|nhieu)\\s+)?(?:hoat dong|trai nghiem)|"
                        + "(?:mot|1|cac|nhieu)\\s+(?:hoat dong|trai nghiem)\\s+(?:khac|buoi sang|buoi chieu|buoi toi)|"
                        + "(?:hoat dong|trai nghiem)\\s+khac|"
                        + "(?:another|other|additional|extra|more)\\s+(?:activity|activities|experience|experiences)"
                        + ")\\b.*");
    }

    private static final Pattern COMPOUND_PARTY_SIZE = Pattern.compile(
            "(?:(?<!\\d)(\\d{1,2})\\s*(?:nguoi lon|lon|vo chong|adults?)|\\b(vo chong)(?:\\s+(?:minh|toi|em))?)\\s*(?:,|\\+|\\b(?:va|cung|kem|voi|and|with)\\b)?\\s*(\\d{1,2})\\s*(?:tre em|tre nho|em be|con nho|nho|be|children|child|kids?)\\b"
                    + "(?:\\s*(?:,|\\+|\\b(?:va|and)\\b)\\s*(\\d{1,2})\\s*(?:nguoi lon tuoi|nguoi gia|seniors?|elders?)\\b)?");
    private static final Pattern NUMERIC_PARTY_SIZE = Pattern.compile(
            "(?<!\\d)(\\d{1,2})\\s*(?:nguoi|ng|khach|vo chong|dua|ban|anh em|chi em|people|pax|guests?|travelers?|persons?)\\b");
    private static final Pattern WORD_PARTY_SIZE = Pattern.compile(
            "\\b(hai|ba|bon|nam|sau|bay|tam|chin|muoi|two|three|four|five|six|seven|eight|nine|ten)\\s+(?:nguoi|khach|vo chong|dua|ban|people|pax|guests?|travelers?|persons?)\\b");
    private static final Pattern SOLO_PARTY_SIZE = Pattern.compile(
            "\\b(?:mot minh|1 minh|di minh|di mot minh|solo|alone|just me|only me)\\b");
    private static final Pattern COUPLE_PARTY_SIZE = Pattern.compile("\\b(?:cap doi|couple)\\b");
    private static final Pattern COLLECTIVE_GROUP = Pattern.compile(
            ".*\\b(gia dinh|nhom|hoi ban|ban be|doan|cong ty|team|family|group|friends)\\b.*");
    private static final Map<String, Integer> WORD_NUMBERS = Map.ofEntries(
            Map.entry("mot", 1), Map.entry("hai", 2), Map.entry("ba", 3), Map.entry("bon", 4), Map.entry("tu", 4),
            Map.entry("nam", 5), Map.entry("sau", 6), Map.entry("bay", 7), Map.entry("tam", 8), Map.entry("chin", 9), Map.entry("muoi", 10),
            Map.entry("two", 2), Map.entry("three", 3), Map.entry("four", 4), Map.entry("five", 5),
            Map.entry("six", 6), Map.entry("seven", 7), Map.entry("eight", 8), Map.entry("nine", 9), Map.entry("ten", 10));

    public static Integer partySize(String text) {
        String normalized = normalize(text);
        var compound = COMPOUND_PARTY_SIZE.matcher(normalized);
        if (compound.find()) {
            int adults = compound.group(1) != null ? Integer.parseInt(compound.group(1)) : 2;
            int total = adults + Integer.parseInt(compound.group(3));
            if (compound.group(4) != null) total += Integer.parseInt(compound.group(4));
            String tail = normalized.substring(compound.end());
            if (!tail.matches(".*\\b(a khong|nham|sua thanh|doi thanh|actually|make it)\\b.*")) {
                return total;
            }
        }
        var matcher = NUMERIC_PARTY_SIZE.matcher(normalized);
        Integer last = null;
        while (matcher.find()) {
            last = Integer.parseInt(matcher.group(1));
        }
        if (last != null) {
            return last;
        }
        var wordMatcher = WORD_PARTY_SIZE.matcher(normalized);
        while (wordMatcher.find()) {
            last = WORD_NUMBERS.get(wordMatcher.group(1));
        }
        if (last != null) {
            return last;
        }
        if (SOLO_PARTY_SIZE.matcher(normalized).find()) {
            return 1;
        }
        return COUPLE_PARTY_SIZE.matcher(normalized).find() ? 2 : null;
    }

    public static boolean mentionsCollectiveGroup(String text) {
        return COLLECTIVE_GROUP.matcher(normalize(text)).matches();
    }

    public static LocalDate date(String text) { return dates(text)[0]; }

    public static LocalDate[] dates(String text) {
        String normalized = normalize(text);
        LocalDate today = LocalDate.now(TravelContext.ZONE);
        var iso = Pattern.compile("(?<!\\d)(20\\d{2}-\\d{2}-\\d{2})(?!\\d)").matcher(normalized);
        List<LocalDate> explicit = new ArrayList<>();
        while (iso.find()) explicit.add(LocalDate.parse(iso.group(1)));
        if (!explicit.isEmpty()) return new LocalDate[]{explicit.getFirst(), explicit.getLast()};
        var local = Pattern.compile("(?<!\\d)(\\d{1,2})/(\\d{1,2})(?:/(20\\d{2}))?(?!\\d)").matcher(normalized);
        if (local.find()) {
            LocalDate date = LocalDate.of(local.group(3) == null ? today.getYear() : Integer.parseInt(local.group(3)),
                    Integer.parseInt(local.group(2)), Integer.parseInt(local.group(1)));
            return new LocalDate[]{date, date};
        }
        var dashLocal = Pattern.compile("(?<!\\d)(\\d{1,2})-(\\d{1,2})-(20\\d{2})(?!\\d)").matcher(normalized);
        if (dashLocal.find()) {
            LocalDate date = LocalDate.of(Integer.parseInt(dashLocal.group(3)),
                    Integer.parseInt(dashLocal.group(2)), Integer.parseInt(dashLocal.group(1)));
            return new LocalDate[]{date, date};
        }
        if (normalized.contains("ngay kia") || normalized.contains("ngay mot") || normalized.contains("day after tomorrow")) return new LocalDate[]{today.plusDays(2), today.plusDays(2)};
        if (normalized.contains("ngay mai") || normalized.contains("tomorrow")) return new LocalDate[]{today.plusDays(1), today.plusDays(1)};
        if (normalized.contains("hom nay") || normalized.contains("today")) return new LocalDate[]{today, today};
        if (normalized.contains("cuoi tuan") || normalized.contains("weekend")) {
            LocalDate saturday = today.with(TemporalAdjusters.nextOrSame(DayOfWeek.SATURDAY));
            if (today.getDayOfWeek() == DayOfWeek.SUNDAY) saturday = today;
            if (normalized.contains("tuan sau") || normalized.contains("next weekend")) saturday = today.with(TemporalAdjusters.next(DayOfWeek.MONDAY)).with(TemporalAdjusters.nextOrSame(DayOfWeek.SATURDAY));
            return new LocalDate[]{saturday, saturday.getDayOfWeek() == DayOfWeek.SUNDAY ? saturday : saturday.plusDays(1)};
        }
        String[] days = {"thu hai", "thu ba", "thu tu", "thu nam", "thu sau", "thu bay", "chu nhat"};
        String[] english = {"monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"};
        for (int index = 0; index < days.length; index++) {
            if (normalized.contains(days[index]) || normalized.contains(english[index])) {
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
            if (acts.isEmpty()) continue;
            Set<DayPart> parts = dayPartsInClause(clause);
            if (parts.size() == 1) {
                DayPart part = parts.iterator().next();
                for (String act : acts) {
                    bindings.put(act, part);
                }
            }
        }
        return Map.copyOf(bindings);
    }

    public static LocalTime[] times(String text) {
        if (text == null || text.isBlank()) return new LocalTime[]{null, null};
        String normalized = normalize(text);
        List<LocalTime> found = new ArrayList<>();
        for (String clause : CLAUSE_SPLIT.split(text)) {
            if (clause == null || clause.isBlank() || LOGISTICS_TIME_CLAUSE.matcher(normalize(clause)).find()) continue;
            String prepared = prepareForTime(clause);
            var matcher = TIME_EXPRESSION.matcher(prepared);
            while (matcher.find()) {
                int hour = Integer.parseInt(matcher.group(1));
                int minute = matcher.group(2) == null ? 0 : Integer.parseInt(matcher.group(2));
                String period = matcher.group(3);
                if (period != null && hour >= 1 && hour <= 11) {
                    if ("chieu".equals(period) || "buoi toi".equals(period) || "evening_toi".equals(period) || "pm".equals(period)) {
                        hour += 12;
                    } else if ("dem".equals(period) && hour >= 6) {
                        hour += 12;
                    }
                } else if ("am".equals(period) && hour == 12) {
                    hour = 0;
                }
                found.add(LocalTime.of(hour, minute));
            }
        }
        Set<DayPart> parts = requestedDayParts(text);
        if (found.size() >= 2) return new LocalTime[]{found.getFirst(), found.get(1)};
        if (!found.isEmpty()) {
            if (normalized.matches(".*\\b(truoc|before)\\b.*")) return new LocalTime[]{null, found.getFirst()};
            LocalTime explicitEnd = parts.contains(DayPart.EVENING) ? LocalTime.of(22, 0) : null;
            return new LocalTime[]{found.getFirst(), explicitEnd};
        }
        LocalTime start = null;
        LocalTime end = null;
        if (parts.contains(DayPart.MORNING)) {
            start = LocalTime.of(5, 0);
            end = LocalTime.NOON;
        }
        if (parts.contains(DayPart.AFTERNOON)) {
            if (start == null) start = LocalTime.NOON;
            end = LocalTime.of(18, 30);
        }
        if (parts.contains(DayPart.EVENING)) {
            if (start == null) start = LocalTime.of(18, 0);
            end = LocalTime.of(22, 0);
        }
        if (start != null) return new LocalTime[]{start, end};
        return new LocalTime[]{null, null};
    }

    public static boolean perPersonBudget(String text) {
        return normalize(text).matches(".*(moi nguoi|/nguoi|/dau nguoi|dau nguoi|/1 nguoi|/mot nguoi|/khach|per person|each person|per guest|/person|/pax).*?");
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
            String upper = range.group(1) != null ? range.group(1) : range.group(2);
            return parseUsdNumber(upper);
        }
        Matcher prefix = USD_BUDGET_PREFIX.matcher(normalized);
        if (prefix.find()) {
            return parseUsdNumber(prefix.group(1));
        }
        Matcher suffix = USD_BUDGET_SUFFIX.matcher(normalized);
        if (suffix.find()) {
            return parseUsdNumber(suffix.group(1));
        }
        return null;
    }

    private static BigDecimal parseUsdNumber(String raw) {
        if (raw == null || raw.isBlank()) return null;
        if (raw.matches("\\d{1,3}(?:,\\d{3})+(\\.\\d{1,2})?")) {
            return new BigDecimal(raw.replace(",", ""));
        }
        if (raw.matches("\\d+(?:\\.\\d{1,2})?")) {
            return new BigDecimal(raw);
        }
        if (raw.matches("\\d+,\\d{1,2}")) {
            return new BigDecimal(raw.replace(',', '.'));
        }
        return null;
    }

    private record BudgetMatch(int end, int priority, BigDecimal amount) {}

    public static BigDecimal budget(String text) {
        if (text == null || text.isBlank()) return null;
        BigDecimal usd = usdBudgetAmount(text);
        if (usd != null) {
            return usd.multiply(usdToVndRate).setScale(0, RoundingMode.HALF_UP);
        }
        String normalized = normalize(text);
        if (hasMalformedVndAmount(normalized)) return null;
        BudgetMatch best = null;
        best = pickLater(best, lastShorthandMatch(BUDGET_RANGE_SHORTHAND_TR.matcher(normalized), 4));
        best = pickLater(best, lastVndMatch(BUDGET_RANGE.matcher(normalized), 4));
        best = pickLater(best, lastSimpleMillionMatch(BUDGET_RANGE_M.matcher(normalized), 4));
        best = pickLater(best, lastShorthandMatch(BUDGET_SHORTHAND_TR.matcher(normalized), 3));
        best = pickLater(best, lastVndMatch(BUDGET.matcher(normalized), 2));
        best = pickLater(best, lastSimpleMillionMatch(BUDGET_M.matcher(normalized), 2));
        best = pickLater(best, lastWordMatch(BUDGET_WORD_AMOUNT.matcher(normalized), 2));
        if (best != null) return best.amount();
        if (requestsBudget(text)) {
            best = pickLater(best, lastShorthandMatch(STANDALONE_SHORTHAND_TR.matcher(normalized), 2));
            best = pickLater(best, lastVndMatch(STANDALONE_BUDGET.matcher(normalized), 1));
            best = pickLater(best, lastWordMatch(STANDALONE_WORD_AMOUNT.matcher(normalized), 1));
            return best == null ? null : best.amount();
        }
        return null;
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
            String token = matcher.group().replaceAll("\\s*(?:" + BUDGET_UNITS + ")$", "").trim();
            if (!token.matches("\\d{1,3}(?:[.,]\\d{3})+")) {
                return true;
            }
        }
        return false;
    }

    private static BudgetMatch lastShorthandMatch(Matcher matcher, int priority) {
        BudgetMatch last = null;
        while (matcher.find()) {
            BigDecimal major = new BigDecimal(matcher.group(1)).multiply(new BigDecimal("1000000"));
            last = new BudgetMatch(matcher.end(), priority, major.add(parseMillionSubAmount(matcher.group(3))));
        }
        return last;
    }

    private static BudgetMatch lastSimpleMillionMatch(Matcher matcher, int priority) {
        BudgetMatch last = null;
        while (matcher.find()) {
            BigDecimal amount = new BigDecimal(matcher.group(1).replace(',', '.')).multiply(new BigDecimal("1000000"));
            last = new BudgetMatch(matcher.end(), priority, amount);
        }
        return last;
    }

    private static BudgetMatch lastWordMatch(Matcher matcher, int priority) {
        BudgetMatch last = null;
        while (matcher.find()) {
            Integer count = WORD_NUMBERS.get(matcher.group(1));
            if (count == null) continue;
            String unit = matcher.group(2).replaceAll("\\s+", " ");
            boolean half = matcher.group(3) != null;
            BigDecimal multiplier = (unit.equals("trieu") || unit.equals("cu"))
                    ? new BigDecimal("1000000") : new BigDecimal("100000");
            BigDecimal amount = BigDecimal.valueOf(count).multiply(multiplier);
            if (half) amount = amount.add(multiplier.divide(BigDecimal.TWO, 0, RoundingMode.HALF_UP));
            last = new BudgetMatch(matcher.end(), priority, amount);
        }
        return last;
    }

    private static BudgetMatch lastVndMatch(Matcher matcher, int priority) {
        BudgetMatch last = null;
        while (matcher.find()) {
            String number = matcher.group(1);
            String unit = matcher.group(2).replaceAll("\\s+", " ");
            boolean currency = Set.of("vnd", "dong", "d", "₫", "viet nam dong").contains(unit);
            if (currency && number.matches("\\d{1,3}(?:[.,]\\d{3})+")) number = number.replace(".", "").replace(",", "");
            BigDecimal amount = new BigDecimal(number.replace(',', '.'));
            if (unit.equals("trieu") || unit.equals("tr") || unit.equals("cu") || unit.equals("million")) {
                amount = amount.multiply(new BigDecimal("1000000"));
                boolean wholeNumber = !number.contains(".") && !number.contains(",");
                if (wholeNumber && matcher.group(3) != null) {
                    amount = amount.add(new BigDecimal("500000"));
                } else if (wholeNumber && matcher.group(4) != null) {
                    amount = amount.add(new BigDecimal(matcher.group(4)).multiply(new BigDecimal("1000")));
                } else if (wholeNumber && matcher.group(5) != null) {
                    amount = amount.add(parseMillionSubAmount(matcher.group(5)));
                }
            } else if (unit.equals("xi") || unit.equals("lit")) {
                amount = amount.multiply(new BigDecimal("100000"));
                if (!number.contains(".") && !number.contains(",") && matcher.group(3) != null) {
                    amount = amount.add(new BigDecimal("50000"));
                }
            } else if (unit.equals("nghin") || unit.equals("ngan") || unit.equals("k")) {
                amount = amount.multiply(new BigDecimal("1000"));
            } else if (number.matches("\\d{1,3}(?:[.,]\\d{3})+")) {
                amount = new BigDecimal(number.replace(".", "").replace(",", ""));
            }
            last = new BudgetMatch(matcher.end(), priority, amount);
        }
        return last;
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
        if (normalized.matches(".*\\b(hom nay|sang nay|chieu nay|toi nay|today|tonight|this afternoon|this evening)\\b.*")) {
            return true;
        }
        LocalDate[] explicit = dates(text);
        LocalDate today = LocalDate.now(TravelContext.ZONE);
        return explicit[0] != null && explicit[0].equals(today);
    }
}
