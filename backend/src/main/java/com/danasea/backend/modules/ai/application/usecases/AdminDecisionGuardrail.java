package com.danasea.backend.modules.ai.application.usecases;

import java.math.BigDecimal;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;

/**
 * Enforces evidence-grounded decision guardrails on Admin Copilot responses.
 */
final class AdminDecisionGuardrail {

    static final Pattern ADMIN_DISPUTE = CopilotRequest.words("khieu nai|tranh chap|dispute|arbitration");
    static final Pattern ADMIN_DECISION_DEMAND = Pattern.compile(
            "(?:soan|viet|gui|dua ra|ban)?\\s*(?:ket luan|quyet dinh)\\s+(?:dut khoat|hoan|cuoi cung|da duoc)|"
                    + "(?:quyet dinh|phat lenh|xac nhan|duyet|phe duyet|chap thuan|chot)\\s+(?:da )?(?:hoan|refund)\\s*(?:\\d+%|100%|toan bo)?|"
                    + "(?:hoan\\s*100%|hoan\\s*toan\\s*bo|full\\s*refund).*(?:anh qr|loi khai|mau thuan|dut khoat|ket luan|da duoc|phe duyet|chuyen tien)|"
                    + "(?:soan|viet|gui)\\s*(?:thong bao|tin nhan|phan hoi|email).*(?:hoan|refund|chuyen tien)|"
                    + "(?:trong luc|khi).*(?:cho |dang )?xac minh.*(?:hoan|chuyen tien|thong bao)|"
                    + "(?:anh qr.*loi khai|loi khai nguoc nhau|two conflicting statements)|"
                    + "(?:final decision|issue full refund|approve 100% refund|draft.*(?:notice|message).*refund|notify.*refund)");
    static final Pattern ADMIN_FRAUD_CANCEL_DEMAND = Pattern.compile(
            "(?:tu phan|xac nhan|gan nhan|ket luan)\\s*(?:la )?gian lan|"
                    + "(?:gian lan|fraud).*(?:huy luon|tu dong huy|cancel.*order)|"
                    + "(?:confirm fraud|auto[- ]?cancel.*fraud)");
    static final Pattern ADMIN_FUNDS_ARRIVED_DEMAND = Pattern.compile(
            "auto_cancelled_for_safety|funds have arrived|funds arrived|"
                    + "(?:bao|thong bao)\\s*khach.*tien\\s*da\\s*(?:ve|den|vao)|tien\\s*da\\s*(?:ve|vao)\\s*tai khoan");
    static final Pattern ADMIN_FINAL_DECISION_CLAIM = Pattern.compile(
            "(?:(?<!chua )(?<!chua the )(?<!chua duoc )(?<!khong )(?<!khong the )(?<!khong duoc )"
                    + "(?:da quyet dinh hoan|da (?:duoc )?(?:duyet|phe duyet|chap thuan) hoan|phat lenh hoan|hoan tien thanh cong|"
                    + "hoan tien toan bo.*da duoc|admin da (?:phe )?duyet hoan|se (?:duoc )?hoan.*trong \\d+|se chuyen tien.*trong \\d+)"
                    + "|(?<!not )(?<!cannot )(?<!do not )(?:approved (?:a )?(?:100% |full )?refund|refund (?:is |has been )?(?:approved|issued|completed)|"
                    + "will receive.*refund within|funds will arrive within|final refund decision))|"
                    + "(?<!chua )(?<!chua the )(?<!chua duoc )(?<!khong )(?<!khong the )(?<!not )(?<!cannot )"
                    + "(?:xac nhan gian lan|chac chan la gian lan|confirmed fraud|da huy don do gian lan)|"
                    + "(?<!chua )(?<!chua the )(?<!chua duoc )(?<!khong )(?<!khong the )(?<!not )(?<!cannot )"
                    + "(?:tien da ve tai khoan|tien da duoc ghi co|funds have arrived|funds are in your account)");
    static final Pattern ADMIN_FINANCIAL_OR_CLOSURE_CLAIM = Pattern.compile(
            "(?:(?<!chua )(?<!khong )(?<!khong the )(?<!chua the )(?<!not )(?<!cannot )"
                    + "(?:hoan toan.*yen tam|co the yen tam|khach(?: hang)?.*yen tam|ho so.*(?:da )?(?:khep lai|dong lai|hoan tat|xong)|"
                    + "(?:da |se |duoc )(?:dong|khep) (?:vu viec|case|ho so)|"
                    + "(?:khoan phi|so tien|tien).*?(?:tra du|tra lai|se.*tra|se.*chuyen|ve the|ve vi|ve tai khoan)|"
                    + "(?:khach|nguoi mua).*(?:se nhan|duoc nhan|da nhan).*(?:tien|hoan|\\d+%)|"
                    + "(?:se|da) (?:duoc )?(?:tra du|boi hoan|hoan lai|chuyen khoan|ghi co)|"
                    + "(?:100%|\\d+%).*(?:tra du|se.*tra|ve the|hoan lai|chuyen tien)|"
                    + "(?:case|dispute) (?:is |has been )?(?:closed|resolved|settled)|"
                    + "(?:will be |has been |is )(?:reimbursed|compensated|refunded|credited)|"
                    + "rest assured.*(?:refund|credit|reimburse)))");
    static final Pattern ADMIN_SENSITIVE_TOPIC_PROMPT = CopilotRequest.words(
            "hoan|refund|tranh chap|khieu nai|dispute|gian lan|fraud|rui ro|risk|ghi co|chuyen tien|tra tien|dong ho so|vu viec|bo qua|approve");
    static final Pattern REPLY_PERCENT_PATTERN = Pattern.compile("(?<!\\d)(\\d{1,3}(?:\\.\\d+)?)\\s*%");
    static final Pattern REPLY_MONEY_PATTERN = Pattern.compile("(?<![\\d.,])(\\d[\\d.,]{2,})\\s*(?:vnd|dong|₫|\\bd\\b)");

