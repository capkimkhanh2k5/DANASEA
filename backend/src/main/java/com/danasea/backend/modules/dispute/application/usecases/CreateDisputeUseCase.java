package com.danasea.backend.modules.dispute.application.usecases;

import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import com.danasea.backend.modules.communication.application.email.EmailRequest;
import com.danasea.backend.modules.communication.application.email.TransactionalEmailPort;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
import com.danasea.backend.modules.dispute.application.services.DisputeWindowService;
import com.danasea.backend.modules.dispute.application.services.DisputeWindowService.DisputeWindow;
import com.danasea.backend.modules.dispute.domain.exceptions.DisputePeriodExpiredException;
import com.danasea.backend.modules.dispute.domain.exceptions.DuplicateDisputeException;
import com.danasea.backend.modules.dispute.domain.exceptions.InvalidSubOrderStateException;
import com.danasea.backend.modules.dispute.domain.exceptions.UnauthorizedDisputeAccessException;
import com.danasea.backend.modules.dispute.domain.models.DisputeStatus;
import com.danasea.backend.modules.dispute.infrastructure.persistence.entities.DisputeJpaEntity;
import com.danasea.backend.modules.dispute.infrastructure.persistence.repositories.JpaDisputeRepository;
import com.danasea.backend.modules.dispute.presentation.dtos.CreateDisputeRequest;
import com.danasea.backend.modules.dispute.presentation.dtos.DisputeResponse;
import com.danasea.backend.modules.order.domain.exceptions.OrderNotFoundException;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.security.infrastructure.SecurityUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class CreateDisputeUseCase {

    private final JpaDisputeRepository disputeRepository;
    private final JpaMasterOrderRepository masterOrderRepository;
    private final JpaSubOrderRepository subOrderRepository;
    private final DisputeWindowService disputeWindowService;

    @Autowired(required = false)
    private AuditLogInternalApi auditLogInternalApi;

    @Autowired(required = false)
    private TransactionalEmailPort transactionalEmailPort;

    public void setTransactionalEmailPort(TransactionalEmailPort transactionalEmailPort) {
        this.transactionalEmailPort = transactionalEmailPort;
    }

    @Transactional
    public DisputeResponse execute(UUID orderId, CreateDisputeRequest request) {
        UUID currentUserId = SecurityUtils.getCurrentUserId()
                .orElseThrow(() -> new UnauthorizedDisputeAccessException("User is not authenticated"));
        return execute(orderId, request, currentUserId);
    }

    @Transactional
    public DisputeResponse execute(UUID orderId, CreateDisputeRequest request, UUID customerId) {
        log.info("Creating dispute for orderId: {}, subOrderId: {} by customer: {}",
                orderId, request.subOrderId(), customerId);

        // 1. Kiểm tra tồn tại MasterOrder.
        MasterOrderJpaEntity masterOrder = masterOrderRepository.findById(orderId)
                .orElseThrow(() -> new OrderNotFoundException("Order not found with id: " + orderId));

        // 2. Kiểm tra quyền sở hữu — chỉ chính chủ khách hàng tạo đơn mới được mở khiếu nại.
        if (masterOrder.getCustomerId() == null || !masterOrder.getCustomerId().equals(customerId)) {
            throw new UnauthorizedDisputeAccessException("User does not have permission to dispute this order");
        }

        // 3. Lấy SubOrder với pessimistic lock để chống race condition với Auto-Completion.
        SubOrderJpaEntity subOrder = subOrderRepository.findByIdForUpdate(request.subOrderId())
                .or(() -> subOrderRepository.findById(request.subOrderId()))
                .orElseThrow(() -> new OrderNotFoundException("Sub-order not found with id: " + request.subOrderId()));

        // 4. Kiểm tra tính trực thuộc của SubOrder với MasterOrder.
        if (subOrder.getMasterOrderId() == null || !subOrder.getMasterOrderId().equals(orderId)) {
            throw new OrderNotFoundException(
                    "Sub-order " + request.subOrderId() + " does not belong to order " + orderId);
        }

        // 5-7. Áp dụng cùng quy tắc kiểm tra trạng thái và cửa sổ khiếu nại từ DisputeWindowService.
        DisputeWindow window = disputeWindowService.resolve(subOrder);
        DisputeWindowService.DisputeEligibility eligibility =
                DisputeWindowService.evaluateEligibility(subOrder.getStatus(), window);
        switch (eligibility.code()) {
            case INVALID_STATUS -> throw new InvalidSubOrderStateException(
                    "Disputes can only be opened for COMPLETED or CONFIRMED bookings. Current status: "
                            + subOrder.getStatus());
            case NOT_STARTED_YET -> throw new InvalidSubOrderStateException(window.scheduledStart() != null
                    ? "A dispute cannot be opened before the scheduled experience has started."
                    : "A dispute cannot be opened before the scheduled experience date.");
            case WINDOW_EXPIRED -> throw new DisputePeriodExpiredException(
                    "Dispute must be filed within 7 days of the experience date (" + window.experienceDate() + ")");
            case ELIGIBLE -> { /* allowed */ }
        }

        // 8. Chống tạo dispute trùng lặp (OPEN hoặc UNDER_REVIEW).
        boolean hasActiveDispute = disputeRepository.existsBySubOrderIdAndStatusIn(
                request.subOrderId(),
                List.of(DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW));
        if (hasActiveDispute) {
            throw new DuplicateDisputeException(
                    "An active dispute already exists for sub-order: " + request.subOrderId());
        }

        // 9. Tạo mới DisputeJpaEntity.
        DisputeJpaEntity entity = new DisputeJpaEntity();
        entity.setOrderId(orderId);
        entity.setSubOrderId(request.subOrderId());
        entity.setCustomerId(customerId);
        entity.setReason(request.reason());
        entity.setDescription(request.description());
        entity.setEvidenceUrls(request.evidenceUrls() != null ? request.evidenceUrls() : List.of());
        entity.setStatus(DisputeStatus.OPEN);

        DisputeJpaEntity saved = disputeRepository.save(entity);

        if (transactionalEmailPort != null && saved.getId() != null) {
            OffsetDateTime now = OffsetDateTime.now();
            String description = request.description() != null ? request.description().trim() : "";
            if (description.length() > 400) {
                description = description.substring(0, 397) + "...";
            }
            Map<String, Object> payload = new HashMap<>();
            payload.put("disputeId", saved.getId().toString());
            payload.put("orderId", orderId.toString());
            payload.put("subOrderId", request.subOrderId().toString());
            payload.put("customerId", customerId.toString());
            payload.put("reason", request.reason() != null ? request.reason().name() : "");
            payload.put("description", description);
            payload.put("evidenceCount", saved.getEvidenceUrls() != null ? saved.getEvidenceUrls().size() : 0);
            payload.put("occurredAt", now.toString());

            transactionalEmailPort.enqueue(new EmailRequest(
                    TransactionalEmailType.OPS_DISPUTE_OPENED,
                    "dispute:" + saved.getId() + ":opened",
                    "OPS:SUPPORT",
                    now,
                    now,
                    null,
                    1,
                    payload
            ));
        }

        // 10. Ghi Audit Log.
        if (auditLogInternalApi != null) {
            try {
                auditLogInternalApi.recordTransactionalAuditLog(
                        customerId,
                        "CREATE_DISPUTE",
                        "DISPUTE",
                        saved.getId(),
                        String.format("{\"orderId\":\"%s\",\"subOrderId\":\"%s\",\"reason\":\"%s\"}",
                                orderId, request.subOrderId(), request.reason()));
            } catch (Exception e) {
                log.warn("Failed to record audit log for create dispute {}", saved.getId(), e);
            }
        }

        log.info("Dispute successfully created with ID: {} for subOrderId: {} by customer: {}",
                saved.getId(), request.subOrderId(), customerId);

        return DisputeResponse.fromEntity(saved);
    }
}
