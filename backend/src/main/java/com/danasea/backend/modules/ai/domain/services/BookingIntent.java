package com.danasea.backend.modules.ai.domain.services;

import java.util.regex.Pattern;

public final class BookingIntent {
    private static final String BOOK = "(?:dat(?: cho| ve| tour| dich vu| lich)?|giu cho|book(?:ing)?|reserv(?:e|ation))";
    private static final Pattern EXPLICIT = Pattern.compile(
            "(?:\\b(?:(?:muon|hay|can|giup(?: toi| minh| em)?|cho(?: toi| minh| em)|vui long|lam on|dong y|xac nhan|tien hanh) "
                    + BOOK
                    + "|" + BOOK + " (?:giup|ho|cho)(?: (?:toi|minh|em|anh|chi))?\\b"
                    + "|" + BOOK + " ngay\\b"
                    + "|(?:i want to|i would like to|i'd like to|please|help me|confirm(?: my)?) " + BOOK
                    + "|(?:book|reserve) (?:this|that|it|the|me)\\b"
                    + "|xac nhan (?:phuong an|luc nay))"
                    + "|^(?:hay )?(?:dat(?: cho| ve| tour| dich vu| lich)?|giu cho|book|reserve)\\b)");
    private static final Pattern STRONG_BOOKING_ACTION = Pattern.compile(
            "\\b(?:" + BOOK + " (?:giup|ho|cho)(?: (?:toi|minh|em|anh|chi))?"
                    + "|(?:muon|can|hay|giup(?: toi| minh| em)?|cho(?: toi| minh| em)|dong y|xac nhan|tien hanh) " + BOOK
                    + "|(?:i want to|i would like to|i'd like to|please|help me) " + BOOK
                    + "|giu cho)\\b");
    private static final Pattern INFO_QUESTION = Pattern.compile(
            "\\b(?:cach dat|huong dan dat|lam sao(?: de)? dat|quy trinh dat|chinh sach|hoan tien|the nao|nhu nao|how to book|how do i book|cancellation policy)\\b");
    private static final Pattern NEGATED = Pattern.compile("\\b(?:(?:chua|khong)(?: (?:muon|can|dong y))? "
            + BOOK + "|(?:don't|do not|not ready to|not trying to)(?: want to)? " + BOOK + ")\\b");
    private static final Pattern SEARCH_ONLY = Pattern.compile("\\b(?:chi (?:muon )?(?:tim|xem|tham khao)|just (?:looking|searching|browsing)|only (?:search|browse))\\b");

    private BookingIntent() {}

    public static boolean permitsConfirmation(String message) {
        String normalized = TravelQueryParser.normalize(message);
        if (normalized.isEmpty() || isSearchOnly(normalized)) {
            return false;
        }
        if (INFO_QUESTION.matcher(normalized).find() && !STRONG_BOOKING_ACTION.matcher(normalized).find()) {
            return false;
        }
        return EXPLICIT.matcher(normalized).find();
    }

    public static boolean isSearchOnly(String message) {
        String normalized = TravelQueryParser.normalize(message);
        return NEGATED.matcher(normalized).find() || SEARCH_ONLY.matcher(normalized).find();
    }
}
