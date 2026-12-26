package com.danasea.backend.modules.account.presentation.dtos;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record UpdateProfileRequest(
        @Size(max = 255) String fullName,
        @Size(max = 20) @Pattern(regexp = "^$|^[0-9+\\-\\s().]{8,20}$", message = "Số điện thoại không hợp lệ") String phone,
        @Size(max = 1000) String avatarUrl,
        @Size(max = 10, message = "{validation.locale.invalid}") String locale
) {}
