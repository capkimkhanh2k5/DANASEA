package com.danasea.backend.security.authentication.application.results;

import java.util.UUID;

public record LoginResult (
    String accessToken,
    String refreshToken,
    UUID userId,
    String email,
    String role,
    boolean newAccount
) {
    public LoginResult(String accessToken, String refreshToken, UUID userId, String email, String role) {
        this(accessToken, refreshToken, userId, email, role, false);
    }
}
