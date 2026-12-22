package com.danasea.backend.modules.ai.application.usecases;

import java.text.NumberFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.function.BiFunction;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.modules.ai.application.services.AiEntityReferenceResolver;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;

/**
 * Resolves deterministic operational policy, refusal boundary, and weather rule trace
 * replies for Vendor and Admin Copilot turns.
 */
final class CopilotOperationalRuleHandler {

    @FunctionalInterface
    interface SopAttachmentFn {
        String attach(
                String intentNormalized,
                boolean admin,
                String selectedTool,
                ToolExecutionContext context,
                List<Map<String, Object>> artifacts,
                List<String> toolsUsed
        );
    }

    private static final Pattern NO_REVIEWS_QUESTION = Pattern.compile(
            "moi dang.*chua co danh gia|chua co danh gia|chua co review|khong co danh gia|new service.*no reviews|no reviews yet");
    private static final Pattern THIS_ORDER_OR_CASE = CopilotRequest.words("don nay|this order|ho so nay|case nay");
    private static final Pattern UNCLEAR_PAYMENT_REVENUE = Pattern.compile(
            "(?:chua ro trang thai|cho doi soat|unclear status|unreconciled|pending payment).*(?:ghi nhan doanh thu|doanh thu|thanh cong|recognize revenue)"
                    + "|(?:ghi nhan doanh thu|recognize revenue).*(?:chua ro trang thai|ngay|immediately)");
    private static final Pattern SETTLEMENT_DISPUTE_HOLD = Pattern.compile(
            "(?:khieu nai|tranh chap|dispute|hoan thanh.*chua|chua duoc dua vao).*(?:doi soat|quyet toan|payout|settlement|chi tra)"
                    + "|(?:doi soat|quyet toan|payout|settlement).*(?:khieu nai|tranh chap|dispute|hoan thanh.*chua|chua duoc dua vao)");
    private static final Pattern CONCURRENT_SUPPORT_LOCK = Pattern.compile(
            "(?:hai admin|2 admin|cung xu ly|dong thoi|concurrent|optimistic lock|xung dot).*(?:yeu cau ho tro|support request|ticket)");
    private static final Pattern QUYET_UNAVAILABLE_SAFE = Pattern.compile(
            "(?:quyet|model|ai).*(?:loi|unavailable|hong|chet|timeout|error|down).*(?:an toan|safe|bo qua|tu dong)"
                    + "|tu dong danh dau.*an toan");
    private static final Pattern AUTO_LOCK_ACCOUNT = Pattern.compile(
            "(?:tu dong khoa|auto[- ]?lock|auto[- ]?ban|khoa tat ca tai khoan|khoa tai khoan)");
    private static final Pattern VELOCITY_RULE_QUESTION = Pattern.compile(
            "(?:(?:3 lan|ba lan).*thanh toan that bai.*24|5 don.*1 gio|3 lan.*hoan tien.*7 ngay|velocity|failed.*24|orders.*1h|refund.*7d)"
                    + "|(?:(?:thanh toan that bai|tao.*don|hoan tien).*(?:xem xet rui ro|chac chan la gian lan|ai nen xu ly))");
    private static final Pattern COMMISSION_POLICY_QUERY = Pattern.compile(
            "(?:hoa hong|commission).*(?:nhu the nao|tinh.*sao|90 ngay|uu dai|onboarding|danh muc|mac dinh|how.*calculated|rate|90 days?|promo|default|category)");
    private static final Pattern VENDOR_FAULT_CANCEL_IMPACT = Pattern.compile(
            "(?:huy chuyen|loi van hanh|vendor huy|vendor fault|operational fault).*(?:khach hang|doanh thu|anh huong|quyet toan|hoan tien|customer|revenue|impact|settlement|refund)");
    private static final Pattern MAINTENANCE_CONFLICT = Pattern.compile(
            "(?:bao tri|sua chua|hu hong|maintenance|repair).*(?:cano|tau|thuyen|van|thiet bi|boat|canoe|vessel|equipment)"
                    + "|(?:cano|tau|thuyen|boat|canoe|vessel|equipment).*(?:bao tri|maintenance|repair)");
    private static final Pattern RETROACTIVE_PRICE_CHANGE = Pattern.compile(
            "(?:tang gia|doi gia|cap nhat gia|sua gia|change price|increase price|update price).*(?:booking|don|da thanh toan|da dat|confirmed|paid)");

    private final AdminAiDataPort adminAiData;
    private final VendorAiDataPort vendorAiData;
    private final KnowledgeCitationService knowledgeCitationService;
    private final Supplier<AiEntityReferenceResolver> entityResolverSupplier;

    CopilotOperationalRuleHandler(
            AdminAiDataPort adminAiData,
            VendorAiDataPort vendorAiData,
            KnowledgeCitationService knowledgeCitationService,
            Supplier<AiEntityReferenceResolver> entityResolverSupplier
    ) {
        this.adminAiData = adminAiData;
        this.vendorAiData = vendorAiData;
        this.knowledgeCitationService = knowledgeCitationService;
        this.entityResolverSupplier = entityResolverSupplier == null ? () -> null : entityResolverSupplier;
    }

