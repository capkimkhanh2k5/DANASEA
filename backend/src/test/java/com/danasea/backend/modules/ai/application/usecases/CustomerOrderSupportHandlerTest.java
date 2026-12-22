package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import java.time.Clock;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.databind.ObjectMapper;

class CustomerOrderSupportHandlerTest {

    private CustomerOrderSupportHandler createHandler() {
        return new CustomerOrderSupportHandler(
                () -> null,
                () -> Clock.system(ZoneId.of("Asia/Ho_Chi_Minh")),
                LocalizedMessageService::standalone,
                new KnowledgeCitationService(),
                Map.of(),
                new ObjectMapper());
    }

    @Test
    void formatsConcreteSharedCheckinWindowAndOrderList() {
        var handler = createHandler();

        String window = handler.formatConcreteSharedCheckinWindow("Ca ghép đoàn 09:00 đến lúc 08:48", SupportedLanguage.VI);
        assertThat(window).contains("09:00").contains("08:30").contains("08:45");

        var listCard = new AssistantArtifact(
                "o1", "ORDER_LIST", "ai_list_orders", "AVAILABLE",
                Map.of("orders", List.of(
                        Map.of("index", 1, "orderCode", "ORD-AAAABBBB", "status", "CONFIRMED", "totalAmount", 500000))),
                List.of(), List.of(), List.of(), false);
        String listText = handler.formatOrderListMessage(listCard, SupportedLanguage.EN);
        assertThat(listText).contains("#ORD-AAAABBBB").contains("CONFIRMED").contains("500");
    }

    @Test
    void formatsCustomerOrderSupportDetailsAndDetectsGuestOrCompoundQueries() {
        var handler = createHandler();
        UUID userId = UUID.randomUUID();
        UUID orderId = UUID.randomUUID();

        assertThat(handler.isGuestOrderInquiry("Xem danh sách đơn hàng của tôi", null, null)).isTrue();
        assertThat(handler.resolvePinnedOrderId(userId, "ORDER", orderId.toString())).isEqualTo(orderId);
        assertThat(handler.isCompoundPaymentQuery(
                "Phương thức thanh toán nào và tìm tour kayak",
                CopilotRequest.normalize("Phương thức thanh toán nào và tìm tour kayak"))).isTrue();

        var supportCard = new AssistantArtifact(
                "s1", "CUSTOMER_SUPPORT", "ai_customer_support", "AVAILABLE",
                Map.of("order", Map.of(
                        "id", orderId.toString(),
                        "orderCode", "ORD-12345678",
                        "status", "CONFIRMED",
                        "paymentStatus", "PAID",
                        "totalAmount", 350000,
                        "items", List.of(Map.of(
                                "id", UUID.randomUUID().toString(),
                                "subOrderCode", "SUB-99990000",
                                "serviceName", "Kayak Sông Hàn",
                                "slotDate", "2026-12-23",
                                "slotStartTime", "08:00:00",
                                "slotEndTime", "10:00:00",
                                "status", "CONFIRMED",
                                "optionType", "SHARED")))),
                List.of(), List.of(), List.of(), false);
        String formatted = handler.formatCustomerSupportMessage(
                supportCard, SupportedLanguage.VI, CopilotRequest.normalize("kiem tra qr va cam ket"));
        assertThat(formatted).contains("#ORD-12345678").contains("Kayak Sông Hàn").contains("08:00–10:00");
    }
}
