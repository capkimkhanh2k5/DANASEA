package com.danasea.backend.modules.ai.application.usecases;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class CustomerResponseSanitizerTest {

    @Test
    void stripsInternalFlagsStatusEnumsAndUnrequestedServiceSlotCodes() {
        String raw = """
                Dưới đây là thông tin chi tiết về dịch vụ quý khách muốn đặt:
                - **Dịch vụ:** Chèo SUP Mân Thái – Go N Chill (Mã: `#SRV-CD0C7A8D`)
                - **Ngày:** 31/12/2026
                - **Suất:** 05:00 – 07:00 (Mã suất: `#SLOT-F1252DC7`)

                Suất chèo đang ở mức cảnh báo Thận trọng (YELLOW / CAUTION) do chiều cao sóng đạt 0.58m. Hệ thống tạm thời chưa cấp phép đặt chỗ (`bookingAuthorized: false`).""";

        String sanitized = CustomerResponseSanitizer.sanitize(
                raw,
                "Đặt giúp tôi dịch vụ Chèo SUP Mân Thái – Go N Chill ngày 31/12/2026 suất 05:00 cho 2 người"
        );

        assertThat(sanitized)
                .contains("Chèo SUP Mân Thái – Go N Chill")
                .contains("05:00 – 07:00")
                .contains("mức cảnh báo Thận trọng do chiều cao sóng đạt 0.58m")
                .doesNotContain("bookingAuthorized")
                .doesNotContain("#SRV-CD0C7A8D")
                .doesNotContain("#SLOT-F1252DC7")
                .doesNotContain("YELLOW / CAUTION")
                .doesNotContain("()");
    }

    @Test
    void preservesCustomerOrderCodesReviewUuidCitationsAndUserMentionedCodes() {
        String reviewUuid = "11111111-2222-3333-4444-555555555555";
        String raw = "Đơn #ORD-00010042 (đơn phụ #SUB-00020001, khiếu nại #DISP-77777704, hoàn tiền #REF-00040001) "
                + "và lịch trình #ITIN-11110001 đều giữ nguyên. Không tìm thấy dịch vụ #SRV-00000404. Trích dẫn [" + reviewUuid + "].";

        String sanitized = CustomerResponseSanitizer.sanitize(raw, "Kiểm tra dịch vụ #SRV-00000404 và đơn #ORD-00010042");

        assertThat(sanitized)
                .contains("#ORD-00010042")
                .contains("#SUB-00020001")
                .contains("#DISP-77777704")
                .contains("#REF-00040001")
                .contains("#ITIN-11110001")
                .contains("#SRV-00000404")
                .contains("[" + reviewUuid + "]");
    }
}
