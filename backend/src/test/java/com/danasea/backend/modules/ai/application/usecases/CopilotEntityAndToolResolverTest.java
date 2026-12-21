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
}
