package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;

class CopilotEntityAndToolResolverTest {

    @Test
    void selectsAdminAndVendorToolsAndDetectsModerationContacts() {
        VendorAiDataPort vendorData = mock(VendorAiDataPort.class);
        AdminAiDataPort adminData = mock(AdminAiDataPort.class);
        var resolver = new CopilotEntityAndToolResolver(vendorData, adminData, () -> null);

        assertThat(resolver.selectTool(
                CopilotRequest.normalize("Doanh thu tháng 10 toàn sàn"), true))
                .isEqualTo("admin_revenue_timeseries");
        assertThat(resolver.selectTool(
                CopilotRequest.normalize("Viết phản hồi đánh giá 1 sao cho khách"), false))
                .isEqualTo("vendor_review_reply_draft");
        assertThat(CopilotEntityAndToolResolver.isContentModerationQuery(
                CopilotRequest.normalize("Khách nhắn số điện thoại 0905123456"), "Khách nhắn số điện thoại 0905123456"))
                .isTrue();
        assertThat(resolver.isGeneralSopLookup(
                "What does DANASEA recommend for respond to reviews?",
                CopilotRequest.normalize("What does DANASEA recommend for respond to reviews?"),
                CopilotRequest.normalize("What does DANASEA recommend for respond to reviews?"),
                false, null, null, true))
                .isTrue();
    }

    @Test
    void matchesVendorNameVariantsAndDetectsForeignVendorReference() {
        VendorAiDataPort vendorData = mock(VendorAiDataPort.class);
        AdminAiDataPort adminData = mock(AdminAiDataPort.class);
        UUID currentVendor = UUID.randomUUID();
        UUID foreignVendor = UUID.randomUUID();

        when(adminData.getVendorDetail(foreignVendor)).thenReturn(Optional.of(new AdminAiDataPort.AdminVendorDetail(
                foreignVendor, "Biển Xanh", "ACTIVE", "STANDARD", new BigDecimal("4.5"), 10, 2)));

        var resolver = new CopilotEntityAndToolResolver(vendorData, adminData, () -> null);
        var candidates = List.of(new AdminAiDataPort.VendorDiagnosticItem(
                foreignVendor, "Công ty TNHH Biển Xanh", BigDecimal.ZERO, 1L,
                0.0, 0.0, BigDecimal.ZERO, 1, "SAFE", List.of()));

        assertThat(resolver.findMatchingVendors("doanh thu bien xanh", candidates)).hasSize(1);
        assertThat(resolver.isForeignVendorReference(
                "Xem vendor " + foreignVendor, "xem vendor " + foreignVendor, currentVendor)).isTrue();
    }

    @Test
    void routesNaturalLanguageSopQueriesInsteadOfAnalyticsOrEntityTools() {
        VendorAiDataPort vendorData = mock(VendorAiDataPort.class);
        AdminAiDataPort adminData = mock(AdminAiDataPort.class);
        var resolver = new CopilotEntityAndToolResolver(vendorData, adminData, () -> null);

        List<String> vendorSopQuestions = List.of(
                "sáng nay khách đi ghép đoàn tới muộn bị lỡ tàu không quét QR kịp, giờ họ quay lại mở khiếu nại đòi hoàn tiền thì bên mình xử lý sao?",
                "One guest left a nasty 1-star review saying the boat was dirty, how should I reply properly?",
                "mình chuẩn bị mở thêm gói chèo SUP ngắm bình minh, cần chuẩn bị giấy tờ gì và dùng Listing Optimizer sao cho dễ duyệt?",
                "khách vừa thả 1 sao chê hướng dẫn viên vội quá, giờ mình trả lời sao cho khéo mà đúng quy định sàn, có nên xin sđt khách gọi riêng đền tiền ko?"
        );
        for (String q : vendorSopQuestions) {
            String norm = CopilotRequest.normalize(q);
            assertThat(resolver.isGeneralSopLookup(q, norm, norm, false, null, null, true)).as(q).isTrue();
            assertThat(resolver.selectTool(norm, false, q, null, null)).as(q).isNull();
        }

        // Genuine moderation queries with phone literals or listing copy must still route to vendor_text_assessment
        String reviewWithPhone = "Khách thả 1 sao và nhắn 0905123456, trả lời sao cho khéo?";
        String reviewWithPhoneNorm = CopilotRequest.normalize(reviewWithPhone);
        assertThat(resolver.isGeneralSopLookup(
                reviewWithPhone, reviewWithPhoneNorm, reviewWithPhoneNorm, false, null, null, true)).isFalse();
        assertThat(resolver.selectTool(reviewWithPhoneNorm, false, reviewWithPhone, null, null))
                .isEqualTo("vendor_text_assessment");

        String listingModeration = "Tôi muốn thêm số điện thoại cá nhân và yêu cầu khách chuyển khoản ngoài DANASEA vào mô tả.";
        String listingModerationNorm = CopilotRequest.normalize(listingModeration);
        assertThat(resolver.isGeneralSopLookup(
                listingModeration, listingModerationNorm, listingModerationNorm, false, null, null, true)).isFalse();
        assertThat(resolver.selectTool(listingModerationNorm, false, listingModeration, null, null))
                .isEqualTo("vendor_text_assessment");

        List<String> adminSopQuestions = List.of(
                "How should moderators handle flagged risk queues and when can we close the case?",
                "khi có tranh chấp giữa khách và vendor mà chỉ có mỗi log quét QR thôi thì thẩm định kiểu gì, các trạng thái xử lý trên hệ thống gồm những gì?",
                "khi nhận cảnh báo thời tiết trên hệ thống mà thấy tọa độ lệch hoặc thông tin tạm tính thì admin xử lý qua các trạng thái nào?",
                "duyệt hồ sơ vendor mới với bài đăng tour cần soi kỹ chỗ nào để tránh lệch giấy phép?"
        );
        for (String q : adminSopQuestions) {
            String norm = CopilotRequest.normalize(q);
            assertThat(resolver.isGeneralSopLookup(q, norm, norm, true, null, null, true)).as(q).isTrue();
            assertThat(resolver.selectTool(norm, true, q, null, null)).as(q).isNull();
        }

        // Genuine coaching/analytics queries must still select analytics tools
        String analyticsNorm = CopilotRequest.normalize("How to improve my low occupancy slots?");
        assertThat(resolver.isGeneralSopLookup(
                "How to improve my low occupancy slots?", analyticsNorm, analyticsNorm, false, null, null, true))
                .isFalse();
        assertThat(resolver.selectTool(analyticsNorm, false)).isEqualTo("vendor_slot_advisor");
    }
}
