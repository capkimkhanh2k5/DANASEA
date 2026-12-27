package com.danasea.backend.modules.ai.application.usecases;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.modules.ai.application.services.AiEntityReferenceResolver;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.application.tools.ToolExecutor;
import com.danasea.backend.modules.report.domain.models.TimeRange;
import com.danasea.backend.shared.util.DisplayCodeFormatter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Resolves single-tool arguments, clarifies missing targets or ambiguous periods, invokes the tool,
 * and formats the deterministic response for {@link RoleCopilotUseCase}.
 */
final class CopilotSingleToolDispatcher {

    private static final Pattern SINGULAR_VENDOR_DEMONSTRATIVE = Pattern.compile(
            "\\b(?:nha cung cap|vendor|doi tac|partner|gian hang|shop)\\s+(?:nay|do|ay)\\b"
                    + "|\\b(?:this|that)\\s+(?:vendor|partner|shop)\\b");
    private static final Pattern LISTING_DEMONSTRATIVE_ONLY = Pattern.compile(
            "\\b(?:dich vu|bai dang|mo ta|listing|service)(?:\\s+(?:dich vu|bai dang))?\\s+(?:nay|do|ay)\\b"
                    + "|\\b(?:this|that)\\s+(?:service|listing|description)\\b");
    private static final Pattern LISTING_AUDIT_ONLY = CopilotRequest.words("thieu|con thieu|kiem tra|check|missing|audit");
    private static final Pattern LISTING_REWRITE_REQUEST = CopilotRequest.words(
            "viet lai|soan|tao mo ta|sua mo ta|cai thien|rewrite|draft|improve my|optimize my|score my");
    private static final Pattern CREATE_RISK_CASE = CopilotRequest.words(
            "tao case|lap case|danh gia moi|tao danh gia|create assessment|create case|run risk");

    private final ObjectMapper mapper;
    private final VendorAiDataPort vendorAiData;
    private final AdminAiDataPort adminAiData;
    private final Map<String, ToolExecutor> vendorToolMap;
    private final Map<String, ToolExecutor> adminToolMap;
    private final CopilotEntityAndToolResolver entityAndToolResolver;
    private final CopilotToolInvocationHelper toolInvocationHelper;
    private final CopilotTurnExecutionEngine turnExecutionEngine;
    private final KnowledgeCitationService knowledgeCitationService;
    private final Supplier<AiEntityReferenceResolver> entityResolverSupplier;

    CopilotSingleToolDispatcher(
            ObjectMapper mapper,
            VendorAiDataPort vendorAiData,
            AdminAiDataPort adminAiData,
            Map<String, ToolExecutor> vendorToolMap,
            Map<String, ToolExecutor> adminToolMap,
            CopilotEntityAndToolResolver entityAndToolResolver,
            CopilotToolInvocationHelper toolInvocationHelper,
            CopilotTurnExecutionEngine turnExecutionEngine,
            KnowledgeCitationService knowledgeCitationService,
            Supplier<AiEntityReferenceResolver> entityResolverSupplier
    ) {
        this.mapper = mapper;
        this.vendorAiData = vendorAiData;
        this.adminAiData = adminAiData;
        this.vendorToolMap = vendorToolMap;
        this.adminToolMap = adminToolMap;
        this.entityAndToolResolver = entityAndToolResolver;
        this.toolInvocationHelper = toolInvocationHelper;
        this.turnExecutionEngine = turnExecutionEngine;
        this.knowledgeCitationService = knowledgeCitationService;
        this.entityResolverSupplier = entityResolverSupplier;
    }

