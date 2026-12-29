package com.danasea.backend.security.authentication.presentation.dtos;

import java.util.UUID;

public record AuthenticationResponse (
    String accessToken,
    UUID userId,
    String email,
    String role,
    boolean newAccount
) {
    public AuthenticationResponse(String accessToken, UUID userId, String email, String role) {
        this(accessToken, userId, email, role, false);
    }
}