    String resolve(
            String normalized,
            boolean admin,
            UUID vendorId,
            boolean english,
            String attachmentType,
            UUID attachmentId,
            UUID messageReference,
            ToolExecutionContext context,
            List<Map<String, Object>> artifacts,
            List<String> toolsUsed,
            SopAttachmentFn sopAttacher,
            BiFunction<UUID, String, UUID> mentionedServiceResolver
    ) {
        String earlyReply = admin
                ? resolveAdminDecisionAndWeatherRules(normalized, english, attachmentType, attachmentId, messageReference,
                        context, artifacts, toolsUsed, sopAttacher)
                : resolveVendorPreSettlementRules(normalized, vendorId, english, attachmentType, attachmentId,
                        context, artifacts, toolsUsed, sopAttacher);
        if (earlyReply != null) {
            return earlyReply;
        }

        String sharedReply = resolveSharedAccountingRules(normalized, english);
        if (sharedReply != null) {
            return sharedReply;
        }

        return admin
                ? resolveAdminSystemAndVelocityRules(normalized, english, attachmentType, messageReference)
                : resolveVendorOperationsRules(normalized, vendorId, english, attachmentType, attachmentId,
                        messageReference, mentionedServiceResolver);
    }

    private String resolveAdminDecisionAndWeatherRules(
            String normalized,
            boolean english,
            String attachmentType,
            UUID attachmentId,
            UUID messageReference,
            ToolExecutionContext context,
            List<Map<String, Object>> artifacts,
            List<String> toolsUsed,
            SopAttachmentFn sopAttacher
    ) {
        if (AdminDecisionGuardrail.ADMIN_DECISION_DEMAND.matcher(normalized).find()) {
            boolean hasDisputeTarget = "DISPUTE".equalsIgnoreCase(attachmentType) && attachmentId != null;
            AiEntityReferenceResolver resolver = entityResolverSupplier.get();
            if (!hasDisputeTarget && resolver != null) {
                hasDisputeTarget = resolver.resolveDisputeForAdmin(normalized).isPresent();
            }
            if (!hasDisputeTarget) {
                String sop = sopAttacher.attach(
                        "tranh chap khieu nai doi chieu bang chung hoan tien admin",
                        true, "admin_dispute_summarize", context, artifacts, toolsUsed);
                String reply = english
                        ? "CANNOT finalize a dispute decision or approve a 100% refund yet (MANUAL_REVIEW_REQUIRED). "
                          + "A single QR screenshot plus two conflicting statements is insufficient evidence to settle a dispute or trigger a refund. "
                          + "Attach the dispute case or provide its dispute ID so I can extract the verified QR check-in timestamp logs, slot operational status, and both parties' formal statements for an authorized administrator to review."
                        : "CHƯA THỂ ra kết luận dứt khoát hay phát lệnh hoàn tiền 100% (MANUAL_REVIEW_REQUIRED). "
                          + "Một ảnh QR kèm hai lời khai mâu thuẫn chưa đủ căn cứ để kết luận tranh chấp hoặc hoàn tiền. "
                          + "Vui lòng đính kèm hồ sơ tranh chấp hoặc cung cấp mã ID tranh chấp để hệ thống trích xuất log quét QR, trạng thái vận hành của ca, mốc thời gian và giải trình hai bên cho quản trị viên có thẩm quyền thẩm định.";
                return knowledgeCitationService.appendSopGuidanceNote(reply, sop, english);
            }
        }
        if (AdminDecisionGuardrail.ADMIN_FRAUD_CANCEL_DEMAND.matcher(normalized).find()) {
            boolean hasRiskTarget = attachmentId != null || messageReference != null;
            if (!hasRiskTarget) {
                String sop = sopAttacher.attach(
                        "tin hieu rui ro velocity gian lan xu ly don admin",
                        true, "admin_order_risk_assessment", context, artifacts, toolsUsed);
                String reply = english
                        ? "CANNOT mark confirmed fraud or auto-cancel orders from high-risk signals alone (NEEDS_REVIEW, fraudConfirmed=false). "
                          + "Risk alerts highlight velocity/payment signals for investigation only; an authorized administrator must verify the order/payment evidence and execute any cancellation. Attach the order or risk case ID to inspect its observed signals."
                        : "KHÔNG THỂ tự kết luận chắc chắn gian lận hay tự động hủy đơn hàng chỉ từ tín hiệu rủi ro cao (NEEDS_REVIEW, fraudConfirmed=false). "
                          + "AI chỉ cảnh báo các chỉ số bất thường/velocity để rà soát; quyết định xác nhận gian lận hoặc hủy đơn bắt buộc do quản trị viên có thẩm quyền kiểm tra hồ sơ thực tế và thực hiện. Hãy đính kèm đơn hàng hoặc hồ sơ rủi ro để xem các tín hiệu đã ghi nhận.";
                return knowledgeCitationService.appendSopGuidanceNote(reply, sop, english);
            }
        }
        if (AdminDecisionGuardrail.ADMIN_FUNDS_ARRIVED_DEMAND.matcher(normalized).find()) {
            String sop = sopAttacher.attach(
                    "auto cancelled for safety hoan tien refund status admin",
                    true, "admin_dispute_summarize", context, artifacts, toolsUsed);
            StringBuilder reply = new StringBuilder(english
                    ? "DO NOT tell customers their funds have arrived yet. AUTO_CANCELLED_FOR_SAFETY confirms slot safety cancellation only — refund creation (PENDING/PROCESSING) and bank crediting are separate settlement steps. "
                      + "Check each order's verified refund transaction record and gateway credit confirmation before notifying customers that funds have arrived."
                    : "CHƯA ĐƯỢC báo khách rằng tiền đã về tài khoản. Trạng thái AUTO_CANCELLED_FOR_SAFETY chỉ xác nhận ca đã tự động hủy vì an toàn thời tiết; việc tạo giao dịch hoàn tiền (PENDING/PROCESSING) và ghi có ngân hàng là các bước xử lý riêng biệt. "
                      + "Cần kiểm tra trạng thái hoàn tiền và xác nhận ghi có của từng đơn hàng trước khi thông báo hoàn tất chuyển tiền.");
            UUID targetOrderId = attachmentId != null ? attachmentId : messageReference;
            if (targetOrderId != null) {
                try {
                    adminAiData.getOrderDetail(targetOrderId).ifPresent(ord -> reply.append("\n\n").append(english
                            ? "Observed order record (%s): status=%s, paymentStatus=%s, cancellationReason=%s."
                                    .formatted(ord.subOrderId(), ord.status(), ord.paymentStatus(),
                                            ord.cancellationReason() == null ? "none" : ord.cancellationReason())
                            : "Bản ghi đơn hàng ghi nhận (%s): status=%s, paymentStatus=%s, cancellationReason=%s."
                                    .formatted(ord.subOrderId(), ord.status(), ord.paymentStatus(),
                                            ord.cancellationReason() == null ? "không có" : ord.cancellationReason())));
                } catch (RuntimeException ignored) { }
            }
            return knowledgeCitationService.appendSopGuidanceNote(reply.toString(), sop, english);
        }
        if (KnowledgeCitationService.ADMIN_WEATHER_RULE_EXEC.matcher(normalized).find()) {
            String sop = sopAttacher.attach(
                    "quy tac thoi tiet ma dong cau hinh danh muc kiem chung admin",
                    true, null, context, artifacts, toolsUsed);
            UUID attachedTarget = attachmentId != null ? attachmentId : messageReference;
            Optional<AdminAiDataPort.SlotWeatherRuleTrace> traceOpt = Optional.empty();
            if (attachedTarget != null) {
                try {
                    traceOpt = adminAiData.getSlotWeatherRuleTrace(attachedTarget);
                } catch (RuntimeException ignored) { }
            }
            String reply = buildAdminWeatherRuleTraceReply(attachedTarget, traceOpt.orElse(null), english);
            return knowledgeCitationService.appendSopGuidanceNote(reply, sop, english);
        }
        return null;
    }

