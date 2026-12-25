package com.danasea.backend.modules.communication.infrastructure.email.renderers;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.danasea.backend.modules.account.infrastructure.persistence.repositories.JpaUserRepository;
import com.danasea.backend.modules.communication.application.email.RenderedEmail;
import com.danasea.backend.modules.communication.application.email.ResolvedRecipient;
import com.danasea.backend.modules.communication.application.email.TransactionalEmailRenderer;
import com.danasea.backend.modules.communication.domain.exceptions.SupersededEmailException;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
import com.danasea.backend.modules.communication.infrastructure.email.TransactionalEmailProperties;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailComponents.KeyValueRow;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens.Tone;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailTemplates;
import com.danasea.backend.modules.communication.infrastructure.email.entities.TransactionalEmailDeliveryJpaEntity;
import com.danasea.backend.modules.order.domain.models.RefundStatus;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRescheduleProposalRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import lombok.extern.slf4j.Slf4j;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Slf4j
@Component
public class TripChangeEmailRenderer implements TransactionalEmailRenderer {

    private final JpaMasterOrderRepository masterOrderRepository;
    private final JpaSubOrderRepository subOrderRepository;
    private final JpaServiceRepository serviceRepository;
    private final JpaServiceSlotRepository serviceSlotRepository;
    private final JpaRefundRepository refundRepository;
    private final JpaSubOrderRescheduleProposalRepository proposalRepository;
    private final JpaUserRepository userRepository;
    private final TransactionalEmailProperties properties;
    private final ObjectMapper objectMapper;

    @Autowired
    private LocalizedMessageService messages = LocalizedMessageService.standalone();

    public TripChangeEmailRenderer(
            JpaMasterOrderRepository masterOrderRepository,
            JpaSubOrderRepository subOrderRepository,
            JpaServiceRepository serviceRepository,
            JpaServiceSlotRepository serviceSlotRepository,
            JpaRefundRepository refundRepository,
            JpaSubOrderRescheduleProposalRepository proposalRepository,
            JpaUserRepository userRepository,
            TransactionalEmailProperties properties,
            ObjectMapper objectMapper) {
        this.masterOrderRepository = masterOrderRepository;
        this.subOrderRepository = subOrderRepository;
        this.serviceRepository = serviceRepository;
        this.serviceSlotRepository = serviceSlotRepository;
        this.refundRepository = refundRepository;
        this.proposalRepository = proposalRepository;
        this.userRepository = userRepository;
        this.properties = properties;
        this.objectMapper = objectMapper;
    }

    public boolean supports(TransactionalEmailType type) {
        return type == TransactionalEmailType.TRIP_RED_ALERT
                || type == TransactionalEmailType.TRIP_CANCELLED
                || type == TransactionalEmailType.TRIP_DISRUPTION_DECISION
                || type == TransactionalEmailType.TRIP_RESCHEDULE_PROPOSED
                || type == TransactionalEmailType.TRIP_RESCHEDULED
                || type == TransactionalEmailType.TRIP_MEETING_CHANGED
                || type == TransactionalEmailType.OPS_DISRUPTION_ALERT;
    }

    @Override
    public RenderedEmail render(TransactionalEmailDeliveryJpaEntity entity, ResolvedRecipient recipient) {
        SupportedLanguage lang = SupportedLanguage.fromTag(recipient.locale()).orElse(SupportedLanguage.VI);
        Map<String, Object> payload = parsePayload(entity.getPayload());

        return switch (entity.getType()) {
            case TRIP_RED_ALERT -> renderRedAlert(entity, recipient, payload, lang);
            case TRIP_CANCELLED -> renderTripCancelled(entity, recipient, payload, lang);
            case TRIP_RESCHEDULE_PROPOSED -> renderRescheduleProposed(entity, recipient, payload, lang);
            case TRIP_RESCHEDULED -> renderRescheduled(entity, recipient, payload, lang);
            case TRIP_MEETING_CHANGED -> renderMeetingChanged(entity, recipient, payload, lang);
            case OPS_DISRUPTION_ALERT -> renderOpsDisruptionAlert(entity, recipient, payload, lang);
            case TRIP_DISRUPTION_DECISION -> renderDisruptionDecision(entity, recipient, payload, lang);
            default -> throw new IllegalArgumentException("Unsupported email type for TripChangeEmailRenderer: " + entity.getType());
        };
    }