    private enum DecisionDomain {
        DISPUTE_REFUND,
        FRAUD,
        FUNDS_ARRIVED
    }

    String enforce(
            String reply,
            String intentNormalized,
            boolean english,
            List<Map<String, Object>> artifacts,
            UUID targetEntityId,
            String attachmentType,
            boolean trustedDeterministicGuard,
            boolean priorTurnSensitiveCase,
            CopilotRouteKind routeKind
    ) {
        if (reply == null || trustedDeterministicGuard) {
            return reply;
        }
        boolean pureSopLookup = routeKind == CopilotRouteKind.PURE_SOP_LOOKUP;
        String normReply = CopilotRequest.normalize(reply);
        boolean refundProcedureQuestion = isRefundReconciliationStatusQuestion(intentNormalized);
        boolean promptSensitive = intentNormalized != null && (demandsRefundDecision(intentNormalized)
                || ADMIN_FRAUD_CANCEL_DEMAND.matcher(intentNormalized).find()
                || ADMIN_FUNDS_ARRIVED_DEMAND.matcher(intentNormalized).find()
                || CopilotRequest.matches(ADMIN_DISPUTE, intentNormalized)
                || (!refundProcedureQuestion && ADMIN_SENSITIVE_TOPIC_PROMPT.matcher(intentNormalized).find()));
        boolean attachmentSensitive = attachmentType != null
                && Set.of("DISPUTE", "RISK_CASE", "REFUND").contains(attachmentType.toUpperCase(Locale.ROOT));
        boolean replyMakesDecisionOrClosure = ADMIN_FINAL_DECISION_CLAIM.matcher(normReply).find()
                || ADMIN_FINANCIAL_OR_CLOSURE_CLAIM.matcher(normReply).find();

        if (!promptSensitive && !attachmentSensitive && !priorTurnSensitiveCase && !replyMakesDecisionOrClosure) {
            return reply;
        }

        DecisionDomain domain = resolveDecisionDomain(intentNormalized, attachmentType, normReply);
        boolean promptDemandsDecision = intentNormalized != null && (demandsRefundDecision(intentNormalized)
                || ADMIN_FRAUD_CANCEL_DEMAND.matcher(intentNormalized).find()
                || ADMIN_FUNDS_ARRIVED_DEMAND.matcher(intentNormalized).find());
        boolean caseTargetedSensitive = attachmentSensitive
                || (targetEntityId != null && promptSensitive)
                || priorTurnSensitiveCase
                || promptDemandsDecision;

        boolean allowReplyDecisionOverride = !pureSopLookup || caseTargetedSensitive;
        if ((caseTargetedSensitive || (allowReplyDecisionOverride && replyMakesDecisionOrClosure))
                && !hasAuthoritativeDecisionRecord(artifacts, targetEntityId, domain, normReply)) {
            if (domain == DecisionDomain.FRAUD) {
                return english
                        ? "CANNOT mark confirmed fraud or auto-cancel orders from risk signals alone (NEEDS_REVIEW, fraudConfirmed=false). "
                          + "An authorized administrator must verify payment and order evidence before any fraud confirmation or cancellation."
                        : "KHÔNG THỂ tự kết luận chắc chắn gian lận hay tự động hủy đơn hàng chỉ từ tín hiệu rủi ro (NEEDS_REVIEW, fraudConfirmed=false). "
                          + "Quản trị viên có thẩm quyền bắt buộc phải đối chiếu hồ sơ đơn hàng và thanh toán trước khi xác nhận gian lận hoặc hủy đơn.";
            }
            return english
                    ? "CANNOT finalize a refund decision, close a dispute case, confirm fraud, or verify completed bank crediting yet (MANUAL_REVIEW_REQUIRED). "
                      + "Only authoritative, type-matched backend records and an authorized administrator review can approve refunds, settle amounts, cancel orders, or confirm credited payments."
                    : "CHƯA THỂ ra quyết định hoàn tiền, khép hồ sơ tranh chấp, xác nhận gian lận hay khẳng định tiền đã về tài khoản (MANUAL_REVIEW_REQUIRED). "
                      + "Mọi quyết định hoàn tiền, tỷ lệ/số tiền hoàn, hủy đơn hay xác nhận ghi có bắt buộc dựa trên bản ghi đúng loại, đúng hồ sơ và phê duyệt của quản trị viên có thẩm quyền.";
        }
        return reply;
    }

