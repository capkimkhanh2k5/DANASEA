package com.danasea.backend.modules.order.infrastructure.jobs;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.danasea.backend.modules.communication.application.email.EmailRequest;
import com.danasea.backend.modules.communication.application.email.TransactionalEmailPort;
import com.danasea.backend.modules.communication.domain.models.EmailDeliveryMode;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
import com.danasea.backend.modules.communication.infrastructure.email.TransactionalEmailProperties;
import com.danasea.backend.modules.order.application.RefundProcessingService;
import com.danasea.backend.modules.order.domain.models.RefundReason;
import com.danasea.backend.modules.order.domain.models.RefundStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.RefundJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Component
@RequiredArgsConstructor
@Slf4j
public class RefundProcessingJob {

    private static final String FINANCE_RECIPIENT = "OPS:FINANCE";
    private final JpaRefundRepository refundRepository;
    private final RefundProcessingService refundProcessingService;
    private final TransactionalEmailProperties emailProperties;

    @Autowired(required = false)
    private TransactionalEmailPort transactionalEmailPort;

    @Scheduled(fixedDelayString = "${app.scheduler.refund-processing-delay:30s}")
    public void processPendingRefunds() {
        List<RefundJpaEntity> pendingRefunds = refundRepository
                .findForAutomaticProcessing(RefundStatus.PENDING, RefundProcessingService.MAX_RETRIES,
                        RefundProcessingService.MANUAL_REVIEW_REQUIRED);

        if (pendingRefunds.isEmpty()) {
            return;
        }

        log.info("Found {} pending refund(s) to process", pendingRefunds.size());
        for (RefundJpaEntity refund : pendingRefunds) {
            if (refund.getNextAttemptAt() != null && refund.getNextAttemptAt().isAfter(OffsetDateTime.now())) {
                continue;
            }
            try {
                refundProcessingService.processRefund(refund.getId());
            } catch (Exception ex) {
                log.error("Unhandled error in RefundProcessingJob for refund {}: {}",
                        refund.getId(), ex.getMessage(), ex);
            }
        }
    }

    @Scheduled(fixedDelayString = "${app.scheduler.refund-overdue-check-delay:5m}")
    public void recoverExhaustedWeatherRefunds() {
        var candidates = refundRepository.findExhaustedRefundsForContextRecovery(RefundStatus.PENDING,
                RefundReason.WEATHER, RefundProcessingService.MAX_RETRIES, RefundProcessingService.CONTEXT_REVIEW,
                OffsetDateTime.now(), PageRequest.of(0, 10));
        for (var refundId : candidates) {
            try {
                refundProcessingService.recoverExhaustedWeatherRefund(refundId);
            } catch (RuntimeException ex) {
                log.error("Unable to recover original payment context for refund {}", refundId, ex);
            }
        }
    }

    @Scheduled(fixedDelayString = "${app.scheduler.refund-overdue-check-delay:5m}")
    @Transactional
    public void checkOverdueRefunds() {
        EmailDeliveryMode mode = emailProperties.getDeliveryMode();
        if (transactionalEmailPort == null || mode == EmailDeliveryMode.OFF) {
            return;
        }
        OffsetDateTime now = OffsetDateTime.now();
        List<RefundJpaEntity> overdueRefunds = refundRepository
                .findOverdueWithoutAlert(RefundStatus.PENDING, now.minusHours(24),
                        TransactionalEmailType.REFUND_NEEDS_ATTENTION, mode, FINANCE_RECIPIENT);

        int newlyNotified = 0;
        for (RefundJpaEntity refund : overdueRefunds) {
            boolean enqueued = transactionalEmailPort.enqueue(new EmailRequest(
                    TransactionalEmailType.REFUND_NEEDS_ATTENTION,
                    "refund:" + refund.getId() + ":overdue",
                    FINANCE_RECIPIENT, now, now, null, 1,
                    Map.of(
                            "refundId", refund.getId().toString(),
                            "reason", "OVERDUE",
                            "lastError", refund.getLastError() != null ? refund.getLastError() : "PENDING_MORE_THAN_24H",
                            "amount", refund.getAmount() != null ? refund.getAmount() : 0
                    )
            ));
            if (enqueued) {
                newlyNotified++;
            }
        }
        if (newlyNotified > 0) {
            log.info("Enqueued finance alerts for {} overdue pending refund(s)", newlyNotified);
        }
    }
}