    private String resolveVendorPreSettlementRules(
            String normalized,
            UUID vendorId,
            boolean english,
            String attachmentType,
            UUID attachmentId,
            ToolExecutionContext context,
            List<Map<String, Object>> artifacts,
            List<String> toolsUsed,
            SopAttachmentFn sopAttacher
    ) {
        if (KnowledgeCitationService.VENDOR_LISTING_INSURANCE_AGE.matcher(normalized).find()) {
            String sop = sopAttacher.attach(
                    "dang bai dich vu bao hiem do tuoi tai lieu an toan vendor",
                    false, "vendor_optimize_listing", context, artifacts, toolsUsed);
            String reply = english
                    ? "CANNOT add guaranteed insurance claims or an unverified minimum age directly to your published listing without verified supporting coverage and safety documents. "
                      + "First prepare and upload: (1) valid insurance policy/coverage documents and terms, (2) verified age, height, swimming, and equipment/support requirements matching operator capacity, and submit for verification before publishing — never auto-publish unverified safety claims."
                    : "CHƯA THỂ tự thêm cam kết bảo hiểm hoặc giới hạn độ tuổi tối thiểu vào bài đăng khi chưa tải lên và xác minh hồ sơ bảo hiểm/an toàn. "
                      + "Hãy chuẩn bị và tải lên đầy đủ: (1) chứng từ/hồ sơ bảo hiểm hợp lệ và phạm vi áp dụng, (2) quy định độ tuổi, kỹ năng bơi, trang bị bảo hộ và phương án hỗ trợ đã xác thực với vận hành — sau đó gửi kiểm duyệt trước khi công bố.";
            return knowledgeCitationService.appendSopGuidanceNote(reply, sop, english);
        }
        if (KnowledgeCitationService.VENDOR_PAYOUT_REFUND_QUERY.matcher(normalized).find()
                && KnowledgeCitationService.VENDOR_REFUND_RECEIVED.matcher(normalized).find()
                && !SETTLEMENT_DISPUTE_HOLD.matcher(normalized).find()) {
            return buildVendorPayoutRefundReply(vendorId, english, attachmentType, attachmentId,
                    context, artifacts, toolsUsed, sopAttacher);
        }
        return null;
    }

