package com.danasea.backend.modules.order.application.services;

import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import com.danasea.backend.modules.dispute.domain.models.DisputeStatus;
import com.danasea.backend.modules.dispute.infrastructure.persistence.repositories.JpaDisputeRepository;
import com.danasea.backend.modules.order.domain.exceptions.OrderNotFoundException;
import com.danasea.backend.modules.order.domain.models.MasterOrderStatus;
import com.danasea.backend.modules.order.domain.models.RefundStatus;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.RefundJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderDisruptionRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.service.domain.models.SlotStatus;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * Spring-proxied transactional worker executing single-sub-order state transitions
 * (COMPLETED and NO_SHOW) using master-first pessimistic locking to prevent deadlocks
 * with Reschedule and RequestRefund flows.
 */
@Slf4j
@Service
public class SubOrderAutoTransitionWorker {

    public static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final JpaSubOrderRepository subOrderRepository;
    private final JpaMasterOrderRepository masterOrderRepository;
    private final JpaServiceSlotRepository slotRepository;
    private final JpaDisputeRepository disputeRepository;
    private final JpaRefundRepository refundRepository;
    private final JpaSubOrderDisruptionRepository disruptionRepository;
    private final RescheduleSupport rescheduleSupport;
    private final Supplier<AuditLogInternalApi> fallbackAuditSupplier;

    @Autowired(required = false)
    private AuditLogInternalApi auditLogInternalApi;

    @Autowired
    public SubOrderAutoTransitionWorker(
            JpaSubOrderRepository subOrderRepository,
            JpaMasterOrderRepository masterOrderRepository,
            JpaServiceSlotRepository slotRepository,
            JpaDisputeRepository disputeRepository,
            JpaRefundRepository refundRepository,
            JpaSubOrderDisruptionRepository disruptionRepository,
            RescheduleSupport rescheduleSupport) {
        this.subOrderRepository = subOrderRepository;
        this.masterOrderRepository = masterOrderRepository;
        this.slotRepository = slotRepository;
        this.disputeRepository = disputeRepository;
        this.refundRepository = refundRepository;
        this.disruptionRepository = disruptionRepository;
        this.rescheduleSupport = rescheduleSupport;
        this.fallbackAuditSupplier = null;
    }

    /**
     * Legacy fallback constructor for direct Mockito unit tests instantiating
     * AutoCompleteSubOrdersUseCase without a Spring context.
     */
    public SubOrderAutoTransitionWorker(
            JpaSubOrderRepository subOrderRepository,
            JpaMasterOrderRepository masterOrderRepository,
            JpaServiceSlotRepository slotRepository,
            JpaDisputeRepository disputeRepository,
            JpaRefundRepository refundRepository,
            JpaSubOrderDisruptionRepository disruptionRepository,
            Supplier<AuditLogInternalApi> fallbackAuditSupplier) {
        this.subOrderRepository = subOrderRepository;
        this.masterOrderRepository = masterOrderRepository;
        this.slotRepository = slotRepository;
        this.disputeRepository = disputeRepository;
        this.refundRepository = refundRepository;
        this.disruptionRepository = disruptionRepository;
        this.rescheduleSupport = null;
        this.fallbackAuditSupplier = fallbackAuditSupplier;
    }

    public record SlotTimingEligibility(ServiceSlotJpaEntity slot, OffsetDateTime slotEndDateTime) {}

    public record CompleteCheckResult(
            boolean eligible,
            boolean markAsRefunded,
            ServiceSlotJpaEntity slot,
            OffsetDateTime slotEndDateTime
    ) {
        static CompleteCheckResult ineligible() {
            return new CompleteCheckResult(false, false, null, null);
        }

        static CompleteCheckResult markRefunded() {
            return new CompleteCheckResult(false, true, null, null);
        }
    }

    private record LockedSubOrder(MasterOrderJpaEntity master, SubOrderJpaEntity sub) {}

    @Transactional
    public boolean completeSingleSubOrder(UUID subOrderId, OffsetDateTime now) {
        Optional<LockedSubOrder> lockedOpt = lockMasterThenSubOrder(subOrderId);
        if (lockedOpt.isEmpty()) {
            return false;
        }
        LockedSubOrder locked = lockedOpt.get();
        SubOrderJpaEntity subOrder = locked.sub();

        CompleteCheckResult check = evaluateCompleteEligibility(subOrder, now);
        if (check.markAsRefunded()) {
            if (subOrder.getStatus() != SubOrderStatus.REFUNDED) {
                subOrder.setStatus(SubOrderStatus.REFUNDED);
                subOrderRepository.save(subOrder);
            }
            return false;
        }
        if (!check.eligible()) {
            return false;
        }

        subOrder.setStatus(SubOrderStatus.COMPLETED);
        subOrderRepository.save(subOrder);

        recalculateMasterOrderStatus(subOrder, locked.master());

        AuditLogInternalApi auditApi = resolveAuditLogApi();
        if (auditApi != null) {
            auditApi.recordTransactionalAuditLog(
                    null,
                    "AUTO_COMPLETE_SUB_ORDER",
                    "SUB_ORDER",
                    subOrder.getId(),
                    String.format("{\"slotId\":\"%s\",\"slotEnd\":\"%s\",\"completedAt\":\"%s\"}",
                            check.slot().getId(), check.slotEndDateTime(), now));
        }

        log.info("AUTO_COMPLETE_SUCCESS: SubOrder {} successfully completed at {}", subOrderId, now);
        return true;
    }

