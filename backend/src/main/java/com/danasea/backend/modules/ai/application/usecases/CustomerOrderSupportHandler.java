package com.danasea.backend.modules.ai.application.usecases;

import java.math.BigDecimal;
import java.text.NumberFormat;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.danasea.backend.modules.ai.application.services.AiEntityReferenceResolver;
import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.application.tools.ToolExecutor;
import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.modules.ai.domain.services.TravelQueryParser;
import com.danasea.backend.modules.dispute.application.services.DisputeWindowService;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Handles customer order reference resolution, compound payment/order intent detection,
 * order detail / order list formatting, dispute window eligibility formatting, and
 * contextual knowledge citations for customer order-support turns.
 */
final class CustomerOrderSupportHandler {

    static final Pattern MY_ORDERS_QUERY = CopilotRequest.words(
            "don hang cua toi|cac don hang|danh sach don|don da dat|xem don hang|tra cuu don hang|"
                    + "my orders|list (?:my )?orders|my bookings|recent orders");

    private static final Pattern DEPARTURE_CLOCK_TIME = Pattern.compile(
            "(?:ca|luc|vao)?\\s*(\\d{1,2})(?:h|:)(\\d{2})?(?!\\d)");
    private static final Pattern WAIVER_OR_QR_CUE = CopilotRequest.words("waiver|cam ket|ky cam ket|\\bqr\\b");
    private static final Pattern HOLD_DEADLINE_CUE = CopilotRequest.words("giu cho|hold|het han|expires|countdown|dong ho");
    private static final Pattern PRIVATE_LATE_CUE = CopilotRequest.words(
            "goi rieng|thue rieng|private|den mu[oe]n|toi mu[oe]n|moi toi|keo dai|ghep doan|late");
    private static final Pattern VOUCHER_TURNAROUND_CUE = CopilotRequest.words("voucher|quay dau|nua chung|turnaround");
    private static final Pattern DISPUTE_FILING_CUE = CopilotRequest.words("khieu nai|dispute|24h|ngay thu");
    private static final Pattern RESCHEDULE_INTENT_CUE = CopilotRequest.words(
            "doi ca|doi ngay|doi lich|doi gio|doi sang|chuyen sang|reschedule|change (?:slot|date|time)");
    private static final Pattern RED_WEATHER_ISSUE_CUE = CopilotRequest.words("mau do|\\bred\\b|thien tai|cap \\d+");
    private static final Pattern COMPOUND_PAYMENT_SECOND_INTENT = CopilotRequest.words(
            "xem|chi tiet|dich vu|service|tour|trai nghiem|hoat dong|tim|goi y|de xuat|"
                    + "dat|don hang|booking|order|chinh sach|policy|danh gia|review");
    private static final Pattern ORDER_INDEX_REF = Pattern.compile(
            "(?:don(?:\\s+hang)?|order)(?:\\s+(?:so|thu|number|#))?\\s*#?(\\d{1,2})\\b",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern ORDER_CONTEXT_KEYWORDS = CopilotRequest.words(
            "don(?:\\s+(?:hang|dat|con|phu))?|ma don|order|sub.?order|booking|hoa don|ve dat");
    private static final Pattern NON_ORDER_ENTITY_CUE = CopilotRequest.words(
            "thoi tiet|weather|du bao|forecast|ca|slot|lich trinh|itinerary|dich vu|service|review|danh gia|so sanh|compare");
    private static final Pattern COMPOUND_INTENT_CONNECTOR = CopilotRequest.words(
            "roi|sau do|dong thoi|va cho biet|va xem|va kiem tra|va so sanh|va tong hop|kem theo|"
                    + "then|and also|and check|and tell|and view|and show|and compare|and summari[sz]e");

    private final Supplier<AiEntityReferenceResolver> entityResolverSupplier;
    private final Supplier<Clock> disputeClockSupplier;
    private final Supplier<LocalizedMessageService> messagesSupplier;
    private final KnowledgeCitationService knowledgeCitationService;
    private final Map<String, ToolExecutor> toolExecutors;
    private final ObjectMapper objectMapper;

    CustomerOrderSupportHandler(
            Supplier<AiEntityReferenceResolver> entityResolverSupplier,
            Supplier<Clock> disputeClockSupplier,
            Supplier<LocalizedMessageService> messagesSupplier,
            KnowledgeCitationService knowledgeCitationService,
            Map<String, ToolExecutor> toolExecutors,
            ObjectMapper objectMapper
    ) {
        this.entityResolverSupplier = entityResolverSupplier == null ? () -> null : entityResolverSupplier;
        this.disputeClockSupplier = disputeClockSupplier == null
                ? () -> Clock.system(ZoneId.of("Asia/Ho_Chi_Minh")) : disputeClockSupplier;
        this.messagesSupplier = () -> {
            LocalizedMessageService resolved = messagesSupplier == null ? null : messagesSupplier.get();
            return resolved == null ? LocalizedMessageService.standalone() : resolved;
        };
        this.knowledgeCitationService = knowledgeCitationService;
        this.toolExecutors = toolExecutors;
        this.objectMapper = objectMapper;
    }

    UUID resolvePinnedOrderId(UUID userId, String contextType, String contextId) {
        if (contextType == null || contextId == null || contextId.isBlank()) {
            return null;
        }
        String normalizedType = contextType.trim().toUpperCase(Locale.ROOT);
        if (!Set.of("ORDER", "SUB_ORDER").contains(normalizedType)) {
            return null;
        }
        AiEntityReferenceResolver entityResolver = entityResolverSupplier.get();
        if (entityResolver != null && userId != null) {
            return entityResolver.resolveOrderForCustomer(userId, contextId)
                    .map(AiEntityReferenceResolver.ResolvedOrder::masterOrderId)
                    .orElse(null);
        }
        try {
            return UUID.fromString(contextId.trim());
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    boolean isGuestOrderInquiry(String message, String contextType, String contextId) {
        if (contextType != null && Set.of("ORDER", "SUB_ORDER").contains(contextType.trim().toUpperCase(Locale.ROOT))
                && contextId != null && !contextId.isBlank()) {
            return true;
        }
        String norm = CopilotRequest.normalize(message);
        if (MY_ORDERS_QUERY.matcher(norm).find()) {
            return true;
        }
        AiEntityReferenceResolver entityResolver = entityResolverSupplier.get();
        if (entityResolver != null) {
            if (!entityResolver.extractCodes(message, Set.of("ORD", "SUB", "DNS")).isEmpty()) {
                return true;
            }
            return !entityResolver.extractUuids(message).isEmpty() && ORDER_CONTEXT_KEYWORDS.matcher(norm).find();
        }
        return false;
    }

    UUID resolveCustomerOrderFromTurn(
            UUID userId, String rawMessage, String normalizedQuery, UUID pinnedOrderId, ObjectNode state) {
        if (pinnedOrderId != null) {
            return pinnedOrderId;
        }
        AiEntityReferenceResolver entityResolver = entityResolverSupplier.get();
        if (userId != null && entityResolver != null) {
            var resolved = entityResolver.resolveOrderForCustomer(userId, rawMessage);
            if (resolved.isPresent()) {
                return resolved.get().masterOrderId();
            }
        }
        if (state != null && state.path("displayedOrders").isArray() && rawMessage != null) {
            Matcher idxMatch = ORDER_INDEX_REF.matcher(normalizedQuery);
            if (idxMatch.find()) {
                int targetIdx = Integer.parseInt(idxMatch.group(1));
                for (JsonNode entry : state.path("displayedOrders")) {
                    if (entry.path("index").asInt(-1) == targetIdx && entry.hasNonNull("id")) {
                        try {
                            return UUID.fromString(entry.get("id").asText());
                        } catch (IllegalArgumentException ignored) { }
                    }
                }
            }
        }
        UUID rawUuid = PolicyChatAnswer.reference(rawMessage);
        if (rawUuid != null && isExplicitUnresolvedOrderContext(rawUuid, normalizedQuery)) {
            return rawUuid;
        }
        return null;
    }

    boolean hasExplicitUnresolvedOrderRef(String rawMessage, String normalizedQuery) {
        AiEntityReferenceResolver entityResolver = entityResolverSupplier.get();
        if (entityResolver != null && !entityResolver.extractCodes(rawMessage, Set.of("ORD", "SUB", "DNS")).isEmpty()) {
            return true;
        }
        UUID rawUuid = PolicyChatAnswer.reference(rawMessage);
        return rawUuid != null && isExplicitUnresolvedOrderContext(rawUuid, normalizedQuery);
    }

    boolean isExplicitUnresolvedOrderContext(UUID rawUuid, String normalizedQuery) {
        if (rawUuid == null || normalizedQuery == null || normalizedQuery.isBlank()) {
            return false;
        }
        if (NON_ORDER_ENTITY_CUE.matcher(normalizedQuery).find()) {
            return false;
        }
        AiEntityReferenceResolver entityResolver = entityResolverSupplier.get();
        if (entityResolver != null && entityResolver.isKnownNonOrderUuid(rawUuid)) {
            return false;
        }
        return ORDER_CONTEXT_KEYWORDS.matcher(normalizedQuery).find();
    }

    boolean isCompoundPaymentQuery(String rawMessage, String normalizedQuery) {
        if (PolicyChatAnswer.reference(rawMessage) != null) {
            return true;
        }
        AiEntityReferenceResolver entityResolver = entityResolverSupplier.get();
        if (entityResolver != null && !entityResolver.extractCodes(rawMessage, Set.of("SRV", "SVC", "SLOT", "ORD", "SUB")).isEmpty()) {
            return true;
        }
        if (ChatUseCase.OTHER_TRAVEL_INTENT.matcher(normalizedQuery).find()
                || MY_ORDERS_QUERY.matcher(normalizedQuery).find()
                || CustomerResponseGuardrail.POLICY_CLAIM.matcher(normalizedQuery).find()) {
            return true;
        }
        if (!TravelQueryParser.includedActivities(rawMessage).isEmpty()
                || TravelQueryParser.budget(rawMessage) != null
                || TravelQueryParser.date(rawMessage) != null) {
            return true;
        }
        return COMPOUND_INTENT_CONNECTOR.matcher(normalizedQuery).find()
                && COMPOUND_PAYMENT_SECOND_INTENT.matcher(normalizedQuery).find();
    }

    String formatCustomerSupportMessage(AssistantArtifact card, SupportedLanguage language) {
        return formatCustomerSupportMessage(card, language, "");
    }

    String formatCustomerSupportMessage(AssistantArtifact card, SupportedLanguage language, String normalizedQuery) {
        LocalizedMessageService messages = messagesSupplier.get();
        boolean isEn = language == SupportedLanguage.EN;
        String q = normalizedQuery == null ? "" : normalizedQuery;
        Object orderObj = card.facts().get("order");
        if (!(orderObj instanceof Map<?, ?> order)) {
            if (card.facts().get("cancellationPreview") instanceof Map<?, ?> preview && preview.get("refundAmount") instanceof Number amt) {
                String amountStr = NumberFormat.getNumberInstance(language.locale()).format(amt);
                return messages.get("ai.policy.verified_facts", language) + " (" + amountStr + (isEn ? " VND)" : " ₫)");
            }
            return messages.get("ai.policy.verified_facts", language);
        }
        String code = order.get("orderCode") instanceof String c && !c.isBlank() ? "#" + c : "#" + order.get("id");
        String status = String.valueOf(order.get("status"));
        String payment = String.valueOf(order.get("paymentStatus"));
        NumberFormat fmt = NumberFormat.getNumberInstance(language.locale());
        String total = order.get("totalAmount") instanceof Number n
                ? fmt.format(n) + (isEn ? " VND" : " ₫") : "-";
        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("ai.order.detail_verified", language)).append("\n");
        sb.append(isEn
                ? String.format("- **Order**: %s | **Status**: %s | **Payment**: %s | **Total**: %s", code, status, payment, total)
                : String.format("- **Mã đơn**: %s | **Trạng thái**: %s | **Thanh toán**: %s | **Tổng tiền**: %s", code, status, payment, total));
        List<?> itemsList = order.get("items") instanceof List<?> rawItems ? rawItems : List.of();
        for (Object itemObj : itemsList) {
            if (!(itemObj instanceof Map<?, ?> item)) continue;
            String subCode = item.get("subOrderCode") instanceof String sc && !sc.isBlank() ? "#" + sc : "";
            String svc = item.get("serviceName") instanceof String sn && !sn.isBlank() ? sn : (isEn ? "Service" : "Dịch vụ");
            String slotDate = formatSlotDatePart(item.get("slotDate"), isEn);
            String slotStart = formatSlotTimePart(item.get("slotStartTime"));
            String slotEnd = formatSlotTimePart(item.get("slotEndTime"));
            String slotInfo = slotDate;
            if (!slotStart.isBlank()) {
                String range = slotEnd.isBlank() ? slotStart : slotStart + "–" + slotEnd;
                slotInfo = slotInfo.isBlank() ? range : slotInfo + " " + range;
            }
            sb.append("\n  • ").append(subCode.isBlank() ? "" : subCode + " — ").append(svc);
            if (!slotInfo.isBlank()) sb.append(" (").append(slotInfo).append(")");
            sb.append(" [").append(item.get("status")).append("]");
            if (item.get("optionType") instanceof String ot && !ot.isBlank()) {
                sb.append(" · ").append(ot);
            }
        }
        appendIntentDetails(sb, order, itemsList, card.facts(), fmt, isEn, q);
        return sb.toString();
    }

    void attachOrderIntentCitations(
            List<AssistantArtifact> cards, UUID conversationId, SupportedLanguage language, UUID userId, String q) {
        if (q == null || q.isBlank()) return;
        if (WAIVER_OR_QR_CUE.matcher(q).find()) {
            cards.addAll(citeCustomerSection(conversationId, language, userId, "customer-booking-check-in", "group-and-waiver"));
            cards.addAll(citeCustomerSection(conversationId, language, userId, "customer-booking-check-in", "payment-and-qr"));
        }
        if (HOLD_DEADLINE_CUE.matcher(q).find()) {
            cards.addAll(citeCustomerSection(conversationId, language, userId, "customer-booking-check-in", "select-and-hold"));
        }
        if (PRIVATE_LATE_CUE.matcher(q).find()) {
            cards.addAll(citeCustomerSection(conversationId, language, userId, "customer-booking-check-in", "shared-and-private"));
        }
        if (VOUCHER_TURNAROUND_CUE.matcher(q).find()) {
            cards.addAll(citeCustomerSection(conversationId, language, userId, "customer-refund-support", "weather-and-operator-changes"));
        }
        if (PolicyChatAnswer.isRefundProgressInquiry(q)) {
            cards.addAll(citeCustomerSection(conversationId, language, userId, "customer-refund-support", "dispute-and-refund-status"));
        } else if (PolicyChatAnswer.isCancelSimulationInquiry(q) || q.contains("hoan") || q.contains("refund")) {
            cards.addAll(citeCustomerSection(conversationId, language, userId, "customer-refund-support", "cancellation-preview"));
        }
        if (DISPUTE_FILING_CUE.matcher(q).find()) {
            cards.addAll(citeCustomerSection(conversationId, language, userId, "customer-refund-support", "dispute-and-refund-status"));
        }
        if (RESCHEDULE_INTENT_CUE.matcher(q).find()) {
            cards.addAll(citeCustomerSection(conversationId, language, userId, "customer-refund-support", "reschedule-request"));
        }
        if (RED_WEATHER_ISSUE_CUE.matcher(q).find()) {
            cards.addAll(citeCustomerSection(conversationId, language, userId, "customer-weather", "official-bulletins"));
            cards.addAll(citeCustomerSection(conversationId, language, userId, "customer-weather", "assessment-colours"));
            cards.addAll(citeCustomerSection(conversationId, language, userId, "customer-refund-support", "weather-and-operator-changes"));
        }
    }

    String formatConcreteSharedCheckinWindow(String rawMessage, SupportedLanguage language) {
        if (rawMessage == null || rawMessage.isBlank()) return "";
        Matcher m = DEPARTURE_CLOCK_TIME.matcher(CopilotRequest.normalize(rawMessage));
        if (!m.find()) return "";
        try {
            int hour = Integer.parseInt(m.group(1));
            int minute = m.group(2) != null ? Integer.parseInt(m.group(2)) : 0;
            if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return "";
            LocalTime start = LocalTime.of(hour, minute);
            LocalTime standard = start.minusMinutes(30);
            LocalTime cutoff = start.minusMinutes(15);
            String startStr = String.format("%02d:%02d", start.getHour(), start.getMinute());
            String stdStr = String.format("%02d:%02d", standard.getHour(), standard.getMinute());
            String cutStr = String.format("%02d:%02d", cutoff.getHour(), cutoff.getMinute());
            return language == SupportedLanguage.EN
                    ? String.format("For the %s shared departure: standard check-in arrival is %s and final cutoff is %s (arrivals after %s cannot pass the standard cutoff).",
                            startStr, stdStr, cutStr, cutStr)
                    : String.format("Đối với ca ghép đoàn %s: mốc có mặt chuẩn là %s và mốc chót của cửa sổ check-in là %s (đến sau %s đã qua hạn chót nên hệ thống không chấp nhận check-in tự động).",
                            startStr, stdStr, cutStr, cutStr);
        } catch (RuntimeException ex) {
            return "";
        }
    }

    String formatOrderListMessage(AssistantArtifact card, SupportedLanguage language) {
        LocalizedMessageService messages = messagesSupplier.get();
        boolean isEn = language == SupportedLanguage.EN;
        if (!(card.facts().get("orders") instanceof List<?> orders) || orders.isEmpty()) {
            return messages.get("ai.order.list_empty", language);
        }
        NumberFormat fmt = NumberFormat.getNumberInstance(language.locale());
        StringBuilder sb = new StringBuilder(messages.get("ai.order.list_available", language));
        for (int i = 0; i < orders.size(); i++) {
            if (!(orders.get(i) instanceof Map<?, ?> o)) continue;
            int idx = o.get("index") instanceof Number n ? n.intValue() : i + 1;
            String code = o.get("orderCode") instanceof String c && !c.isBlank() ? "#" + c : String.valueOf(o.get("id"));
            String total = o.get("totalAmount") instanceof Number n ? fmt.format(n) + (isEn ? " VND" : " ₫") : "-";
            sb.append("\n").append(idx).append(". **").append(code).append("** — ")
                    .append(o.get("status")).append(" (").append(total).append(")");
        }
        return sb.toString();
    }

    private List<AssistantArtifact> citeCustomerSection(
            UUID conversationId, SupportedLanguage language, UUID userId, String documentId, String sectionId) {
        if (!(toolExecutors.get(SearchKnowledgeTool.NAME) instanceof SearchKnowledgeTool search)) {
            return List.of();
        }
        KnowledgeAccessScope scope = KnowledgeAccessScope.fromSecurityContext();
        if (scope.role() == KnowledgeAccessScope.Role.GUEST && userId != null) {
            scope = KnowledgeAccessScope.customer(userId);
        }
        ToolExecutionContext context = new ToolExecutionContext(language, conversationId, userId, scope);
        return knowledgeCitationService.citeCustomerSection(
                search, objectMapper, context, conversationId, documentId, sectionId);
    }

    private void appendIntentDetails(
            StringBuilder sb, Map<?, ?> order, List<?> itemsList, Map<String, Object> facts,
            NumberFormat fmt, boolean isEn, String q) {
        if (WAIVER_OR_QR_CUE.matcher(q).find()) {
            appendWaiverAndQrDetails(sb, itemsList, isEn);
        }
        if (HOLD_DEADLINE_CUE.matcher(q).find()) {
            appendHoldDeadlineDetails(sb, order, isEn);
        }
        if (PRIVATE_LATE_CUE.matcher(q).find()) {
            sb.append("\n\n").append(isEn
                    ? "Package timing: For PRIVATE options, late arrival does NOT shift or extend the end time — remaining time still ends at the booked slot end time, subject to slot eligibility and operator confirmation (shared cutoff rules do not convert a private slot into a shared extension)."
                    : "Quy định gói thuê & đến muộn: Với gói PRIVATE (thuê riêng), thời lượng sử dụng còn lại vẫn kết thúc đúng giờ kết thúc ca đã đặt (không tự động kéo dài bù giờ), phụ thuộc trạng thái đủ điều kiện của ca và xác nhận vận hành.");
        }
        if (VOUCHER_TURNAROUND_CUE.matcher(q).find()) {
            sb.append("\n\n").append(isEn
                    ? "No 12-month voucher or fixed partial-refund guarantee is verified here, and chat cannot issue vouchers. Submit a support request (`CONTACT_SUPPORT`) citing the disrupted/partially used item and on-site notices for review."
                    : "Hệ thống chưa xác nhận quyền lợi voucher 12 tháng hay mức hoàn cố định từ nguồn cũ và trợ lý không thể cấp voucher qua chat. Hãy gửi yêu cầu hỗ trợ (`CONTACT_SUPPORT`) kèm chi tiết hạng mục bị ảnh hưởng để được xử lý theo thực tế.");
        }
        appendRefundStatusDetails(sb, facts, fmt, isEn, q);
        if (DISPUTE_FILING_CUE.matcher(q).find()) {
            appendDisputeEligibilityDetails(sb, order, itemsList, isEn);
        }
        if (RESCHEDULE_INTENT_CUE.matcher(q).find()) {
            sb.append("\n\n").append(isEn
                    ? "Rescheduling: Sending a reschedule request (`REQUEST_CHANGE_WITH_CONFIRMATION`) and updating/holding the slot are two separate steps requiring operator/human approval — nothing is changed or held automatically."
                    : "Đổi lịch / đổi ca: Việc gửi yêu cầu đổi lịch (`REQUEST_CHANGE_WITH_CONFIRMATION`) và xác nhận đổi sang ca mới là hai bước tách biệt cần kiểm tra và phê duyệt — hệ thống không tự động giữ chỗ hay đổi ca qua chat.");
        }
        if (RED_WEATHER_ISSUE_CUE.matcher(q).find()) {
            appendRedWeatherNoticeDetails(sb, itemsList, isEn);
        }
        appendCancellationPreviewDetails(sb, itemsList, facts, fmt, isEn);
    }

    private void appendWaiverAndQrDetails(StringBuilder sb, List<?> itemsList, boolean isEn) {
        sb.append("\n\n").append(isEn
                ? "Safety waiver & QR check-in: A chat message cannot sign a waiver. Open each sub-order/item in your account to accept any pending safety waiver before checkout/departure. "
                  + "QR ticket sharing depends on option/item rules: each separate sub-order has its own QR ticket in the booking account — SHARED items apply per guest/ticket quantity on that item, while PRIVATE packages apply to that private party only (separate items cannot automatically share one QR):"
                : "Cam kết an toàn & mã QR: Tin nhắn trong chat không thay thế bước ký cam kết. Hãy mở từng hạng mục trong đơn để xác nhận cam kết an toàn còn thiếu trước khi thanh toán/khởi hành. "
                  + "Quy tắc dùng chung mã QR phụ thuộc từng hạng mục/gói: mỗi đơn con có mã QR riêng trong tài khoản đặt đơn — gói SHARED (ghép) gắn theo số lượng vé của đúng mục đó, còn gói PRIVATE (thuê riêng) áp dụng cho nhóm thuê riêng (không tự động dùng chéo QR của một mục cho hạng mục khác):");
        for (Object itemObj : itemsList) {
            if (!(itemObj instanceof Map<?, ?> item)) continue;
            String subCode = item.get("subOrderCode") instanceof String sc && !sc.isBlank() ? "#" + sc : String.valueOf(item.get("id"));
            Boolean req = item.get("waiverRequired") instanceof Boolean b ? b : null;
            Boolean acc = item.get("waiverAccepted") instanceof Boolean b ? b : null;
            String optType = item.get("optionType") instanceof String ot && !ot.isBlank() ? " [" + ot + "]" : "";
            String state = Boolean.TRUE.equals(req)
                    ? (Boolean.TRUE.equals(acc) ? (isEn ? "waiver signed" : "đã ký cam kết") : (isEn ? "waiver MISSING" : "CHƯA ký cam kết"))
                    : (Boolean.FALSE.equals(acc) ? (isEn ? "waiver pending" : "chờ xác nhận cam kết") : (isEn ? "check item details" : "xem trong chi tiết mục"));
            sb.append("\n  - ").append(subCode).append(optType).append(": ").append(state);
        }
    }

    private void appendHoldDeadlineDetails(StringBuilder sb, Map<?, ?> order, boolean isEn) {
        String holdText = formatDeadlineVietnam(order.get("holdExpiresAt"));
        String paymentText = formatDeadlineVietnam(order.get("paymentDeadline"));
        if (!holdText.isBlank() || !paymentText.isBlank()) {
            StringBuilder holdMsg = new StringBuilder("\n\n");
            if (!holdText.isBlank()) {
                holdMsg.append(isEn
                        ? "Booking hold expiration (`holdExpiresAt` / `expiresAt`): " + holdText + ". "
                        : "Thời hạn giữ chỗ hiện tại của booking (`holdExpiresAt` / `expiresAt`): " + holdText + ". ");
            }
            if (!paymentText.isBlank()) {
                holdMsg.append(isEn
                        ? "Order payment cutoff (`paymentDeadline`): " + paymentText + ". "
                        : "Hạn thanh toán đơn hàng (`paymentDeadline`): " + paymentText + ". ");
            }
            holdMsg.append(isEn
                    ? "Follow the live timer shown on your exact booking/order rather than generic examples; chat cannot create or extend a hold."
                    : "Luôn bám theo đồng hồ đếm ngược trên đúng booking/đơn hàng này (trợ lý chat không thể tạo hoặc gia hạn giữ chỗ).");
            sb.append(holdMsg);
        }
    }

    private void appendRefundStatusDetails(
            StringBuilder sb, Map<String, Object> facts, NumberFormat fmt, boolean isEn, String q) {
        Object refundsObj = facts.get("refunds");
        boolean hasRefundRecords = refundsObj instanceof List<?> rList && !rList.isEmpty();
        boolean refundStatusTurn = PolicyChatAnswer.isRefundProgressInquiry(q)
                || (!PolicyChatAnswer.isCancelSimulationInquiry(q) && hasRefundRecords
                        && CopilotRequest.words("hoan|refund|tien|money|bank|status|trang thai").matcher(q).find());
        if (!refundStatusTurn) {
            return;
        }
        sb.append("\n\n").append(isEn
                ? "Refund request progress & bank crediting: Submitting a refund request, gateway processing, and bank settlement are separate steps (chat cannot promise a bank arrival date or issue refunds)."
                : "Tiến độ hoàn tiền & ghi có ngân hàng: Yêu cầu hoàn tiền, xử lý qua cổng thanh toán và thời gian ngân hàng ghi có là các bước tách biệt (trợ lý không cam kết ngày tiền về và không tự phát lệnh hoàn).");
        if (refundsObj instanceof List<?> refunds && !refunds.isEmpty()) {
            for (Object rObj : refunds) {
                if (!(rObj instanceof Map<?, ?> r)) continue;
                String amt = r.get("amount") instanceof Number n ? fmt.format(n) + (isEn ? " VND" : " ₫") : "-";
                sb.append("\n  - ").append(r.get("refundCode")).append(" | status=").append(r.get("status"))
                        .append(" | amount=").append(amt).append(" | reason=").append(r.get("reason"));
            }
        } else {
            sb.append(" ").append(isEn
                    ? "No completed gateway credit record is present on this order yet; use `CONTACT_SUPPORT` to trace with the gateway."
                    : "Hiện chưa có bản ghi hoàn tiền đã ghi có hoàn tất trên đơn này; bạn có thể dùng kênh hỗ trợ (`CONTACT_SUPPORT`) để tra soát.");
        }
    }

    private void appendDisputeEligibilityDetails(
            StringBuilder sb, Map<?, ?> order, List<?> itemsList, boolean isEn) {
        Clock disputeClock = disputeClockSupplier.get();
        int windowDays = DisputeWindowService.filingWindowDays();
        LocalDateTime nowVn = LocalDateTime.now(disputeClock);
        ZoneId zoneVn = disputeClock.getZone();
        OffsetDateTime orderCreatedAt = parseOffsetDateTime(order.get("createdAt"));
        sb.append("\n\n").append(isEn
                ? "In-app dispute submission window is " + windowDays + " days in backend rules (aligned with dispute API: CHECKED_IN/NO_SHOW may file before departure; CONFIRMED/COMPLETED require departure start and stay within " + windowDays + " days). If in-app filing is unavailable, use `CONTACT_SUPPORT`:"
                : "Cửa sổ kỹ thuật gửi khiếu nại trên ứng dụng là " + windowDays + " ngày theo đúng quy tắc API khiếu nại (`CHECKED_IN`/`NO_SHOW` được mở cả trước giờ khởi hành; `CONFIRMED`/`COMPLETED` cần đã qua thời điểm bắt đầu ca và trong hạn " + windowDays + " ngày). Nếu gửi trực tiếp không khả dụng, bạn có thể dùng kênh hỗ trợ (`CONTACT_SUPPORT`):");
        for (Object itemObj : itemsList) {
            if (!(itemObj instanceof Map<?, ?> item)) continue;
            String subCode = item.get("subOrderCode") instanceof String sc && !sc.isBlank() ? "#" + sc : String.valueOf(item.get("id"));
            String rawStatus = item.get("status") == null ? "UNKNOWN" : String.valueOf(item.get("status"));
            SubOrderStatus parsedStatus = parseSubOrderStatus(rawStatus);
            LocalDate slotDate = parseSlotLocalDate(item.get("slotDate"));
            LocalTime slotStart = parseSlotLocalTime(item.get("slotStartTime"));
            String eligibilityLabel;
            if (parsedStatus == null) {
                eligibilityLabel = isEn
                        ? "status=" + rawStatus + " (check item eligibility details)"
                        : "trạng thái=" + rawStatus + " (kiểm tra điều kiện hạng mục)";
            } else {
                DisputeWindowService.DisputeEligibility eligibility = DisputeWindowService.evaluateEligibility(
                        parsedStatus, slotDate, slotStart, orderCreatedAt, nowVn, zoneVn);
                long daysSince = eligibility.daysSinceExperience();
                switch (eligibility.code()) {
                    case ELIGIBLE -> {
                        boolean earlyCheckedInOrNoShow = (parsedStatus == SubOrderStatus.CHECKED_IN || parsedStatus == SubOrderStatus.NO_SHOW)
                                && ((eligibility.scheduledStart() != null && eligibility.scheduledStart().isAfter(nowVn))
                                        || (slotDate != null && slotDate.isAfter(nowVn.toLocalDate())));
                        if (earlyCheckedInOrNoShow) {
                            eligibilityLabel = isEn
                                    ? "status=" + rawStatus + " — ELIGIBLE in-app right now (CHECKED_IN/NO_SHOW may open a dispute early before scheduled departure "
                                      + (eligibility.scheduledStart() != null ? eligibility.scheduledStart() : slotDate) + ")"
                                    : "trạng thái=" + rawStatus + " — ĐỦ ĐIỀU KIỆN gửi khiếu nại trên app ngay (trạng thái `CHECKED_IN`/`NO_SHOW` được phép gửi sớm trước giờ khởi hành "
                                      + (eligibility.scheduledStart() != null ? eligibility.scheduledStart() : slotDate) + ")";
                        } else {
                            eligibilityLabel = isEn
                                    ? "status=" + rawStatus + ", day +" + daysSince + "/" + windowDays + " — ELIGIBLE within " + windowDays + "-day in-app window"
                                    : "trạng thái=" + rawStatus + ", ngày +" + daysSince + "/" + windowDays + " — ĐỦ ĐIỀU KIỆN gửi trên app (còn trong cửa sổ " + windowDays + " ngày)";
                        }
                    }
                    case NOT_STARTED_YET -> {
                        String startDesc = eligibility.scheduledStart() != null
                                ? eligibility.scheduledStart().toString().replace('T', ' ')
                                : String.valueOf(eligibility.experienceDate());
                        eligibilityLabel = isEn
                                ? "status=" + rawStatus + " — NOT YET ELIGIBLE in-app before scheduled start (" + startDesc + "; only CHECKED_IN/NO_SHOW may file early)"
                                : "trạng thái=" + rawStatus + " — CHƯA TỚI GIỜ MỞ KHIẾU NẠI trên app (phải chờ qua thời điểm bắt đầu ca " + startDesc + "; chỉ CHECKED_IN/NO_SHOW mới được gửi sớm)";
                    }
                    case WINDOW_EXPIRED -> eligibilityLabel = isEn
                            ? "status=" + rawStatus + ", day +" + daysSince + " (> " + windowDays + "d) — EXPIRED in-app window; use CONTACT_SUPPORT"
                            : "trạng thái=" + rawStatus + ", ngày +" + daysSince + " (> " + windowDays + " ngày) — đã hết cửa sổ gửi trực tiếp trên app; hãy dùng CONTACT_SUPPORT";
                    case INVALID_STATUS -> eligibilityLabel = isEn
                            ? "status=" + rawStatus + " — NOT ELIGIBLE for in-app dispute (only COMPLETED/CONFIRMED/CHECKED_IN/NO_SHOW allowed); use CONTACT_SUPPORT"
                            : "trạng thái=" + rawStatus + " — KHÔNG ĐỦ TRẠNG THÁI mở khiếu nại trực tiếp (chỉ áp dụng cho COMPLETED/CONFIRMED/CHECKED_IN/NO_SHOW); hãy dùng CONTACT_SUPPORT";
                    default -> eligibilityLabel = "status=" + rawStatus;
                }
            }
            sb.append("\n  - ").append(subCode).append(": ").append(eligibilityLabel);
        }
    }

    private void appendRedWeatherNoticeDetails(StringBuilder sb, List<?> itemsList, boolean isEn) {
        sb.append("\n\n").append(isEn
                ? "Weather assessment vs. official bulletin: DANASEA RED alert indicates high operational risk and does NOT directly convert to meteorological disaster level 4; refunds depend on actual disruption/policy rules, not automatic approval from chat. Check live slot status and official port/operator notices:"
                : "Màu cảnh báo vs. cấp thiên tai: Màu ĐỎ (RED) trên DANASEA là đánh giá rủi ro dịch vụ, KHÔNG quy đổi trực tiếp sang cấp độ rủi ro thiên tai cấp 4; việc hủy hay hoàn tiền phụ thuộc trạng thái xử lý ca thực tế và thông báo chính thức của vận hành/cảng vụ chứ không tự động hoàn qua chat:");
        for (Object itemObj : itemsList) {
            if (!(itemObj instanceof Map<?, ?> item)) continue;
            String subCode = item.get("subOrderCode") instanceof String sc && !sc.isBlank() ? "#" + sc : String.valueOf(item.get("id"));
            String itemStatus = item.get("status") == null ? "UNKNOWN" : String.valueOf(item.get("status"));
            String statusNote = "CANCELLED".equalsIgnoreCase(itemStatus)
                    ? (isEn ? "CANCELLED (check refund record & operator notice)" : "ĐÃ HỦY (kiểm tra hồ sơ hoàn tiền & thông báo vận hành)")
                    : (isEn ? itemStatus + " (not yet cancelled by weather job/operator — verify live departure alert)" : itemStatus + " (chưa chuyển hủy tự động — kiểm tra trạng thái ca & lệnh đóng vùng thực tế)");
            sb.append("\n  - ").append(subCode).append(": ").append(statusNote);
        }
    }

    private void appendCancellationPreviewDetails(
            StringBuilder sb, List<?> itemsList, Map<String, Object> facts, NumberFormat fmt, boolean isEn) {
        if (facts.get("cancellationPreview") instanceof Map<?, ?> preview && preview.get("refundAmount") instanceof Number refund) {
            String refundStr = fmt.format(refund) + (isEn ? " VND" : " ₫");
            String pctStr = preview.get("refundPercentage") instanceof Number p
                    ? " (" + new BigDecimal(p.toString()).stripTrailingZeros().toPlainString() + "%)" : "";
            sb.append("\n\n").append(isEn
                    ? "Estimated cancellation refund: " + refundStr + pctStr + " (read-only preview, no cancellation or refund executed)."
                    : "Dự kiến hoàn hủy: " + refundStr + pctStr + " (chỉ xem trước, chưa thực hiện hủy/hoàn).");
            if (preview.get("items") instanceof List<?> pItems && !pItems.isEmpty()) {
                for (Object piObj : pItems) {
                    if (!(piObj instanceof Map<?, ?> pi)) continue;
                    String subId = resolvePreviewSubOrderCode(pi, itemsList);
                    String pAmt = pi.get("refundAmount") instanceof Number n ? fmt.format(n) + (isEn ? " VND" : " ₫") : "-";
                    String pPct = pi.get("refundPercentage") instanceof Number n
                            ? new BigDecimal(n.toString()).stripTrailingZeros().toPlainString() + "%" : "-";
                    String policyApplied = pi.get("policyApplied") == null ? (isEn ? "unverified" : "chưa xác minh") : String.valueOf(pi.get("policyApplied"));
                    sb.append("\n  • ").append(subId).append(": ").append(pPct).append(" (").append(pAmt).append(") — ").append(policyApplied);
                }
            }
        }
    }

    private String formatDeadlineVietnam(Object deadlineVal) {
        if (deadlineVal == null) return "";
        try {
            OffsetDateTime dt = deadlineVal instanceof OffsetDateTime o
                    ? o : OffsetDateTime.parse(String.valueOf(deadlineVal).trim());
            var vn = dt.atZoneSameInstant(ZoneId.of("Asia/Ho_Chi_Minh"));
            long mins = Duration.between(OffsetDateTime.now(), dt).toMinutes();
            String formatted = vn.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm (XXX)"));
            return mins >= 0 ? formatted + " (~" + mins + " min / phút remaining)" : formatted;
        } catch (RuntimeException ex) {
            return String.valueOf(deadlineVal).trim();
        }
    }

    private String formatSlotDatePart(Object dateVal, boolean isEn) {
        if (dateVal == null) return "";
        if (dateVal instanceof List<?> parts && parts.size() >= 3) {
            int year = ((Number) parts.get(0)).intValue();
            int month = ((Number) parts.get(1)).intValue();
            int day = ((Number) parts.get(2)).intValue();
            return isEn
                    ? String.format("%04d-%02d-%02d", year, month, day)
                    : String.format("%02d/%02d/%04d", day, month, year);
        }
        String text = String.valueOf(dateVal).trim();
        if (!isEn && text.matches("\\d{4}-\\d{2}-\\d{2}")) {
            String[] p = text.split("-");
            return p[2] + "/" + p[1] + "/" + p[0];
        }
        return text;
    }

    private String formatSlotTimePart(Object timeVal) {
        if (timeVal == null) return "";
        if (timeVal instanceof List<?> parts && parts.size() >= 2) {
            return String.format("%02d:%02d", ((Number) parts.get(0)).intValue(), ((Number) parts.get(1)).intValue());
        }
        String text = String.valueOf(timeVal).trim();
        return text.length() >= 5 && text.charAt(2) == ':' ? text.substring(0, 5) : text;
    }

    private static LocalDate parseSlotLocalDate(Object dateVal) {
        if (dateVal == null) return null;
        if (dateVal instanceof LocalDate ld) return ld;
        if (dateVal instanceof List<?> parts && parts.size() >= 3) {
            try {
                return LocalDate.of(
                        ((Number) parts.get(0)).intValue(),
                        ((Number) parts.get(1)).intValue(),
                        ((Number) parts.get(2)).intValue());
            } catch (RuntimeException ignored) {
                return null;
            }
        }
        try {
            return LocalDate.parse(String.valueOf(dateVal).trim());
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private static LocalTime parseSlotLocalTime(Object timeVal) {
        if (timeVal == null) return null;
        if (timeVal instanceof LocalTime lt) return lt;
        if (timeVal instanceof List<?> parts && parts.size() >= 2) {
            try {
                return LocalTime.of(
                        ((Number) parts.get(0)).intValue(),
                        ((Number) parts.get(1)).intValue());
            } catch (RuntimeException ignored) {
                return null;
            }
        }
        try {
            String raw = String.valueOf(timeVal).trim();
            return raw.length() >= 5 ? LocalTime.parse(raw.substring(0, 5)) : LocalTime.parse(raw);
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private static SubOrderStatus parseSubOrderStatus(Object statusVal) {
        if (statusVal == null) return null;
        try {
            return SubOrderStatus.valueOf(String.valueOf(statusVal).trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    private static OffsetDateTime parseOffsetDateTime(Object val) {
        if (val == null) return null;
        if (val instanceof OffsetDateTime odt) return odt;
        try {
            return OffsetDateTime.parse(String.valueOf(val).trim());
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private static String resolvePreviewSubOrderCode(Map<?, ?> pi, List<?> itemsList) {
        if (pi.get("subOrderCode") instanceof String sc && !sc.isBlank()) {
            return sc.startsWith("#") ? sc : "#" + sc;
        }
        Object targetId = pi.get("subOrderId");
        if (targetId != null && itemsList != null) {
            String targetStr = String.valueOf(targetId);
            for (Object itemObj : itemsList) {
                if (!(itemObj instanceof Map<?, ?> item)) continue;
                if (targetStr.equals(String.valueOf(item.get("id")))
                        && item.get("subOrderCode") instanceof String sc && !sc.isBlank()) {
                    return sc.startsWith("#") ? sc : "#" + sc;
                }
            }
        }
        return targetId == null ? "-" : "#SUB-" + targetId.toString().substring(0, Math.min(8, targetId.toString().length())).toUpperCase();
    }
}