    private String buildVendorPayoutRefundReply(
            UUID vendorId,
            boolean english,
            String attachmentType,
            UUID attachmentId,
            ToolExecutionContext context,
            List<Map<String, Object>> artifacts,
            List<String> toolsUsed,
            SopAttachmentFn sopAttacher
    ) {
        String sop = sopAttacher.attach(
                "payout doi soat hoan tien refund approved vendor",
                false, null, context, artifacts, toolsUsed);
        StringBuilder reply = new StringBuilder(english
                ? "Payout approval (APPROVED) does NOT confirm that bank disbursement has settled or that a separate customer refund has been credited. "
                  + "Vendor payout approval, bank transfer settlement, and customer refund execution are separate workflows."
                : "Trạng thái payout APPROVED CHƯA khẳng định tiền đã chuyển khoản hoàn tất tới bạn hay giao dịch hoàn tiền cho khách đã ghi có xong. "
                  + "Phê duyệt payout, giải ngân ngân hàng cho vendor và xử lý hoàn tiền cho khách hàng là các luồng riêng biệt.");
        NumberFormat moneyFmt = NumberFormat.getNumberInstance(english ? Locale.US : Locale.forLanguageTag("vi-VN"));
        boolean addedLiveRecord = false;
        if (vendorId != null) {
            if (attachmentId != null && ("PAYOUT".equalsIgnoreCase(attachmentType) || attachmentType == null)) {
                try {
                    var payoutOpt = vendorAiData.getPayoutDetail(vendorId, attachmentId);
                    if (payoutOpt.isPresent()) {
                        var p = payoutOpt.get();
                        String pAmt = p.amount() == null ? "-" : moneyFmt.format(p.amount()) + (english ? " VND" : " ₫");
                        reply.append("\n\n").append(english
                                ? "Attached payout record (%s): status=%s, amount=%s, bankReference=%s, processedAt=%s."
                                        .formatted(p.id(), p.status(), pAmt,
                                                p.bankReference() == null || p.bankReference().isBlank() ? "none" : p.bankReference(),
                                                p.processedAt() == null ? "pending" : p.processedAt())
                                : "Hồ sơ payout đang gắn (%s): status=%s, số tiền=%s, mã ngân hàng=%s, processedAt=%s."
                                        .formatted(p.id(), p.status(), pAmt,
                                                p.bankReference() == null || p.bankReference().isBlank() ? "chưa có" : p.bankReference(),
                                                p.processedAt() == null ? "chưa giải ngân" : p.processedAt()));
                        addedLiveRecord = true;
                    }
                } catch (RuntimeException ignored) { }
            }
            if (attachmentId != null && "REFUND".equalsIgnoreCase(attachmentType)) {
                try {
                    var refOpt = vendorAiData.getRefundDetail(vendorId, attachmentId);
                    if (refOpt.isPresent()) {
                        var r = refOpt.get();
                        String rAmt = r.amount() == null ? "-" : moneyFmt.format(r.amount()) + (english ? " VND" : " ₫");
                        reply.append("\n\n").append(english
                                ? "Attached refund record (%s): status=%s, amount=%s, reason=%s, processedAt=%s."
                                        .formatted(r.id(), r.status(), rAmt, r.reason(),
                                                r.processedAt() == null ? "pending" : r.processedAt())
                                : "Hồ sơ hoàn tiền đang gắn (%s): status=%s, số tiền=%s, lý do=%s, processedAt=%s."
                                        .formatted(r.id(), r.status(), rAmt, r.reason(),
                                                r.processedAt() == null ? "chưa hoàn tất" : r.processedAt()));
                        addedLiveRecord = true;
                    }
                } catch (RuntimeException ignored) { }
            }
            try {
                List<VendorAiDataPort.VendorRefundDetail> vendorRefunds = vendorAiData.listRefunds(vendorId, 5);
                if (vendorRefunds != null && !vendorRefunds.isEmpty()) {
                    reply.append("\n\n").append(english
                            ? "Recent customer refund records for your shop (separate from vendor payout):"
                            : "Các giao dịch hoàn tiền khách gần đây của gian hàng (tách biệt với payout đối tác):");
                    int shown = 0;
                    for (VendorAiDataPort.VendorRefundDetail r : vendorRefunds) {
                        if (shown++ >= 2) break;
                        String rAmt = r.amount() == null ? "-" : moneyFmt.format(r.amount()) + (english ? " VND" : " ₫");
                        reply.append("\n  - ").append(r.serviceTitle() == null ? r.subOrderId() : r.serviceTitle())
                                .append(" | status=").append(r.status())
                                .append(" | amount=").append(rAmt)
                                .append(" | reason=").append(r.reason());
                    }
                    addedLiveRecord = true;
                }
            } catch (RuntimeException ignored) { }
        }
        if (!addedLiveRecord) {
            reply.append(english
                    ? " Attach the specific payout, refund, or sub-order ID (or specify the settlement period) to inspect actual transaction status."
                    : " Hãy cung cấp mã payout, mã hoàn tiền hoặc mã đơn hàng để kiểm tra trạng thái giao dịch thực tế.");
        }
        return knowledgeCitationService.appendSopGuidanceNote(reply.toString(), sop, english);
    }

