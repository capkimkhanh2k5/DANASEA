package com.danasea.backend.modules.ai.domain.services;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class BookingIntentTest {

    @Test
    void recognizesNaturalVietnameseAndEnglishBookingRequests() {
        assertTrue(BookingIntent.permitsConfirmation(
                "Đặt giúp tôi dịch vụ Chèo SUP Mân Thái – Go N Chill ngày 31/12/2026 suất 05:00 cho 2 người"));
        assertTrue(BookingIntent.permitsConfirmation("Đặt cho tôi 2 vé Kayak buổi sáng"));
        assertTrue(BookingIntent.permitsConfirmation("Đặt hộ mình suất 08:00 ngày 31/12/2026"));
        assertTrue(BookingIntent.permitsConfirmation("Giữ chỗ giúp tôi ca 05:00"));
        assertTrue(BookingIntent.permitsConfirmation("Tôi muốn đặt tour lặn san hô cho 4 người"));
        assertTrue(BookingIntent.permitsConfirmation("Đặt dịch vụ Chèo SUP ngày 31/12/2026 cho 2 người"));
        assertTrue(BookingIntent.permitsConfirmation("Please book this SUP session for 2 guests"));
        assertTrue(BookingIntent.permitsConfirmation("Book this for me tomorrow at 05:00"));
    }

    @Test
    void rejectsDiscoveryNegatedAndPolicyQuestions() {
        assertFalse(BookingIntent.permitsConfirmation(
                "Gợi ý cho tôi vài dịch vụ chèo SUP hoặc kayak ngày 31/12/2026 cho 2 người"));
        assertFalse(BookingIntent.permitsConfirmation("Tôi chưa muốn đặt bây giờ"));
        assertFalse(BookingIntent.permitsConfirmation("Không đặt nữa, chỉ tìm xem thôi"));
        assertFalse(BookingIntent.permitsConfirmation("Cách đặt dịch vụ như thế nào?"));
        assertFalse(BookingIntent.permitsConfirmation("Chính sách hủy và hoàn tiền khi đặt vé thế nào?"));
    }
}