    String dispatch(
            String tool,
            String message,
            String strippedMessage,
            String normalized,
            String intentNormalized,
            boolean admin,
            boolean english,
            UUID vendorId,
            LocalDate today,
            String attachmentType,
            UUID attachmentId,
            UUID messageReference,
            CopilotTurnExecutionEngine.CopilotTurnState priorState,
            ToolExecutionContext context,
            List<Map<String, Object>> artifacts,
            List<String> toolsUsed,
            boolean[] trustedDeterministicGuard
    ) {
        AiEntityReferenceResolver entityResolver = entityResolverSupplier == null ? null : entityResolverSupplier.get();
        var args = mapper.createObjectNode();

        if ("admin_dispute_summarize".equals(tool)) {
            UUID disputeId = "DISPUTE".equalsIgnoreCase(attachmentType) && attachmentId != null
                    ? attachmentId
                    : (messageReference != null ? messageReference : entityAndToolResolver.resolveDisputeId(message, attachmentType, attachmentId));
            if (disputeId == null && entityResolver != null) {
                disputeId = entityResolver.resolveDisputeForAdmin(message).orElse(null);
            }
            if (disputeId == null) {
                if (KnowledgeCitationService.CHECKIN_CONFLICT.matcher(normalized).find()
                        || CopilotEntityAndToolResolver.DISPUTE_SUMMARY.matcher(normalized).find()) {
                    return english
                            ? "Dispute conflict verification methodology (customer 'not served' claim vs vendor 'checked in' claim):\n"
                            + "1. Inspect QR check-in scan logs (HMAC-SHA256 signature), verified scan timestamp, scanning vendor device/account, and valid check-in window.\n"
                            + "2. Cross-check slot operational status, departure manifest, and when the customer filed the complaint.\n"
                            + "3. Collect corroborated evidence from both sides (messages, pier/beach pickup proof). NEVER side with either party or auto-refund without verified evidence. Attach the dispute case or provide its ID to extract the exact timeline."
                            : "Quy trình đối soát mâu thuẫn tranh chấp (khách báo chưa được phục vụ nhưng vendor báo đã check-in):\n"
                            + "1. Đối chiếu log quét mã QR check-in (chữ ký HMAC-SHA256), thời điểm quét check-in thực tế, tài khoản/thiết bị vendor thực hiện và cửa sổ check-in hợp lệ trước giờ khởi hành.\n"
                            + "2. Đối chiếu trạng thái vận hành của ca dịch vụ, danh sách hành khách/nhật ký xuất bến và thời điểm phát sinh khiếu nại.\n"
                            + "3. Thu thập bằng chứng từ cả hai phía (tin nhắn điều phối, hình ảnh/biên nhận điểm đón). Tuyệt đối KHÔNG tự động kết luận nghiêng về một bên hay tự động hoàn tiền khi chưa xác minh đủ bằng chứng. Hãy đính kèm hồ sơ tranh chấp hoặc cung cấp mã để tôi trích xuất timeline chi tiết.";
                }
                return english ? "Which dispute should I review? Attach it or provide its ID."
                        : "Bạn muốn xem hồ sơ tranh chấp nào? Hãy đính kèm hồ sơ hoặc cung cấp mã.";
            }
            args.put("disputeId", disputeId.toString());
        }

        if ("admin_order_risk_assessment".equals(tool)) {
            UUID caseId = ("RISK_CASE".equalsIgnoreCase(attachmentType)
                    || "ASSESSMENT_CASE".equalsIgnoreCase(attachmentType)
                    || "CASE".equalsIgnoreCase(attachmentType)) ? attachmentId : null;
            UUID orderId = "ORDER".equalsIgnoreCase(attachmentType) ? attachmentId : null;
            if (caseId == null && orderId == null && messageReference != null) {
                if (CopilotRequest.matches(CopilotRequest.words("case|ho so"), normalized)) {
                    caseId = messageReference;
                } else {
                    orderId = messageReference;
                }
            }
            if (caseId == null && orderId == null) {
                return english
                        ? "Which order or risk assessment case should I inspect? Attach the order/case or provide its ID so I can show verified observed facts, Velocity 3/5/3 signals, and limitations."
                        : "Bạn muốn xem căn cứ cảnh báo rủi ro của đơn hàng hoặc hồ sơ nào? Hãy đính kèm đơn/hồ sơ hoặc cung cấp mã ID để tôi hiển thị dữ liệu thực tế (observed), tín hiệu Velocity 3/5/3 và giới hạn đánh giá.";
            }
            if (orderId != null) {
                UUID resolvedMasterOrderId = adminAiData.getOrderDetail(orderId)
                        .map(AdminAiDataPort.AdminOrderDetail::masterOrderId)
                        .orElse(orderId);
                args.put("orderId", resolvedMasterOrderId.toString());
            }
            if (caseId != null) args.put("caseId", caseId.toString());
            args.put("createNewAssessment", CopilotRequest.matches(CREATE_RISK_CASE, normalized));
        }

        if ("admin_vendor_diagnostics".equals(tool)) {
            UUID targetVendorId = messageReference != null ? messageReference
                    : "VENDOR".equalsIgnoreCase(attachmentType) ? attachmentId : null;
            if (targetVendorId == null && "admin_vendor_diagnostics".equals(priorState.lastTool())
                    && priorState.lastVendorId() != null
                    && !CopilotRequest.isAllVendors(normalized)
                    && !CopilotRequest.isVendorRanking(normalized)
                    && !CopilotRequest.isVendorStats(normalized)) {
                targetVendorId = priorState.lastVendorId();
            }
            if (targetVendorId != null) args.put("vendorId", targetVendorId.toString());
        }

        if ("vendor_text_assessment".equals(tool) || "admin_text_assessment".equals(tool)) {
            args.put("persist", CopilotRequest.matches(CopilotEntityAndToolResolver.PERSIST_MODERATION, normalized));
            String quoted = entityAndToolResolver.extractQuotedText(message);
            if (!admin && "SERVICE".equalsIgnoreCase(attachmentType) && attachmentId != null) {
                var ownedService = vendorAiData.getService(vendorId, attachmentId);
                if (ownedService.isEmpty()) {
                    return english ? "The attached service is not found in your shop."
                            : "Không tìm thấy dịch vụ đính kèm thuộc gian hàng của bạn.";
                }
                if (quoted != null) {
                    args.put("text", quoted);
                } else if (CopilotRequest.matches(CopilotRequest.words("toi muon them|if i add|co duoc them"), normalized)) {
                    args.put("text", message);
                } else {
                    args.put("serviceId", attachmentId.toString());
                }
            } else {
                args.put("text", quoted != null ? quoted : message);
            }
        }

        if ("vendor_review_reply_draft".equals(tool)) {
            UUID reviewId = messageReference != null ? messageReference
                    : "REVIEW".equalsIgnoreCase(attachmentType) ? attachmentId : null;
            if (reviewId == null) {
                reviewId = entityAndToolResolver.findSingleMatchingReview(vendorId, normalized);
            }
            if (reviewId == null && priorState.lastReviewId() != null) {
                reviewId = priorState.lastReviewId();
            }
            if (reviewId == null) {
                String sop = toolInvocationHelper.attachRelevantSopIfNeeded(
                        "phan hoi danh gia review vendor",
                        false, "vendor_review_reply_draft", context, artifacts, toolsUsed);
                String ask = english ? "Provide the review ID, or open the draft action from that review."
                        : "Hãy cung cấp mã đánh giá hoặc mở nút soạn phản hồi ngay trên đánh giá đó.";
                return knowledgeCitationService.appendSopGuidanceNote(
                        entityAndToolResolver.appendReviewSafetyCompliance(ask, intentNormalized, english), sop, english);
            }
            args.put("reviewId", reviewId.toString());
        }

        if (!admin && "vendor_service_detail".equals(tool)) {
            UUID serviceId = messageReference != null ? messageReference
                    : "SERVICE".equalsIgnoreCase(attachmentType) ? attachmentId : null;
            if (serviceId == null) {
                serviceId = entityAndToolResolver.findMentionedService(vendorId, normalized, message);
            }
            if (serviceId == null && priorState.lastServiceId() != null) {
                serviceId = priorState.lastServiceId();
            }
            if (serviceId == null) {
                var shopServices = vendorAiData.listAllOwnedServices(vendorId);
                if (shopServices == null || shopServices.isEmpty()) {
                    shopServices = vendorAiData.listServices(vendorId);
                }
                if (shopServices.size() == 1) {
                    serviceId = shopServices.getFirst().id();
                } else {
                    return english
                            ? "Which service would you like to inspect? Please attach the service or specify its ID/name."
                            : "Bạn muốn tra cứu chi tiết hoặc giá của dịch vụ nào? Hãy ghim dịch vụ đó hoặc nêu rõ mã/tên dịch vụ trong gian hàng.";
                }
            } else if (messageReference != null && vendorAiData.getServiceDetail(vendorId, serviceId).isEmpty()) {
                String srvDisplay = DisplayCodeFormatter.formatWithHash(serviceId, DisplayCodeFormatter.PREFIX_SERVICE);
                return english
                        ? "Service %s was not found in your shop or is outside your vendor scope.".formatted(srvDisplay)
                        : "Không tìm thấy dịch vụ %s trong gian hàng của bạn hoặc dịch vụ không thuộc phạm vi quản lý của bạn.".formatted(srvDisplay);
            }
            args.put("serviceId", serviceId.toString());
        }

        if (!admin && Set.of("vendor_review_coaching", "vendor_optimize_listing", "vendor_slot_advisor").contains(tool)) {
            UUID serviceId = messageReference != null ? messageReference
                    : "SERVICE".equalsIgnoreCase(attachmentType) ? attachmentId : null;
            if (serviceId == null && normalized.length() > 20) {
                serviceId = entityAndToolResolver.findMentionedService(vendorId, normalized, message);
            }
            if (serviceId == null && priorState.lastServiceId() != null
                    && ("vendor_optimize_listing".equals(tool) || LISTING_DEMONSTRATIVE_ONLY.matcher(intentNormalized).find())) {
                serviceId = priorState.lastServiceId();
            }
            if ("vendor_optimize_listing".equals(tool) && serviceId == null) {
                boolean questionWithoutRewrite = strippedMessage.endsWith("?")
                        && !LISTING_REWRITE_REQUEST.matcher(intentNormalized).find();
                if ((normalized.length() > 20 && LISTING_AUDIT_ONLY.matcher(intentNormalized).find())
                        || LISTING_DEMONSTRATIVE_ONLY.matcher(intentNormalized).find()
                        || questionWithoutRewrite) {
                    return english ? "Attach a service from your shop or provide its service ID/name so I can optimize its actual listing."
                            : "Hãy đính kèm dịch vụ thuộc gian hàng hoặc cung cấp mã/tên dịch vụ (hoặc dán tiêu đề và mô tả bản nháp) để tôi xem đúng nội dung bài đăng.";
                }
                if (normalized.length() > 20) {
                    args.put("title", strippedMessage);
                    args.put("description", strippedMessage);
                }
            }
            if (serviceId != null) args.put("serviceId", serviceId.toString());
        }

        LocalDate slotTargetDate = null;
        if ("vendor_slot_advisor".equals(tool)) {
            var horizon = CopilotEntityAndToolResolver.SLOT_HORIZON.matcher(intentNormalized);
            if (horizon.find()) {
                int days = Integer.parseInt(horizon.group(1));
                if (days < 1 || days > 14) {
                    return english ? "Choose a slot advisory period between 1 and 14 days."
                            : "Hãy chọn khoảng thời gian cố vấn từ 1 đến 14 ngày.";
                }
                args.put("horizonDays", days);
            } else {
                slotTargetDate = CopilotRequest.slotTargetDate(strippedMessage, intentNormalized, today);
                if (slotTargetDate != null) {
                    long delta = ChronoUnit.DAYS.between(today, slotTargetDate);
                    if (delta < 0 || delta > 14) {
                        return english ? "Choose a slot advisory date within the next 14 days."
                                : "Hãy chọn ngày tra cứu ca trong vòng 14 ngày tới.";
                    }
                    args.put("horizonDays", Math.max(1, (int) delta + 1));
                    args.put("targetDate", slotTargetDate.toString());
                } else {
                    args.put("horizonDays", 7);
                }
            }
        }

        TimeRange period = null;
        if (Set.of("admin_revenue_timeseries", "vendor_dashboard_summary",
                "admin_booking_cancellation_breakdown", "admin_vendor_diagnostics").contains(tool)) {
            if (CopilotRequest.hasAmbiguousPeriodReference(message, normalized) && priorState.lastPeriod() == null) {
                return english
                        ? "Which exact month or date range would you like to analyze? Please specify the period (e.g. October 2026 or 2026-10-01 to 2026-10-31)."
                        : "Bạn muốn xem báo cáo cho tháng hoặc khoảng thời gian cụ thể nào? Vui lòng nêu rõ mốc thời gian (ví dụ: tháng 10/2026 hoặc từ 2026-10-01 đến 2026-10-31).";
            }
            if (!CopilotRequest.hasExplicitPeriod(message, normalized) && priorState.lastPeriod() != null) {
                period = priorState.lastPeriod();
            } else {
                try {
                    period = CopilotRequest.revenuePeriod(message, normalized, today);
                } catch (DateTimeException | IllegalArgumentException exception) {
                    return english ? "Please enter a valid reporting period."
                            : "Vui lòng nhập khoảng ngày báo cáo hợp lệ.";
                }
            }
            if ("admin_revenue_timeseries".equals(tool) && CopilotRequest.comparesMonths(normalized)) {
                trustedDeterministicGuard[0] = true;
                return turnExecutionEngine.compareAdminRevenue(today, english, tool, context, artifacts, toolsUsed);
            }
            args.put("from", period.getFrom().toString()).put("to", period.getTo().toString());

            if ("admin_vendor_diagnostics".equals(tool) && !args.has("vendorId")) {
                Integer limit = CopilotRequest.extractTopLimit(normalized);
                boolean isCompare = CopilotRequest.isVendorCompare(normalized);
                List<AdminAiDataPort.VendorDiagnosticItem> allVendors;
                try {
                    allVendors = adminAiData.getVendorDiagnostics(today, today, null);
                } catch (Exception e) {
                    allVendors = List.of();
                }
                List<AdminAiDataPort.VendorDiagnosticItem> matchedVendors = entityAndToolResolver.findMatchingVendors(normalized, allVendors);
                if (isCompare) {
                    if (matchedVendors.size() < 2) {
                        return english
                                ? "Please specify at least two vendor names to compare."
                                : "Vui lòng chỉ định rõ ít nhất hai đối tác cần so sánh doanh thu.";
                    }
                    var arr = args.putArray("vendorIds");
                    for (var v : matchedVendors) {
                        arr.add(v.vendorId().toString());
                    }
                } else if (matchedVendors.size() == 1 && limit == null && !CopilotRequest.isVendorStats(normalized)) {
                    args.put("vendorId", matchedVendors.get(0).vendorId().toString());
                } else if (matchedVendors.size() > 1 && limit == null
                        && !CopilotRequest.isVendorStats(normalized) && !CopilotRequest.isVendorRanking(normalized)) {
                    String names = matchedVendors.stream().map(AdminAiDataPort.VendorDiagnosticItem::businessName).limit(3).toList().toString();
                    return english
                            ? "Multiple matching vendors found: %s. Please specify the exact full name.".formatted(names)
                            : "Tìm thấy nhiều đối tác phù hợp: %s. Vui lòng nhập tên đầy đủ của đối tác.".formatted(names);
                } else if (matchedVendors.isEmpty() && SINGULAR_VENDOR_DEMONSTRATIVE.matcher(intentNormalized).find()
                        && limit == null && !CopilotRequest.isVendorStats(normalized) && !CopilotRequest.isAllVendors(normalized)) {
                    if (priorState.lastVendorId() != null) {
                        args.put("vendorId", priorState.lastVendorId().toString());
                    } else {
                        return english
                                ? "Which vendor would you like to diagnose? Please provide the vendor ID or business name."
                                : "Bạn muốn chẩn đoán nhà cung cấp nào? Vui lòng cung cấp mã đối tác (vendorId) hoặc tên doanh nghiệp cụ thể.";
                    }
                } else if (entityAndToolResolver.isExplicitVendorTargeted(normalized) && matchedVendors.isEmpty() && limit == null
                        && !CopilotRequest.isVendorStats(normalized)
                        && !CopilotRequest.isVendorRanking(normalized)
                        && !CopilotRequest.isAllVendors(normalized)) {
                    String candidate = entityAndToolResolver.extractVendorQueryName(message, normalized);
                    return english
                            ? "Vendor '%s' not found on the system. Please verify the vendor name.".formatted(candidate)
                            : "Không tìm thấy đối tác '%s' trên hệ thống. Vui lòng kiểm tra lại tên đối tác.".formatted(candidate);
                } else if (limit != null) {
                    args.put("limit", limit);
                }
            }
        }

        JsonNode data = toolInvocationHelper.runToolAndCollectArtifact(
                tool, args.toString(), admin ? adminToolMap : vendorToolMap, context, artifacts, toolsUsed);
        if (data == null) {
            if ("admin_order_risk_assessment".equals(tool) && args.hasNonNull("orderId")) {
                try {
                    UUID requestedOrderId = UUID.fromString(args.get("orderId").asText());
                    if (adminAiData.getOrderDetail(requestedOrderId).isEmpty()) {
                        String ordDisplay = DisplayCodeFormatter.formatWithHash(requestedOrderId, DisplayCodeFormatter.PREFIX_ORDER);
                        return english
                                ? "Order %s was not found in the platform database, so no risk assessment can be performed.".formatted(ordDisplay)
                                : "Không tìm thấy đơn hàng %s trên hệ thống nên không thể thực hiện đánh giá rủi ro.".formatted(ordDisplay);
                    }
                } catch (IllegalArgumentException ignored) {}
            }
            return CopilotReportAnswer.unavailable(english);
        }
        if (period != null) {
            artifacts.getLast().put("period", Map.of("from", period.getFrom().toString(), "to", period.getTo().toString()));
        }

        String sopContext = toolInvocationHelper.attachRelevantSopIfNeeded(
                intentNormalized, admin, tool, context, artifacts, toolsUsed);

        return switch (tool) {
            case "vendor_dashboard_summary" -> CopilotReportAnswer.vendorRevenue(data, period, normalized, english);
            case "admin_revenue_timeseries" -> {
                trustedDeterministicGuard[0] = true;
                yield knowledgeCitationService.appendSopGuidanceNote(
                        CopilotReportAnswer.adminRevenue(data, period, normalized, english), sopContext, english);
            }
            case "admin_booking_cancellation_breakdown" -> {
                trustedDeterministicGuard[0] = true;
                yield CopilotReportAnswer.adminCancellations(data, period, normalized, english);
            }
            case "admin_vendor_diagnostics" -> {
                trustedDeterministicGuard[0] = true;
                yield CopilotReportAnswer.adminVendorDiagnostics(data, period, message, normalized, english);
            }
            case "admin_order_risk_assessment" -> {
                trustedDeterministicGuard[0] = true;
                yield knowledgeCitationService.appendSopGuidanceNote(
                        CopilotReportAnswer.adminOrderRiskAssessment(data, english), sopContext, english);
            }
            case "admin_platform_dashboard" -> {
                trustedDeterministicGuard[0] = true;
                yield CopilotReportAnswer.adminPlatformDashboard(data, english);
            }
            case "admin_voucher_budget_summary" -> {
                trustedDeterministicGuard[0] = true;
                yield CopilotReportAnswer.adminVoucherBudget(data, english);
            }
            case "admin_risk_and_support_queue_overview" -> {
                trustedDeterministicGuard[0] = true;
                yield CopilotReportAnswer.adminQueue(data, english);
            }
            case "admin_dispute_summarize" -> {
                trustedDeterministicGuard[0] = true;
                yield knowledgeCitationService.appendSopGuidanceNote(english
                        ? "Dispute evidence summary prepared below (MANUAL_REVIEW_REQUIRED — no refund percentage approved and no refund executed). An administrator must verify both parties' evidence and the applicable policy before deciding."
                        : "Bản tổng hợp bằng chứng tranh chấp ở bên dưới ở trạng thái MANUAL_REVIEW_REQUIRED (chưa duyệt tỷ lệ hoàn và chưa phát lệnh hoàn tiền). Quản trị viên có thẩm quyền phải đối chiếu bằng chứng hai bên và chính sách áp dụng trước khi quyết định.",
                        sopContext, english);
            }
            case "vendor_review_coaching" -> knowledgeCitationService.appendSopGuidanceNote(
                    CopilotReportAnswer.vendorReviewCoaching(data, intentNormalized, english), sopContext, english);
            case "vendor_slot_advisor" -> knowledgeCitationService.appendSopGuidanceNote(
                    CopilotReportAnswer.vendorSlotAdvisor(data, intentNormalized, slotTargetDate, english), sopContext, english);
            case "vendor_service_detail" -> CopilotReportAnswer.vendorServiceDetail(data, english);
            case "vendor_optimize_listing" -> knowledgeCitationService.appendSopGuidanceNote(
                    CopilotReportAnswer.vendorListingOptimization(data, english), sopContext, english);
            case "vendor_text_assessment", "admin_text_assessment" -> {
                if (admin) {
                    trustedDeterministicGuard[0] = true;
                }
                yield CopilotReportAnswer.contentAssessment(data, english);
            }
            case "vendor_review_reply_draft" -> knowledgeCitationService.appendSopGuidanceNote(
                    entityAndToolResolver.formatVendorReviewReplyDraft(data, intentNormalized, english), sopContext, english);
            case "vendor_service_count" -> CopilotReportAnswer.vendorServices(data,
                    CopilotRequest.isPublishedCount(intentNormalized), english);
            default -> english ? "I retrieved the operational data. See the details below."
                    : "Tôi đã tra cứu dữ liệu vận hành. Bạn có thể xem chi tiết bên dưới.";
        };
    }
}