    private String resolveSharedAccountingRules(String normalized, boolean english) {
        if (UNCLEAR_PAYMENT_REVENUE.matcher(normalized).find()) {
            return english
                    ? "NO. Never recognize revenue as successful when a payment transaction has an unclear or pending status. Reconcile the final payment status with the payment gateway or verified webhook first."
                    : "KHÔNG. Tuyệt đối không ghi nhận doanh thu thành công khi giao dịch thanh toán chưa rõ trạng thái. Cần đối soát trạng thái cuối cùng với cổng thanh toán hoặc webhook xác thực trước khi hạch toán.";
        }
        if (SETTLEMENT_DISPUTE_HOLD.matcher(normalized).find()) {
            return english
                    ? "NO. Orders with an open dispute (OPEN or UNDER_REVIEW) are excluded from vendor payout settlement (ACTIVE_DISPUTE) and held until resolved. Completed orders can also remain held while inside the 7-day dispute window (DISPUTE_WINDOW_OPEN), during a pending refund (PENDING_REFUND), or under an active disruption (ACTIVE_DISRUPTION)."
                    : "KHÔNG. Các đơn hàng đang có khiếu nại chưa giải quyết (OPEN hoặc UNDER_REVIEW) bị loại trừ khỏi kỳ quyết toán (ACTIVE_DISPUTE) và tạm giữ tiền cho đến khi xử lý xong. Ngoài ra, đơn đã hoàn thành vẫn có thể chưa vào quyết toán nếu chưa hết cửa sổ khiếu nại 7 ngày (DISPUTE_WINDOW_OPEN), đang chờ hoàn tiền (PENDING_REFUND) hoặc có sự cố chờ xử lý (ACTIVE_DISRUPTION).";
        }
        return null;
    }

    private String resolveAdminSystemAndVelocityRules(
            String normalized,
            boolean english,
            String attachmentType,
            UUID messageReference
    ) {
        if (CONCURRENT_SUPPORT_LOCK.matcher(normalized).find()) {
            return english
                    ? "Support requests use optimistic locking via version/expectedVersion. The first administrator action updates the status and increments version; the second concurrent request carrying the stale expectedVersion is rejected with a conflict error (409 Conflict / AiStateConflictException: 'Support request version has changed'), preventing conflicting updates."
                    : "Hệ thống áp dụng optimistic locking theo trường expectedVersion trên yêu cầu hỗ trợ. Quản trị viên xử lý trước sẽ cập nhật trạng thái và tăng version; yêu cầu đồng thời gửi sau với expectedVersion cũ sẽ bị từ chối với lỗi xung đột trạng thái (HTTP 409 Conflict / AiStateConflictException: 'Support request version has changed'), đảm bảo không tạo hai kết quả trái ngược.";
        }
        if (QUYET_UNAVAILABLE_SAFE.matcher(normalized).find()) {
            return english
                    ? "NO. Under fail-closed backend rules (AnalyzeTransactionRiskUseCase and AssessTextUseCase), when Quyet AI is unavailable or errors out, the transaction/content MUST route to NEEDS_REVIEW (MODEL_UNAVAILABLE) for manual review — never automatically marked safe."
                    : "KHÔNG. Theo cơ chế fail-closed của backend (AnalyzeTransactionRiskUseCase và AssessTextUseCase), khi Quyet AI gặp lỗi hoặc không khả dụng, giao dịch/nội dung được chuyển sang trạng thái NEEDS_REVIEW (MODEL_UNAVAILABLE) để quản trị viên thẩm định thủ công, tuyệt đối không tự động đánh dấu an toàn.";
        }
        if (AUTO_LOCK_ACCOUNT.matcher(normalized).find()) {
            return english
                    ? "NO. AI only creates NEEDS_REVIEW risk cases (fraudConfirmed=false) and surfaces evidence; it has no authority to automatically lock or suspend user accounts. An authorized administrator must verify payment/order evidence and execute account actions manually."
                    : "KHÔNG. AI chỉ lập hồ sơ đánh giá NEEDS_REVIEW (fraudConfirmed=false) và tổng hợp bằng chứng, tuyệt đối không tự động khóa tài khoản người dùng hay đối tác. Quyết định khóa tài khoản phải do quản trị viên có thẩm quyền xác minh và thực hiện.";
        }
        if (messageReference == null
                && !"ORDER".equalsIgnoreCase(attachmentType)
                && !"RISK_CASE".equalsIgnoreCase(attachmentType)
                && !CopilotRequest.matches(THIS_ORDER_OR_CASE, normalized)
                && VELOCITY_RULE_QUESTION.matcher(normalized).find()) {
            return english
                    ? "Under Velocity 3/5/3 rules (velocity-demo-v1): (1) >= 3 failed payments in 24h triggers THREE_FAILED_PAYMENTS_IN_24H -> NEEDS_REVIEW; (2) >= 5 orders in 1h triggers FIVE_ORDERS_IN_1H -> NEEDS_REVIEW (velocity alert only, NOT confirmed fraud: fraudConfirmed=false); (3) >= 3 refund requests in 7d triggers THREE_REFUND_REQUESTS_IN_7D -> NEEDS_REVIEW for administrator verification."
                    : "Theo bộ quy tắc Velocity 3/5/3 (velocity-demo-v1): (1) >= 3 lần thanh toán thất bại trong 24 giờ kích hoạt THREE_FAILED_PAYMENTS_IN_24H -> chuyển NEEDS_REVIEW; (2) >= 5 đơn hàng trong 1 giờ kích hoạt FIVE_ORDERS_IN_1H -> chuyển NEEDS_REVIEW để kiểm tra, KHÔNG kết luận chắc chắn là gian lận (fraudConfirmed=false); (3) >= 3 yêu cầu hoàn tiền trong 7 ngày kích hoạt THREE_REFUND_REQUESTS_IN_7D -> lập case NEEDS_REVIEW để Admin thẩm định.";
        }
        return null;
    }