    @Transactional
    public boolean markSingleNoShow(UUID subOrderId, OffsetDateTime now) {
        Optional<LockedSubOrder> lockedOpt = lockMasterThenSubOrder(subOrderId);
        if (lockedOpt.isEmpty()) {
            return false;
        }
        LockedSubOrder locked = lockedOpt.get();
        SubOrderJpaEntity subOrder = locked.sub();

        Optional<SlotTimingEligibility> checkOpt = evaluateNoShowEligibility(subOrder, now);
        if (checkOpt.isEmpty()) {
            return false;
        }
        SlotTimingEligibility check = checkOpt.get();

        subOrder.setStatus(SubOrderStatus.NO_SHOW);
        subOrderRepository.save(subOrder);

        recalculateMasterOrderStatus(subOrder, locked.master());

        AuditLogInternalApi auditApi = resolveAuditLogApi();
        if (auditApi != null) {
            auditApi.recordTransactionalAuditLog(
                    null,
                    "MARK_SUB_ORDER_NO_SHOW",
                    "SUB_ORDER",
                    subOrder.getId(),
                    String.format(
                            "{\"slotId\":\"%s\",\"reason\":\"Customer did not check in\",\"markedAt\":\"%s\"}",
                            check.slot().getId(), now));
        }

        log.info("NO_SHOW_MARKED: SubOrder {} marked as NO_SHOW (slotEnd: {})", subOrderId, check.slotEndDateTime());
        return true;
    }

    public CompleteCheckResult evaluateCompleteEligibility(SubOrderJpaEntity subOrder, OffsetDateTime now) {
        if (subOrder == null || subOrder.getId() == null) {
            return CompleteCheckResult.ineligible();
        }
        UUID subOrderId = subOrder.getId();

        // 1. Kiểm tra trạng thái và điều kiện check-in
        if (subOrder.getStatus() != SubOrderStatus.CHECKED_IN || subOrder.getCheckedInAt() == null) {
            return CompleteCheckResult.ineligible();
        }

        // Căn cứ vào slot đã đăng ký gốc (slotId)
        UUID registeredSlotId = subOrder.getSlotId();
        if (registeredSlotId == null) {
            log.warn("SubOrder {} has null slotId, skipping auto-completion", subOrderId);
            return CompleteCheckResult.ineligible();
        }

        // 2. Tra cứu Slot gốc để xác định mốc kết thúc ca đã đăng ký
        var slotOpt = slotRepository.findById(registeredSlotId);
        if (slotOpt.isEmpty()) {
            log.warn("Service slot {} not found for SubOrder {}", registeredSlotId, subOrderId);
            return CompleteCheckResult.ineligible();
        }

        ServiceSlotJpaEntity slot = slotOpt.get();
        OffsetDateTime slotEndDateTime = computeSlotEndDateTime(slot);
        if (slotEndDateTime == null) {
            log.warn("Service slot {} has incomplete timing data for SubOrder {}", slot.getId(), subOrderId);
            return CompleteCheckResult.ineligible();
        }

        if (now.isBefore(slotEndDateTime)) {
            return CompleteCheckResult.ineligible();
        }

        // Late Check-in Guard: Không hoàn thành nếu thời điểm quét check-in bị quét sau khi ca đã kết thúc
        if (subOrder.getCheckedInAt().isAfter(slotEndDateTime)) {
            log.warn(
                    "SubOrder {} checkedInAt ({}) is after slotEndDateTime ({})! Suspicious post-closure scan, skipping auto-completion.",
                    subOrderId, subOrder.getCheckedInAt(), slotEndDateTime);
            return CompleteCheckResult.ineligible();
        }

        // 4. Kiểm tra Dispute đang mở hoặc đang xem xét
        boolean hasActiveDispute = disputeRepository.existsBySubOrderIdAndStatusIn(
                subOrderId,
                List.of(DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW));
        if (hasActiveDispute) {
            log.info("SubOrder {} has active dispute, skipping auto-completion", subOrderId);
            return CompleteCheckResult.ineligible();
        }

        // 5. Kiểm tra Refund toàn diện (Pending & Processed Full Refund)
        boolean hasPendingRefund = refundRepository.existsBySubOrderIdAndStatusIn(
                subOrderId,
                List.of(RefundStatus.PENDING));
        if (hasPendingRefund) {
            log.info("SubOrder {} has pending refund, skipping auto-completion", subOrderId);
            return CompleteCheckResult.ineligible();
        }

        List<RefundJpaEntity> subOrderRefunds = refundRepository.findBySubOrderId(subOrderId);
        if (subOrderRefunds != null && !subOrderRefunds.isEmpty()) {
            BigDecimal totalProcessedRefund = subOrderRefunds.stream()
                    .filter(r -> r.getStatus() == RefundStatus.PROCESSED)
                    .map(r -> r.getAmount() != null ? r.getAmount() : BigDecimal.ZERO)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);

            BigDecimal finalAmount = subOrder.getFinalAmount() != null ? subOrder.getFinalAmount() : BigDecimal.ZERO;
            if (finalAmount.compareTo(BigDecimal.ZERO) > 0 && totalProcessedRefund.compareTo(finalAmount) >= 0) {
                log.info(
                        "SubOrder {} has 100% processed refund ({}), skipping auto-completion and ensuring REFUNDED status",
                        subOrderId, totalProcessedRefund);
                return CompleteCheckResult.markRefunded();
            }
        }

