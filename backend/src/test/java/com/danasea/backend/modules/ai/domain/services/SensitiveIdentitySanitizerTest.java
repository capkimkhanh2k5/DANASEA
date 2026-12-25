package com.danasea.backend.modules.ai.domain.services;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class SensitiveIdentitySanitizerTest {

    @Test
    void preservesBlankAndNormalTourismQueries() {
        assertThat(SensitiveIdentitySanitizer.sanitizeForStorage(null)).isNull();
        assertThat(SensitiveIdentitySanitizer.sanitizeForStorage("   ")).isEqualTo("   ");
        assertThat(SensitiveIdentitySanitizer.sanitizeForStorage("Giá tour Bà Nà Hills 1.250.000đ cho 500000 VND"))
                .isEqualTo("Giá tour Bà Nà Hills 1.250.000đ cho 500000 VND");
    }

    @Test
    void redactsIdentityDocumentSubmissionWithExpectedPlaceholder() {
        assertThat(SensitiveIdentitySanitizer.sanitizeForStorage("CCCD của tôi là 048095012345"))
                .isEqualTo("[REDACTED_IDENTITY_DOCUMENT_REQUEST]");
        assertThat(SensitiveIdentitySanitizer.sanitizeTitle("CCCD của tôi là 048095012345"))
                .isEqualTo("[REDACTED_IDENTITY_DOCUMENT_REQUEST]");
    }

    @Test
    void preservesUuidsAndOfficialSupportEmailWhileRedactingPii() {
        String id = "123e4567-e89b-12d3-a456-426614174000";
        String input = "Đơn " + id + " liên hệ support@danasea.vn hoặc khách nguyen.an@gmail.com SĐT 0905 123 456 và +84912345678";

        String sanitized = SensitiveIdentitySanitizer.sanitizeForStorage(input);

        assertThat(sanitized).contains(id);
        assertThat(sanitized).contains("support@danasea.vn");
        assertThat(sanitized).contains("[REDACTED_EMAIL]");
        assertThat(sanitized).contains("[REDACTED_PHONE]");
        assertThat(sanitized).doesNotContain("nguyen.an@gmail.com");
        assertThat(sanitized).doesNotContain("0905 123 456");
        assertThat(sanitized).doesNotContain("+84912345678");
    }

    @Test
    void redactsLuhnValidCardStandaloneCccdAndCuedPassport() {
        String cardInput = "Thẻ 4111-1111-1111-1111 và mã không hợp lệ 4111-1111-1111-1112";
        String passportInput = "Số hộ chiếu B1234567 vừa cập nhật";
        String standaloneCccdInput = "Khách gửi mã 048095012345 cần xử lý";

        String sanitizedCard = SensitiveIdentitySanitizer.sanitizeForStorage(cardInput);
        String sanitizedPassport = SensitiveIdentitySanitizer.sanitizeForStorage(passportInput);
        String sanitizedCccd = SensitiveIdentitySanitizer.sanitizeForStorage(standaloneCccdInput);

        assertThat(sanitizedCard).contains("[REDACTED_CARD]");
        assertThat(sanitizedCard).contains("4111-1111-1111-1112");
        assertThat(sanitizedCard).doesNotContain("4111-1111-1111-1111");

        assertThat(sanitizedPassport).contains("[REDACTED_PASSPORT]");
        assertThat(sanitizedPassport).doesNotContain("B1234567");

        assertThat(sanitizedCccd).contains("[REDACTED_ID]");
        assertThat(sanitizedCccd).doesNotContain("048095012345");
    }

    @Test
    void sanitizeForLogRedactsAndCapsVeryLongPayloads() {
        String longPayload = "email khach@example.com " + "a".repeat(600);

        String logged = SensitiveIdentitySanitizer.sanitizeForLog(longPayload);

        assertThat(logged).startsWith("email [REDACTED_EMAIL] ");
        assertThat(logged).endsWith("...(truncated)");
        assertThat(logged.length()).isLessThan(530);
    }
}
