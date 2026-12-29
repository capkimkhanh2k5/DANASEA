package com.danasea.backend.modules.service.application.api;

import java.util.UUID;
import java.util.regex.Pattern;

/** Category selections share the preference list with legacy free-text interests. */
public final class CategoryInterest {
    private static final Pattern KEY = Pattern.compile(
            "^category:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$");

    private CategoryInterest() {}

    public static UUID categoryId(String interest) {
        var match = KEY.matcher(interest);
        return match.matches() ? UUID.fromString(match.group(1)) : null;
    }
}