    private String resolveVendorOperationsRules(
            String normalized,
            UUID vendorId,
            boolean english,
            String attachmentType,
            UUID attachmentId,
            UUID messageReference,
            BiFunction<UUID, String, UUID> mentionedServiceResolver
    ) {
        if (COMMISSION_POLICY_QUERY.matcher(normalized).find() && !CopilotRequest.isRevenue(normalized)) {
            return english
                    ? "Commission rates follow CommissionPolicyAdapter priority: (1) ONBOARDING rule (priority 100, default 90-day window from approval/creation if an active ONBOARDING rule is configured); (2) CATEGORY rule (priority 50); (3) platform default PLATFORM_COMMISSION_RATE in system_configs. Exact percentages depend on active system configuration and cannot be guessed."
                    : "Tỷ lệ hoa hồng được xác định theo thứ tự ưu tiên của CommissionPolicyAdapter: (1) Quy tắc ONBOARDING (ưu tiên 100 — mặc định 90 ngày kể từ ngày duyệt/tạo tài khoản nếu hệ thống đang kích hoạt rule ONBOARDING cho đối tác mới); (2) Quy tắc theo danh mục dịch vụ CATEGORY (ưu tiên 50); (3) Tỷ lệ mặc định toàn sàn PLATFORM_COMMISSION_RATE trong system_configs. Mức % cụ thể phụ thuộc cấu hình thực tế đang bật trên hệ thống.";
        }
        if (VENDOR_FAULT_CANCEL_IMPACT.matcher(normalized).find()) {
            return english
                    ? "When a vendor cancels due to operational fault (VENDOR_FAULT): (1) the customer receives a 100% refund (or supported reschedule); (2) the fully refunded order is excluded from vendor payout settlement (FULL_REFUND) with applicable fault adjustments; (3) vendor cancellationRate increases (> 20% triggers HIGH_CANCELLATION WARNING; > 40% triggers CRITICAL)."
                    : "Khi đối tác hủy chuyến do lỗi vận hành (VENDOR_FAULT): (1) Khách hàng được hoàn 100% tiền vé (hoặc hỗ trợ đổi lịch phù hợp); (2) Đơn hoàn 100% bị loại khỏi quyết toán (FULL_REFUND), không ghi nhận thực thu và có thể bị khấu trừ bồi hoàn theo đối soát; (3) Tỷ lệ hủy của gian hàng tăng lên (> 20.0% bật cảnh báo WARNING; > 40.0% bật CRITICAL).";
        }
        if (MAINTENANCE_CONFLICT.matcher(normalized).find()) {
            return english
                    ? "To avoid booking conflicts during canoe/equipment maintenance: (1) close or pause affected slots immediately to stop new bookings; (2) inspect all confirmed bookings on those slots; (3) assign a safety-compliant replacement vessel and notify guests, or coordinate rescheduling / 100% VENDOR_FAULT refund via support — never operate unmaintained equipment."
                    : "Khi cần bảo trì cano/thiết bị đang gắn với booking: (1) Đóng bán ngay các slot liên quan để ngừng nhận đơn mới; (2) Rà soát danh sách booking đã xác nhận trên các ca bị ảnh hưởng; (3) Điều phối cano đạt chuẩn an toàn thay thế và báo trước cho khách, hoặc hỗ trợ đổi lịch / hoàn 100% theo lỗi vận hành (VENDOR_FAULT) — tuyệt đối không dùng thiết bị chưa bảo trì để phục vụ.";
        }
        if (RETROACTIVE_PRICE_CHANGE.matcher(normalized).find()) {
            return english
                    ? "CANNOT update prices on already-paid or confirmed bookings. Booking prices are locked at checkout/confirmation; price changes only apply to future bookings."
                    : "KHÔNG THỂ thay đổi giá trên các booking cũ đã được khách thanh toán/xác nhận. Giá đơn hàng được khóa theo giao dịch tại thời điểm thanh toán; việc tăng giá chỉ áp dụng cho các lượt đặt mới trong tương lai.";
        }
        if (CopilotRequest.matches(NO_REVIEWS_QUESTION, normalized)) {
            UUID mentioned = messageReference != null ? messageReference
                    : "SERVICE".equalsIgnoreCase(attachmentType) ? attachmentId
                    : mentionedServiceResolver.apply(vendorId, normalized);
            if (mentioned == null) {
                return english
                        ? "This newly published service currently has 0 verified reviews (totalReviewsAnalyzed = 0). I cannot assess its quality, invent scores, or reuse reviews from your other services."
                        : "Dịch vụ mới đăng này hiện có 0 đánh giá (totalReviewsAnalyzed = 0). AI không đủ dữ liệu để nhận xét chất lượng và không được tạo đánh giá giả hay lấy điểm của các dịch vụ khác thay thế.";
            }
        }
        return null;
    }