        // 6. Kiểm tra Disruption đang chờ quyết định
        boolean hasActiveDisruption = disruptionRepository.findBySubOrderIdAndStatus(subOrderId, "AWAITING_DECISION")
                .isPresent();
        if (hasActiveDisruption) {
            log.info("SubOrder {} has active disruption awaiting decision, skipping auto-completion", subOrderId);
            return CompleteCheckResult.ineligible();
        }

        return new CompleteCheckResult(true, false, slot, slotEndDateTime);
    }

    public Optional<SlotTimingEligibility> evaluateNoShowEligibility(SubOrderJpaEntity subOrder, OffsetDateTime now) {
        if (subOrder == null || subOrder.getId() == null) {
            return Optional.empty();
        }
        UUID subOrderId = subOrder.getId();

        if (subOrder.getStatus() != SubOrderStatus.CONFIRMED || subOrder.getCheckedInAt() != null) {
            return Optional.empty();
        }
        if (subOrder.getSlotId() == null) {
            return Optional.empty();
        }

        // Nếu đơn con đã có lý do hủy (hủy do vendor, thời tiết, sự cố) -> Tuyệt đối không đánh dấu NO_SHOW
        if (subOrder.getCancellationReason() != null) {
            return Optional.empty();
        }

        var slotOpt = slotRepository.findById(subOrder.getSlotId());
        if (slotOpt.isEmpty()) {
            return Optional.empty();
        }
        ServiceSlotJpaEntity slot = slotOpt.get();
        OffsetDateTime slotEndDateTime = computeSlotEndDateTime(slot);
        if (slotEndDateTime == null) {
            return Optional.empty();
        }

        if (now.isBefore(slotEndDateTime)) {
            return Optional.empty();
        }

        if (slot.getStatus() == SlotStatus.CANCELLED) {
            // Ca bị hủy bởi nhà cung cấp/hệ thống (thời tiết xấu, sự cố) -> Tuyệt đối không đánh dấu NO_SHOW
            return Optional.empty();
        }

        // Không đánh dấu NO_SHOW nếu đơn đã có yêu cầu hoàn tiền hoặc hoàn tiền đã xử lý
        if (refundRepository.existsBySubOrderId(subOrderId)) {
            return Optional.empty();
        }

        // Kiểm tra không có Dispute hay Disruption đang chờ
        boolean hasActiveDispute = disputeRepository.existsBySubOrderIdAndStatusIn(
                subOrderId, List.of(DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW));
        boolean hasActiveDisruption = disruptionRepository
                .findBySubOrderIdAndStatus(subOrderId, "AWAITING_DECISION").isPresent();
        if (hasActiveDispute || hasActiveDisruption) {
            return Optional.empty();
        }

        return Optional.of(new SlotTimingEligibility(slot, slotEndDateTime));
    }

    public static OffsetDateTime computeSlotEndDateTime(ServiceSlotJpaEntity slot) {
        if (slot == null || slot.getDate() == null || slot.getStartTime() == null || slot.getEndTime() == null) {
            return null;
        }
        LocalDate slotDate = slot.getDate();
        LocalTime startTime = slot.getStartTime();
        LocalTime endTime = slot.getEndTime();
        LocalDate endDate = endTime.isBefore(startTime) ? slotDate.plusDays(1) : slotDate;
        return LocalDateTime.of(endDate, endTime).atZone(VIETNAM_ZONE).toOffsetDateTime();
    }

    public void updateMasterOrderStatus(UUID masterOrderId) {
        recalculateMasterOrderStatus(null, null, masterOrderId);
    }

    private Optional<LockedSubOrder> lockMasterThenSubOrder(UUID subOrderId) {
        if (subOrderId == null) {
            return Optional.empty();
        }
        if (rescheduleSupport != null) {
            try {
                RescheduleSupport.LockedOrder locked = rescheduleSupport.lock(subOrderId);
                return Optional.of(new LockedSubOrder(locked.master(), locked.sub()));
            } catch (OrderNotFoundException ex) {
                return Optional.empty();
            }
        }

        // Fallback path only used by non-Spring unit tests without RescheduleSupport.
        Optional<UUID> masterIdOpt = subOrderRepository.findMasterOrderIdById(subOrderId);
        if (masterIdOpt.isPresent()) {
            MasterOrderJpaEntity lockedMaster = masterOrderRepository.findByIdForUpdate(masterIdOpt.get()).orElse(null);
            Optional<SubOrderJpaEntity> subOpt = subOrderRepository.findByIdForUpdate(subOrderId);
            return subOpt.map(sub -> new LockedSubOrder(lockedMaster, sub));
        }

        return subOrderRepository.findByIdForUpdate(subOrderId)
                .map(sub -> new LockedSubOrder(null, sub));
    }

    private void recalculateMasterOrderStatus(SubOrderJpaEntity transitionedSubOrder, MasterOrderJpaEntity prelockedMaster) {
        UUID masterOrderId = prelockedMaster != null ? prelockedMaster.getId()
                : (transitionedSubOrder != null ? transitionedSubOrder.getMasterOrderId() : null);
        recalculateMasterOrderStatus(transitionedSubOrder, prelockedMaster, masterOrderId);
    }

    private void recalculateMasterOrderStatus(
            SubOrderJpaEntity transitionedSubOrder,
            MasterOrderJpaEntity prelockedMaster,
            UUID masterOrderId) {
        if (masterOrderId == null) {
            return;
        }

        MasterOrderJpaEntity masterOrder = prelockedMaster;
        if (masterOrder == null) {
            var masterOrderOpt = masterOrderRepository.findByIdForUpdate(masterOrderId);
            if (masterOrderOpt.isEmpty()) {
                return;
            }
            masterOrder = masterOrderOpt.get();
        }

        if (masterOrder.getStatus() == MasterOrderStatus.CANCELLED) {
            // Không ghi đè trạng thái CANCELLED
            return;
        }

        List<SubOrderJpaEntity> allSubs = subOrderRepository.findByMasterOrderId(masterOrderId);
        if (allSubs == null || allSubs.isEmpty()) {
            return;
        }

        long completedCount = 0;
        long partiallyRefundedCount = 0;
        boolean allTerminal = true;
        for (SubOrderJpaEntity sub : allSubs) {
            SubOrderStatus effectiveStatus = (transitionedSubOrder != null && Objects.equals(sub.getId(), transitionedSubOrder.getId()))
                    ? transitionedSubOrder.getStatus()
                    : sub.getStatus();
            if (effectiveStatus == SubOrderStatus.COMPLETED) {
                completedCount++;
            } else if (effectiveStatus == SubOrderStatus.PARTIALLY_REFUNDED) {
                partiallyRefundedCount++;
            }
            if (effectiveStatus == null || !effectiveStatus.isTerminal()) {
                allTerminal = false;
            }
        }

        if (allTerminal) {
            if (completedCount == allSubs.size()) {
                masterOrder.setStatus(MasterOrderStatus.COMPLETED);
            } else if (completedCount > 0 || partiallyRefundedCount > 0) {
                masterOrder.setStatus(MasterOrderStatus.PARTIALLY_COMPLETED);
            } else {
                masterOrder.setStatus(MasterOrderStatus.CANCELLED);
            }
        } else if (completedCount > 0 || partiallyRefundedCount > 0) {
            masterOrder.setStatus(MasterOrderStatus.PARTIALLY_COMPLETED);
        }

        masterOrderRepository.save(masterOrder);
        log.info("MasterOrder {} status updated to {}", masterOrderId, masterOrder.getStatus());
    }

    private AuditLogInternalApi resolveAuditLogApi() {
        if (auditLogInternalApi != null) {
            return auditLogInternalApi;
        }
        return fallbackAuditSupplier != null ? fallbackAuditSupplier.get() : null;
    }
}
