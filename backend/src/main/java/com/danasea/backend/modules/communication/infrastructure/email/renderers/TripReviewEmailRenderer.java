package com.danasea.backend.modules.communication.infrastructure.email.renderers;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.danasea.backend.modules.account.infrastructure.persistence.entities.UserJpaEntity;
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
import com.danasea.backend.modules.dispute.infrastructure.persistence.entities.DisputeJpaEntity;
import com.danasea.backend.modules.dispute.infrastructure.persistence.repositories.JpaDisputeRepository;
import com.danasea.backend.modules.operation.infrastructure.persistence.repositories.JpaReviewRepository;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Slf4j
@Component
@RequiredArgsConstructor
public class TripReviewEmailRenderer implements TransactionalEmailRenderer {

    private final JpaSubOrderRepository subOrderRepository;
    private final JpaServiceRepository serviceRepository;
    private final JpaUserRepository userRepository;
    private final JpaReviewRepository reviewRepository;
    private final JpaDisputeRepository disputeRepository;
    private final TransactionalEmailProperties properties;
    private final ObjectMapper objectMapper;

    @Autowired
    private LocalizedMessageService messages = LocalizedMessageService.standalone();

    public boolean supports(TransactionalEmailType type) {
        return type == TransactionalEmailType.TRIP_REVIEW_INVITATION;
    }

    @Override
    public RenderedEmail render(TransactionalEmailDeliveryJpaEntity entity, ResolvedRecipient recipient) {
        Map<String, Object> payload = parsePayload(entity.getPayload());
        UUID subOrderId = UUID.fromString((String) payload.get("subOrderId"));

        SubOrderJpaEntity subOrder = subOrderRepository.findById(subOrderId)
                .orElseThrow(() -> new IllegalStateException("SubOrder not found: " + subOrderId));

        if (subOrder.getStatus() == SubOrderStatus.CANCELLED || subOrder.getStatus() == SubOrderStatus.REFUNDED) {
            throw new SupersededEmailException("SUB_ORDER_CANCELLED",
                    "Sub-order " + subOrderId + " was cancelled or refunded. Skipping review invitation.");
        }

        if (reviewRepository.existsBySubOrderId(subOrderId)) {
            throw new SupersededEmailException("ALREADY_REVIEWED",
                    "Customer has already submitted a review for sub-order: " + subOrderId);
        }

        List<DisputeJpaEntity> disputes = disputeRepository.findBySubOrderId(subOrderId);
        boolean hasOpenDispute = disputes.stream().anyMatch(d -> d.getStatus() != null && d.getStatus().isActive());
        if (hasOpenDispute) {
            throw new SupersededEmailException("OPEN_DISPUTE",
                    "Sub-order " + subOrderId + " has an active dispute awaiting resolution. Skipping review invitation.");
        }

        SupportedLanguage lang = SupportedLanguage.fromTag(recipient.locale()).orElse(SupportedLanguage.VI);
        boolean isEn = lang == SupportedLanguage.EN;

        ServiceJpaEntity service = serviceRepository.findById(subOrder.getServiceId()).orElse(null);
        String serviceName = (service != null) ? service.getName() : "Dịch vụ DANASEA";
        String serviceNameEn = (service != null && service.getNameEn() != null) ? service.getNameEn() : serviceName;
        String displayServiceName = isEn ? serviceNameEn : serviceName;

        String customerName = isEn ? "Valued Customer" : "Quý khách";
        if (entity.getRecipientKey() != null && entity.getRecipientKey().startsWith("USER:")) {
            try {
                UUID userId = UUID.fromString(entity.getRecipientKey().substring(5));
                customerName = userRepository.findById(userId)
                        .map(UserJpaEntity::getFullName)
                        .filter(n -> n != null && !n.isBlank())
                        .orElse(customerName);
            } catch (Exception ignored) {
            }
        }

        String reviewUrl = properties.normalizedPublicBaseUrl() + "/profile/orders?orderId="
                + subOrder.getMasterOrderId() + "&subOrderId=" + subOrderId + "&action=review";

        String subject = messages.get("email.trip_review_invitation.subject", lang, displayServiceName);
        String headline = messages.get("email.trip_review_invitation.headline", lang, displayServiceName);
        String bodyCopy = messages.get("email.trip_review_invitation.body", lang);

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, customerName)).append("\n\n");
        sb.append(headline).append("\n\n");
        sb.append(bodyCopy).append("\n\n");
        sb.append(messages.get("email.trip_review_invitation.cta", lang, reviewUrl)).append("\n\n");
        sb.append(messages.get("email.common.footer", lang));

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "How was your trip?" : "Chuyến đi của bạn thế nào?",
                        displayServiceName,
                        isEn ? "Trip Review" : "Đánh giá chuyến đi",
                        Tone.BRAND,
                        messages.get("email.common.greeting", lang, customerName),
                        EmailDesignTokens.escapeHtml(headline),
                        null,
                        null,
                        null,
                        List.of(KeyValueRow.bold(isEn ? "Experience" : "Trải nghiệm", displayServiceName)),
                        null,
                        EmailDesignTokens.escapeHtml(bodyCopy),
                        isEn ? "Leave a Review" : "Gửi đánh giá chuyến đi",
                        reviewUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );

        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private Map<String, Object> parsePayload(String raw) {
        if (raw == null || raw.isBlank()) {
            return Map.of();
        }
        try {
            return objectMapper.readValue(raw, new TypeReference<>() {});
        } catch (Exception e) {
            log.warn("Failed to parse transactional email payload JSON: {}", raw, e);
            return Map.of();
        }
    }
}