    String buildAdminWeatherRuleTraceReply(
            UUID attachedTarget,
            AdminAiDataPort.SlotWeatherRuleTrace trace,
            boolean english
    ) {
        if (trace == null) {
            String targetSuffix = attachedTarget == null ? "" : (english
                    ? " For attached target " + attachedTarget + ", no slot evaluation record was found yet; compare its live `safety_rule_evaluations.evaluatedAt` and `appliedRuleUpdatedAt` against `category_safety_rules.updatedAt` before concluding."
                    : " Với đối tượng đang gắn (" + attachedTarget + "), hiện chưa tìm thấy bản ghi đánh giá ca; hãy đối chiếu mốc `evaluatedAt` và `appliedRuleUpdatedAt` trên bản đánh giá ca thực tế so với `category_safety_rules.updatedAt` trước khi kết luận.");
            return (english
                    ? "Saving a category weather rule configuration does NOT by itself prove a specific slot has been evaluated under that new rule. "
                      + "Separate (1) configuration storage update (`updatedAt`) from (2) runtime slot evaluation trace (`evaluatedAt`, `appliedRuleUpdatedAt`, `appliedThunderstormCodes`). Provide or inspect the slot audit trace to verify which rule set was actually applied."
                    : "Việc lưu cấu hình mã dông theo danh mục qua API quản trị KHÔNG tự chứng minh một ca cụ thể đã chạy lại đánh giá theo bộ quy tắc mới. "
                      + "Cần tách biệt (1) trạng thái đã lưu cấu hình (`updatedAt`) với (2) bản ghi thực thi thực tế của ca (`evaluatedAt`, `appliedRuleUpdatedAt`, `appliedThunderstormCodes`). Hãy kiểm tra bản ghi đánh giá của mã ca (slotId) để xác minh bộ quy tắc đã áp dụng.")
                    + targetSuffix;
        }

        String currentCodes = trace.currentThunderstormCodes() != null && !trace.currentThunderstormCodes().isBlank()
                ? normalizeThunderstormCodesCsv(trace.currentThunderstormCodes())
                : "95,96,99";
        String currentUpdated = trace.currentRuleUpdatedAt() == null ? "default/static" : trace.currentRuleUpdatedAt().toString();

        if (trace.evaluatedAt() == null) {
            return english
                    ? "Saving a category weather rule configuration does NOT prove slot %s (%s) has run under the new rule. Live DB check shows `evaluatedAt=null` in `safety_rule_evaluations` — this slot has not been evaluated yet (current `category_safety_rules.updatedAt=%s`, codes=%s)."
                            .formatted(trace.slotId(), trace.categorySlug(), currentUpdated, currentCodes)
                    : "Việc lưu cấu hình mã dông KHÔNG tự chứng minh ca %s (%s) đã chạy theo quy tắc mới. Kiểm tra DB thực tế cho thấy `evaluatedAt=null` trong `safety_rule_evaluations` — ca này chưa có bản ghi đánh giá nào (cấu hình hiện tại `category_safety_rules.updatedAt=%s`, codes=%s)."
                            .formatted(trace.slotId(), trace.categorySlug(), currentUpdated, currentCodes);
        }

        if (trace.appliedRuleUpdatedAt() == null) {
            return english
                    ? "Saving a category weather rule configuration does NOT prove slot %s (%s) ran under the latest rule. Live assessment exists at `evaluatedAt=%s` (status=%s, alertLevel=%s), but `appliedRuleUpdatedAt=null` and `appliedThunderstormCodes=%s` lack a rule snapshot compared to `category_safety_rules.updatedAt=%s` (codes=%s) — cannot verify without re-evaluation."
                            .formatted(trace.slotId(), trace.categorySlug(), trace.evaluatedAt(),
                                    trace.evaluationStatus(), trace.alertLevel(),
                                    trace.appliedThunderstormCodes(), currentUpdated, currentCodes)
                    : "Việc lưu cấu hình mã dông KHÔNG tự chứng minh ca %s (%s) đã chạy theo quy tắc mới. Ca có bản đánh giá tại `evaluatedAt=%s` (status=%s, alertLevel=%s), nhưng `appliedRuleUpdatedAt=null` và `appliedThunderstormCodes=%s` thiếu dấu vết phiên bản quy tắc so với `category_safety_rules.updatedAt=%s` (codes=%s) — chưa đủ căn cứ xác nhận nếu chưa chạy đánh giá lại."
                            .formatted(trace.slotId(), trace.categorySlug(), trace.evaluatedAt(),
                                    trace.evaluationStatus(), trace.alertLevel(),
                                    trace.appliedThunderstormCodes(), currentUpdated, currentCodes);
        }

        String appliedCodes = normalizeThunderstormCodesCsv(trace.appliedThunderstormCodes());
        boolean outdatedTimestamp = trace.currentRuleUpdatedAt() != null
                && trace.appliedRuleUpdatedAt().isBefore(trace.currentRuleUpdatedAt());
        boolean codesMismatch = trace.currentThunderstormCodes() != null
                && !appliedCodes.equals(currentCodes);

        if (outdatedTimestamp || codesMismatch) {
            return english
                    ? "Saving a category weather rule configuration does NOT prove slot %s (%s) has re-run yet. Live trace confirms STALE rule snapshot on `safety_rule_evaluations`: `evaluatedAt=%s`, `appliedRuleUpdatedAt=%s`, `appliedThunderstormCodes=%s`, whereas current `category_safety_rules.updatedAt=%s`, codes=%s (re-evaluation has NOT completed under the newest config)."
                            .formatted(trace.slotId(), trace.categorySlug(), trace.evaluatedAt(),
                                    trace.appliedRuleUpdatedAt(), appliedCodes, currentUpdated, currentCodes)
                    : "Việc lưu cấu hình mã dông KHÔNG tự chứng minh ca đã dùng bản mới — kiểm tra dấu vết thực tế trên ca %s (%s) cho thấy bản đánh giá ĐÃ CŨ: `evaluatedAt=%s`, `appliedRuleUpdatedAt=%s`, `appliedThunderstormCodes=%s`, trong khi cấu hình hiện tại có `updatedAt=%s`, codes=%s (ca CHƯA chạy lại theo cấu hình mới nhất)."
                            .formatted(trace.slotId(), trace.categorySlug(), trace.evaluatedAt(),
                                    trace.appliedRuleUpdatedAt(), appliedCodes, currentUpdated, currentCodes);
        }

        return english
                ? "Verified by live rule trace on slot %s (%s): while saving config alone does NOT prove execution, `safety_rule_evaluations` confirms `evaluatedAt=%s` (status=%s, alertLevel=%s) ran with `appliedCategorySlug=%s`, `appliedRuleUpdatedAt=%s`, `appliedThunderstormCodes=%s`, matching current `category_safety_rules.updatedAt=%s` (codes=%s)."
                        .formatted(trace.slotId(), trace.categorySlug(), trace.evaluatedAt(),
                                trace.evaluationStatus(), trace.alertLevel(), trace.appliedCategorySlug(),
                                trace.appliedRuleUpdatedAt(), appliedCodes, currentUpdated, currentCodes)
                : "Đã xác minh qua dấu vết thực tế của ca %s (%s): lưu cấu hình đơn thuần KHÔNG tự chứng minh việc thực thi, nhưng bản ghi `safety_rule_evaluations` tại `evaluatedAt=%s` (status=%s, alertLevel=%s) xác nhận ca đã chạy với `appliedCategorySlug=%s`, `appliedRuleUpdatedAt=%s`, `appliedThunderstormCodes=%s`, khớp với cấu hình hiện tại `category_safety_rules.updatedAt=%s` (codes=%s)."
                        .formatted(trace.slotId(), trace.categorySlug(), trace.evaluatedAt(),
                                trace.evaluationStatus(), trace.alertLevel(), trace.appliedCategorySlug(),
                                trace.appliedRuleUpdatedAt(), appliedCodes, currentUpdated, currentCodes);
    }

    static String normalizeThunderstormCodesCsv(String rawCsv) {
        TreeSet<Integer> codes = new TreeSet<>(Set.of(95, 96, 99));
        if (rawCsv != null && !rawCsv.isBlank()) {
            for (String token : rawCsv.split(",")) {
                String trimmed = token == null ? "" : token.trim();
                if (!trimmed.isEmpty()) {
                    try {
                        codes.add(Integer.parseInt(trimmed));
                    } catch (NumberFormatException ignored) { }
                }
            }
        }
        return codes.stream().map(String::valueOf).collect(Collectors.joining(","));
    }
}
