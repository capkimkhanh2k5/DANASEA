package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;

class CopilotAttachmentDescriberTest {

    @Test
    void formatsAdminVendorRecordAndNotFoundMessage() {
        AdminAiDataPort adminData = mock(AdminAiDataPort.class);
        VendorAiDataPort vendorData = mock(VendorAiDataPort.class);
        UUID vendorId = UUID.randomUUID();
        UUID missingId = UUID.randomUUID();

        when(adminData.getVendorDetail(vendorId)).thenReturn(Optional.of(new AdminAiDataPort.AdminVendorDetail(
                vendorId, "Bien Xanh\nTours", "ACTIVE", "TOP_RATED", new BigDecimal("4.9"), 120, 5)));
        when(adminData.getOrderDetail(missingId)).thenReturn(Optional.empty());

        var describer = new CopilotAttachmentDescriber(adminData, vendorData);

        String formatted = describer.describe(true, null, "VENDOR", vendorId, null);
        assertThat(formatted).startsWith("VENDOR (verified platform record):");
        assertThat(formatted).contains("businessName=Bien Xanh Tours");
        assertThat(formatted).contains("publishedServicesCount=5");

        String missing = describer.describe(true, null, "ORDER", missingId, null);
        assertThat(missing).contains("ORDER " + missingId + " is NOT found in the platform database");
    }

    @Test
    void formatsVendorSlotAndSanitizesNewlinesAndLongStrings() {
        AdminAiDataPort adminData = mock(AdminAiDataPort.class);
        VendorAiDataPort vendorData = mock(VendorAiDataPort.class);
        UUID vendorId = UUID.randomUUID();
        UUID slotId = UUID.randomUUID();

        when(vendorData.getSlotDetail(vendorId, slotId)).thenReturn(Optional.of(new VendorAiDataPort.VendorSlotItem(
                slotId, UUID.randomUUID(), "Chèo SUP\tBình Minh",
                LocalDate.of(2026, 12, 22), LocalTime.of(5, 30), LocalTime.of(7, 30),
                12, 5, "OPEN")));

        var describer = new CopilotAttachmentDescriber(adminData, vendorData);
        String slotDesc = describer.describe(false, vendorId, "SLOT", slotId, null);
        assertThat(slotDesc).startsWith("SLOT (verified, owned by this vendor):");
        assertThat(slotDesc).contains("service=Chèo SUP Bình Minh");
        assertThat(slotDesc).contains("remainingSeats=7");

        assertThat(CopilotAttachmentDescriber.sanitizeFactText("  line1\n\tline2  ", 50))
                .isEqualTo("line1 line2");
        assertThat(CopilotAttachmentDescriber.sanitizeFactText("abcdefghij", 5))
                .isEqualTo("abcde...");
    }
}