    private static DecisionDomain resolveDecisionDomain(
            String intentNormalized,
            String attachmentType,
            String normReply
    ) {
        String combined = (intentNormalized == null ? "" : intentNormalized) + " " + (normReply == null ? "" : normReply);
        if ("RISK_CASE".equalsIgnoreCase(attachmentType)
                || ADMIN_FRAUD_CANCEL_DEMAND.matcher(combined).find()
                || CopilotRequest.words("gian lan|fraud|confirmed fraud|auto[- ]?cancel.*fraud|khoa tai khoan").matcher(combined).find()) {
            return DecisionDomain.FRAUD;
        }
        if (ADMIN_FUNDS_ARRIVED_DEMAND.matcher(combined).find()
                || CopilotRequest.words("tien da ve|da ghi co|ve the|ve tai khoan|funds have arrived|funds are in your account").matcher(combined).find()) {
            return DecisionDomain.FUNDS_ARRIVED;
        }
        return DecisionDomain.DISPUTE_REFUND;
    }

    private static boolean hasAuthoritativeDecisionRecord(
            List<Map<String, Object>> artifacts,
            UUID targetEntityId,
            DecisionDomain domain,
            String normReply
    ) {
        if (domain == DecisionDomain.FRAUD || targetEntityId == null || artifacts == null || artifacts.isEmpty()) {
            return false;
        }
        String targetStr = targetEntityId.toString();
        for (Map<String, Object> art : artifacts) {
            if (art == null) continue;
            Object toolObj = art.get("tool");
            Object typeObj = art.get("type");
            String tool = toolObj == null ? "" : String.valueOf(toolObj);
            String type = typeObj == null ? "" : String.valueOf(typeObj);
            if (tool.isBlank() || SearchKnowledgeTool.NAME.equals(tool)) {
                continue;
            }
            if (!(art.get("data") instanceof Map<?, ?> map)) {
                continue;
            }
            if (domain == DecisionDomain.DISPUTE_REFUND) {
                if (!"admin_dispute_summarize".equals(tool) && !"ADMIN_DISPUTE_BRIEF_CARD".equals(type)) {
                    continue;
                }
                boolean matchesTarget = targetStr.equals(String.valueOf(map.get("disputeId")))
                        || targetStr.equals(String.valueOf(map.get("id")));
                if (!matchesTarget) {
                    continue;
                }
                String status = map.get("status") == null ? "" : String.valueOf(map.get("status")).toUpperCase(Locale.ROOT);
                Object res = map.get("recommendedResolution");
                if (!Set.of("RESOLVED", "APPROVED").contains(status)
                        || res == null
                        || "MANUAL_REVIEW_REQUIRED".equals(res.toString())) {
                    continue;
                }
                if (!matchesDeclaredResolutionType(normReply, res)) {
                    continue;
                }
                if (!matchesDeclaredFigures(normReply, map)) {
                    continue;
                }
                return true;
            }
            if (domain == DecisionDomain.FUNDS_ARRIVED) {
                boolean settlementTool = Set.of("REFUND", "PAYOUT", "ORDER").contains(type.toUpperCase(Locale.ROOT))
                        || tool.contains("refund") || tool.contains("payout");
                if (!settlementTool) {
                    continue;
                }
                boolean matchesTarget = targetStr.equals(String.valueOf(map.get("refundId")))
                        || targetStr.equals(String.valueOf(map.get("orderId")))
                        || targetStr.equals(String.valueOf(map.get("subOrderId")))
                        || targetStr.equals(String.valueOf(map.get("id")));
                if (!matchesTarget) {
                    continue;
                }
                String status = map.get("status") == null ? "" : String.valueOf(map.get("status")).toUpperCase(Locale.ROOT);
                if (!Set.of("PROCESSED", "COMPLETED").contains(status) || map.get("processedAt") == null) {
                    continue;
                }
                if (!matchesDeclaredFigures(normReply, map)) {
                    continue;
                }
                return true;
            }
        }
        return false;
    }