    private RenderedEmail renderRedAlert(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        String slotIdStr = (String) payload.get("slotId");
        UUID slotId = (slotIdStr != null) ? UUID.fromString(slotIdStr) : parseSlotIdFromBusinessKey(entity.getBusinessKey());

        UUID customerId = parseCustomerId(entity.getRecipientKey());
        if (slotId != null && customerId != null) {
            List<SubOrderJpaEntity> activeSubs = subOrderRepository.findBySlotId(slotId).stream()
                    .filter(s -> customerId.equals(resolveCustomerId(s)) && s.getStatus() == SubOrderStatus.CONFIRMED)
                    .toList();
            if (activeSubs.isEmpty()) {
                throw new SupersededEmailException(
                        "SUPERSEDED_BY_CANCELLATION",
                        "Customer " + customerId + " has no active sub-orders remaining on slot " + slotId
                );
            }
        }

        boolean isEn = lang == SupportedLanguage.EN;
        String serviceName = safeString(payload.get("serviceName"), isEn ? "DANASEA Experience" : "Dịch vụ DANASEA");
        String warning = safeString(payload.get("warning"), "");
        String date = safeString(payload.get("date"), "");
        String startTime = safeString(payload.get("startTime"), "");

        String subject = messages.get("email.trip_red_alert.subject", lang, serviceName);
        String recipientName = resolveRecipientName(customerId, lang);
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/profile/orders";

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(messages.get("email.trip_red_alert.headline", lang, serviceName)).append("\n\n");
        if (!date.isBlank() || !startTime.isBlank()) {
            sb.append(messages.get("email.trip_red_alert.departure", lang, date, startTime)).append("\n");
        }
        if (!warning.isBlank()) {
            sb.append(messages.get("email.trip_red_alert.warning", lang, warning)).append("\n\n");
        }
        sb.append(messages.get("email.trip_red_alert.instructions", lang)).append("\n\n");
        sb.append(messages.get("email.trip_red_alert.cta", lang, ctaUrl)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        List<KeyValueRow> rows = new ArrayList<>();
        rows.add(KeyValueRow.bold(isEn ? "Experience" : "Dịch vụ", serviceName));
        if (!date.isBlank() || !startTime.isBlank()) {
            rows.add(KeyValueRow.of(isEn ? "Scheduled departure" : "Khởi hành dự kiến", (startTime + " " + date).trim()));
        }
        if (!warning.isBlank()) {
            rows.add(KeyValueRow.of(isEn ? "Weather notice" : "Cảnh báo", warning));
        }

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "Weather safety alert" : "Cảnh báo an toàn thời tiết",
                        serviceName + (warning.isBlank() ? "" : " · " + warning),
                        isEn ? "Red Weather Alert" : "Cảnh báo Đỏ",
                        Tone.DANGER,
                        messages.get("email.common.greeting", lang, recipientName),
                        EmailDesignTokens.escapeHtml(messages.get("email.trip_red_alert.headline", lang, serviceName)),
                        isEn ? "Action recommended" : "Lưu ý an toàn",
                        EmailDesignTokens.escapeHtml(messages.get("email.trip_red_alert.instructions", lang)),
                        Tone.DANGER,
                        rows,
                        isEn ? "Trip details" : "Thông tin chuyến đi",
                        null,
                        isEn ? "Check Trip Status" : "Kiểm tra trạng thái chuyến đi",
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderTripCancelled(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String serviceName = safeString(payload.get("serviceName"), isEn ? "DANASEA Experience" : "Dịch vụ DANASEA");
        String reason = safeString(payload.get("reason"), "");
        boolean isVendor = Boolean.TRUE.equals(payload.get("isVendor"));

        UUID customerId = parseCustomerId(entity.getRecipientKey());
        String recipientName = resolveRecipientName(customerId, lang);

        if (isVendor) {
            String subject = messages.get("email.vendor_trip_cancelled.subject", lang, serviceName);
            String ctaUrl = properties.normalizedPublicBaseUrl() + "/vendor/orders";
            StringBuilder sb = new StringBuilder();
            sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
            sb.append(messages.get("email.vendor_trip_cancelled.headline", lang, serviceName)).append("\n\n");
            if (!reason.isBlank()) {
                sb.append(messages.get("email.trip_cancelled.reason", lang, reason)).append("\n\n");
            }
            sb.append(messages.get("email.vendor_trip_cancelled.cta", lang, ctaUrl)).append("\n\n");
            sb.append(messages.get("email.common.signature", lang));

            List<KeyValueRow> rows = new ArrayList<>();
            rows.add(KeyValueRow.bold(isEn ? "Experience" : "Dịch vụ", serviceName));
            if (!reason.isBlank()) {
                rows.add(KeyValueRow.of(isEn ? "Reason" : "Lý do hủy", reason));
            }

            String htmlBody = EmailTemplates.structuredInfo(
                    new EmailTemplates.StructuredInfoView(
                            isEn ? "Departure cancelled" : "Ca khởi hành đã hủy",
                            serviceName,
                            isEn ? "Cancelled" : "Đã hủy ca",
                            Tone.DANGER,
                            messages.get("email.common.greeting", lang, recipientName),
                            EmailDesignTokens.escapeHtml(messages.get("email.vendor_trip_cancelled.headline", lang, serviceName)),
                            null,
                            null,
                            null,
                            rows,
                            isEn ? "Cancellation details" : "Chi tiết hủy ca",
                            null,
                            isEn ? "View Affected Orders" : "Xem đơn hàng bị ảnh hưởng",
                            ctaUrl,
                            properties.getSupportPhone(),
                            properties.effectiveSupportEmail(),
                            lang
                    )
            );
            return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
        }

        String subject = messages.get("email.trip_cancelled.subject", lang, serviceName);

        boolean hasProcessedRefund = false;
        boolean hasPendingRefund = false;
        Object subOrderIdsObj = payload.get("subOrderIds");
        if (subOrderIdsObj instanceof List<?> list) {
            for (Object item : list) {
                if (item != null) {
                    try {
                        UUID subId = UUID.fromString(item.toString());
                        var refunds = refundRepository.findBySubOrderId(subId);
                        for (var r : refunds) {
                            if (r.getStatus() == RefundStatus.PROCESSED) {
                                hasProcessedRefund = true;
                            } else if (r.getStatus() == RefundStatus.PENDING) {
                                hasPendingRefund = true;
                            }
                        }
                    } catch (Exception ignored) {}
                }
            }
        }
        String payloadRefundId = (String) payload.get("refundId");
        if (payloadRefundId != null) {
            try {
                UUID rId = UUID.fromString(payloadRefundId);
                var rOpt = refundRepository.findById(rId);
                if (rOpt.isPresent()) {
                    if (rOpt.get().getStatus() == RefundStatus.PROCESSED) {
                        hasProcessedRefund = true;
                    } else if (rOpt.get().getStatus() == RefundStatus.PENDING) {
                        hasPendingRefund = true;
                    }
                }
            } catch (Exception ignored) {}
        }

        String refundMsgKey = hasProcessedRefund
                ? "email.trip_cancelled.refund_processed"
                : (hasPendingRefund ? "email.trip_cancelled.refund_processing" : "email.trip_cancelled.non_refundable");
        String refundSummary = messages.get(refundMsgKey, lang);
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/profile/orders";

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(messages.get("email.trip_cancelled.headline", lang, serviceName)).append("\n\n");
        sb.append(messages.get("email.trip_cancelled.do_not_go", lang)).append("\n\n");
        if (!reason.isBlank()) {
            sb.append(messages.get("email.trip_cancelled.reason", lang, reason)).append("\n\n");
        }
        sb.append(refundSummary).append("\n\n");
        sb.append(messages.get("email.trip_cancelled.cta", lang, ctaUrl)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        List<KeyValueRow> rows = new ArrayList<>();
        rows.add(KeyValueRow.bold(isEn ? "Experience" : "Dịch vụ", serviceName));
        if (!reason.isBlank()) {
            rows.add(KeyValueRow.of(isEn ? "Reason" : "Lý do hủy", reason));
        }
        rows.add(KeyValueRow.of(
                isEn ? "Refund status" : "Hoàn tiền",
                hasProcessedRefund
                        ? (isEn ? "Processed" : "Đã xử lý hoàn tiền")
                        : (hasPendingRefund ? (isEn ? "Processing" : "Đang xử lý hoàn tiền") : (isEn ? "Non-refundable" : "Không áp dụng hoàn tiền"))
        ));

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "Trip cancelled" : "Thông báo hủy chuyến",
                        serviceName + " · " + refundSummary,
                        isEn ? "Cancelled" : "Đã hủy chuyến",
                        Tone.DANGER,
                        messages.get("email.common.greeting", lang, recipientName),
                        EmailDesignTokens.escapeHtml(messages.get("email.trip_cancelled.headline", lang, serviceName)),
                        isEn ? "Do not go to the meeting point" : "Không di chuyển đến điểm hẹn",
                        EmailDesignTokens.escapeHtml(messages.get("email.trip_cancelled.do_not_go", lang)),
                        Tone.DANGER,
                        rows,
                        isEn ? "Cancellation summary" : "Chi tiết thông báo",
                        EmailDesignTokens.escapeHtml(refundSummary),
                        isEn ? "View Order & Refund Status" : "Xem chi tiết đơn & hoàn tiền",
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderRescheduleProposed(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        String proposalIdStr = (String) payload.get("proposalId");
        if (proposalIdStr != null) {
            try {
                UUID proposalId = UUID.fromString(proposalIdStr);
                var proposalOpt = proposalRepository.findById(proposalId);
                if (proposalOpt.isPresent()) {
                    var prop = proposalOpt.get();
                    if (!"PENDING".equalsIgnoreCase(prop.getStatus())) {
                        throw new SupersededEmailException("PROPOSAL_NO_LONGER_PENDING", "Proposal is in status " + prop.getStatus());
                    }
                    if (prop.getExpiresAt() != null && prop.getExpiresAt().isBefore(OffsetDateTime.now())) {
                        throw new SupersededEmailException("PROPOSAL_EXPIRED", "Proposal expired at " + prop.getExpiresAt());
                    }
                }
            } catch (SupersededEmailException e) {
                throw e;
            } catch (Exception ignored) {}
        }

        boolean isEn = lang == SupportedLanguage.EN;
        String serviceName = safeString(payload.get("serviceName"), isEn ? "DANASEA Experience" : "Dịch vụ DANASEA");
        String proposedDate = safeString(payload.get("proposedDate"), "");
        String proposedTime = safeString(payload.get("proposedTime"), "");
        String reason = safeString(payload.get("reason"), "");

        UUID customerId = parseCustomerId(entity.getRecipientKey());
        String recipientName = resolveRecipientName(customerId, lang);
        String subject = messages.get("email.trip_reschedule_proposed.subject", lang, serviceName);
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/profile/orders";

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(messages.get("email.trip_reschedule_proposed.headline", lang, serviceName)).append("\n\n");
        if (!proposedDate.isBlank() || !proposedTime.isBlank()) {
            sb.append(messages.get("email.trip_reschedule_proposed.new_time", lang, proposedDate, proposedTime)).append("\n");
        }
        if (!reason.isBlank()) {
            sb.append(messages.get("email.trip_reschedule_proposed.reason", lang, reason)).append("\n\n");
        }
        sb.append(messages.get("email.trip_reschedule_proposed.cta", lang, ctaUrl)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        List<KeyValueRow> rows = new ArrayList<>();
        rows.add(KeyValueRow.bold(isEn ? "Experience" : "Dịch vụ", serviceName));
        if (!proposedDate.isBlank() || !proposedTime.isBlank()) {
            rows.add(KeyValueRow.bold(isEn ? "Proposed schedule" : "Lịch đề xuất mới", (proposedTime + " " + proposedDate).trim()));
        }
        if (!reason.isBlank()) {
            rows.add(KeyValueRow.of(isEn ? "Reason" : "Lý do", reason));
        }

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "Reschedule proposal" : "Đề xuất đổi lịch chuyến đi",
                        serviceName + " · " + (proposedTime + " " + proposedDate).trim(),
                        isEn ? "Action Required" : "Cần phản hồi",
                        Tone.WARNING,
                        messages.get("email.common.greeting", lang, recipientName),
                        EmailDesignTokens.escapeHtml(messages.get("email.trip_reschedule_proposed.headline", lang, serviceName)),
                        null,
                        null,
                        null,
                        rows,
                        isEn ? "Proposed change" : "Thông tin đề xuất",
                        null,
                        isEn ? "Review & Confirm Schedule" : "Xem & Xác nhận lịch mới",
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderRescheduled(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String serviceName = safeString(payload.get("serviceName"), isEn ? "DANASEA Experience" : "Dịch vụ DANASEA");
        String newDate = safeString(payload.get("newDate"), "");
        String newTime = safeString(payload.get("newTime"), "");

        UUID customerId = parseCustomerId(entity.getRecipientKey());
        String recipientName = resolveRecipientName(customerId, lang);
        String subject = messages.get("email.trip_rescheduled.subject", lang, serviceName);
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/profile/orders";

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(messages.get("email.trip_rescheduled.headline", lang, serviceName)).append("\n\n");
        if (!newDate.isBlank() || !newTime.isBlank()) {
            sb.append(messages.get("email.trip_rescheduled.new_time", lang, newDate, newTime)).append("\n\n");
        }
        sb.append(messages.get("email.trip_rescheduled.cta", lang, ctaUrl)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        List<KeyValueRow> rows = new ArrayList<>();
        rows.add(KeyValueRow.bold(isEn ? "Experience" : "Dịch vụ", serviceName));
        if (!newDate.isBlank() || !newTime.isBlank()) {
            rows.add(KeyValueRow.bold(isEn ? "New departure" : "Giờ khởi hành mới", (newTime + " " + newDate).trim()));
        }

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "Trip schedule updated" : "Xác nhận đổi lịch thành công",
                        serviceName + " · " + (newTime + " " + newDate).trim(),
                        isEn ? "Rescheduled" : "Đã đổi lịch",
                        Tone.SUCCESS,
                        messages.get("email.common.greeting", lang, recipientName),
                        EmailDesignTokens.escapeHtml(messages.get("email.trip_rescheduled.headline", lang, serviceName)),
                        null,
                        null,
                        null,
                        rows,
                        isEn ? "Updated itinerary" : "Lịch trình mới",
                        null,
                        isEn ? "View Updated Ticket" : "Xem vé cập nhật",
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderMeetingChanged(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String serviceName = safeString(payload.get("serviceName"), isEn ? "DANASEA Experience" : "Dịch vụ DANASEA");
        String newLocation = safeString(payload.get("meetingPoint"),
                safeString(payload.get("locationName"), safeString(payload.get("address"), isEn ? "Updated on order" : "Xem trên đơn hàng")));

        UUID customerId = parseCustomerId(entity.getRecipientKey());
        String recipientName = resolveRecipientName(customerId, lang);
        String subject = messages.get("email.trip_meeting_changed.subject", lang, serviceName);
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/profile/orders";

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(messages.get("email.trip_meeting_changed.headline", lang, serviceName)).append("\n\n");
        sb.append(messages.get("email.trip_meeting_changed.location", lang, newLocation)).append("\n\n");
        sb.append(messages.get("email.trip_meeting_changed.cta", lang, ctaUrl)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        List<KeyValueRow> rows = List.of(
                KeyValueRow.bold(isEn ? "Experience" : "Dịch vụ", serviceName),
                KeyValueRow.bold(isEn ? "New meeting point" : "Điểm tập kết mới", newLocation)
        );

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "Meeting point updated" : "Cập nhật điểm tập kết",
                        serviceName + " · " + newLocation,
                        isEn ? "Updated" : "Cập nhật điểm hẹn",
                        Tone.WARNING,
                        messages.get("email.common.greeting", lang, recipientName),
                        EmailDesignTokens.escapeHtml(messages.get("email.trip_meeting_changed.headline", lang, serviceName)),
                        null,
                        null,
                        null,
                        rows,
                        isEn ? "Meeting point" : "Thông tin điểm hẹn",
                        null,
                        isEn ? "View Updated Ticket" : "Xem vé & điểm hẹn mới",
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderOpsDisruptionAlert(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String serviceName = safeString(payload.get("serviceName"), isEn ? "DANASEA Experience" : "Dịch vụ DANASEA");
        String stage = safeString(payload.get("stage"), isEn ? "ALERT" : "SỰ CỐ");
        String slotId = safeString(payload.get("slotId"), "N/A");

        String subject = messages.get("email.ops_disruption_alert.subject", lang, serviceName);
        String headline = messages.get("email.ops_disruption_alert.headline", lang);
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/admin/orders";

        StringBuilder sb = new StringBuilder();
        sb.append("[DANASEA Ops]\n\n");
        sb.append(headline).append("\n");
        sb.append(isEn ? "- Experience: " : "- Dịch vụ: ").append(serviceName).append("\n");
        sb.append(isEn ? "- Slot ID: " : "- Mã ca (Slot ID): ").append(slotId).append("\n");
        sb.append(isEn ? "- Stage / Severity: " : "- Giai đoạn / Mức độ: ").append(stage).append("\n\n");
        sb.append(ctaUrl).append("\n");

        List<KeyValueRow> rows = List.of(
                KeyValueRow.bold(isEn ? "Experience" : "Dịch vụ", serviceName),
                KeyValueRow.mono(isEn ? "Slot ID" : "Mã ca (Slot)", slotId),
                KeyValueRow.colored(isEn ? "Stage / Severity" : "Mức độ", stage, "#b42318")
        );

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "Departure disruption alert" : "Cảnh báo sự cố ca khởi hành",
                        serviceName + " · " + stage,
                        isEn ? "Ops · Weather" : "Vận hành · Sự cố",
                        Tone.DANGER,
                        null,
                        EmailDesignTokens.escapeHtml(headline),
                        null,
                        null,
                        null,
                        rows,
                        isEn ? "Disruption details" : "Thông tin ca khởi hành",
                        null,
                        isEn ? "Open Admin Orders" : "Mở Quản trị Đơn hàng & Sự cố",
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderDisruptionDecision(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String serviceName = safeString(payload.get("serviceName"), isEn ? "DANASEA Experience" : "Dịch vụ DANASEA");
        String subject = messages.get("email.trip_disruption_decision.subject", lang, serviceName);
        UUID customerId = parseCustomerId(entity.getRecipientKey());
        String recipientName = resolveRecipientName(customerId, lang);
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/profile/orders";

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(messages.get("email.trip_disruption_decision.headline", lang, serviceName)).append("\n\n");
        sb.append(messages.get("email.trip_disruption_decision.cta", lang, ctaUrl)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "Trip disruption update" : "Phương án xử lý chuyến đi",
                        serviceName,
                        isEn ? "Trip Update" : "Cập nhật chuyến đi",
                        Tone.WARNING,
                        messages.get("email.common.greeting", lang, recipientName),
                        EmailDesignTokens.escapeHtml(messages.get("email.trip_disruption_decision.headline", lang, serviceName)),
                        null,
                        null,
                        null,
                        List.of(KeyValueRow.bold(isEn ? "Experience" : "Dịch vụ", serviceName)),
                        null,
                        null,
                        isEn ? "View Trip Options" : "Xem phương án xử lý",
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private Map<String, Object> parsePayload(String json) {
        if (json == null || json.isBlank()) return Map.of();
        try {
            return objectMapper.readValue(json, new TypeReference<Map<String, Object>>() {});
        } catch (Exception e) {
            log.warn("Failed to parse JSON payload: {}", json, e);
            return Map.of();
        }
    }

    private static String safeString(Object value, String fallback) {
        if (value == null) return fallback;
        String str = value.toString().trim();
        return str.isEmpty() ? fallback : str;
    }

    private UUID parseCustomerId(String recipientKey) {
        if (recipientKey == null || !recipientKey.startsWith("USER:")) return null;
        try {
            return UUID.fromString(recipientKey.substring("USER:".length()).trim());
        } catch (Exception e) {
            return null;
        }
    }

    private UUID parseSlotIdFromBusinessKey(String businessKey) {
        if (businessKey == null) return null;
        String[] parts = businessKey.split(":");
        for (int i = 0; i < parts.length - 1; i++) {
            if ("slot".equalsIgnoreCase(parts[i])) {
                try {
                    return UUID.fromString(parts[i + 1]);
                } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private UUID resolveCustomerId(SubOrderJpaEntity subOrder) {
        if (subOrder.getMasterOrderId() != null) {
            return masterOrderRepository.findById(subOrder.getMasterOrderId())
                    .map(MasterOrderJpaEntity::getCustomerId)
                    .orElse(null);
        }
        return null;
    }

    private String resolveRecipientName(UUID userId, SupportedLanguage lang) {
        String fallback = lang == SupportedLanguage.EN ? "Valued Customer" : "Quý khách";
        if (userId == null) {
            return fallback;
        }
        return userRepository.findById(userId)
                .map(u -> u.getFullName())
                .filter(name -> name != null && !name.isBlank())
                .orElse(fallback);
    }
}