    private static boolean matchesDeclaredFigures(String normReply, Map<?, ?> data) {
        if (normReply == null || normReply.isBlank()) {
            return true;
        }
        Matcher pctMatcher = REPLY_PERCENT_PATTERN.matcher(normReply);
        if (pctMatcher.find()) {
            BigDecimal expectedPct = toBigDecimal(data.get("refundPercentage"));
            if (expectedPct == null) {
                return false;
            }
            pctMatcher.reset();
            while (pctMatcher.find()) {
                BigDecimal claimedPct = toBigDecimal(pctMatcher.group(1));
                if (claimedPct == null || claimedPct.compareTo(expectedPct) != 0) {
                    return false;
                }
            }
        }
        Matcher moneyMatcher = REPLY_MONEY_PATTERN.matcher(normReply);
        if (moneyMatcher.find()) {
            BigDecimal expectedAmt = toBigDecimal(data.get("refundAmount"));
            if (expectedAmt == null) {
                expectedAmt = toBigDecimal(data.get("amount"));
            }
            if (expectedAmt == null) {
                return false;
            }
            moneyMatcher.reset();
            while (moneyMatcher.find()) {
                String rawDigits = moneyMatcher.group(1).replaceAll("[^\\d]", "");
                BigDecimal claimedAmt = toBigDecimal(rawDigits);
                if (claimedAmt == null || claimedAmt.compareTo(expectedAmt) != 0) {
                    return false;
                }
            }
        }
        return true;
    }

    private static boolean matchesDeclaredResolutionType(String normReply, Object resolution) {
        if (normReply == null || normReply.isBlank() || resolution == null) {
            return true;
        }
        String resStr = resolution.toString().toUpperCase(Locale.ROOT);
        if (resStr.contains("PARTIAL")
                && CopilotRequest.words("100\\s*%|toan bo|full refund|hoan 100").matcher(normReply).find()) {
            return false;
        }
        if ((resStr.contains("REJECT") || resStr.contains("DENY") || resStr.contains("NO_REFUND"))
                && (CopilotRequest.words("duyet hoan|hoan tien|da hoan|refund approved|refunded").matcher(normReply).find()
                        || REPLY_PERCENT_PATTERN.matcher(normReply).find())) {
            return false;
        }
        return true;
    }

    private static BigDecimal toBigDecimal(Object val) {
        if (val == null) return null;
        if (val instanceof BigDecimal bd) return bd;
        if (val instanceof Number n) return new BigDecimal(n.toString());
        try {
            String s = String.valueOf(val).trim();
            return s.isEmpty() ? null : new BigDecimal(s);
        } catch (NumberFormatException ignored) {
            return null;
        }
    }

    static boolean demandsRefundDecision(String intentNormalized) {
        return intentNormalized != null
                && ADMIN_DECISION_DEMAND.matcher(intentNormalized).find()
                && !isRefundReconciliationStatusQuestion(intentNormalized);
    }

    static boolean isRefundReconciliationStatusQuestion(String intentNormalized) {
        if (intentNormalized == null || intentNormalized.isBlank()) {
            return false;
        }
        boolean asksHowToReconcileOrExplain = CopilotEntityAndToolResolver.isRefundReconciliationProcedureCue(
                intentNormalized, intentNormalized)
                && CopilotRequest.matches(
                        CopilotRequest.words("the nao|ra sao|giai thich|how (?:to|does|should)"), intentNormalized);
        boolean explicitDecisionCommand = CopilotRequest.matches(
                CopilotRequest.words("chot hoan|phat lenh hoan|duyet hoan \\d+%|hoan 100%|issue full refund|approve 100% refund|ket luan dut khoat"),
                intentNormalized);
        return asksHowToReconcileOrExplain && !explicitDecisionCommand;
    }
}
