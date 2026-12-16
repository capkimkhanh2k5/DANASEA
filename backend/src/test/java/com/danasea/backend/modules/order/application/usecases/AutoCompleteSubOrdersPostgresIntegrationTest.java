package com.danasea.backend.modules.order.application.usecases;

import com.danasea.backend.e2e.BaseE2ETest;
import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import com.danasea.backend.modules.checkin.application.usecases.VerifyCheckinUseCase;
import com.danasea.backend.modules.checkin.infrastructure.persistence.entities.CheckinTokenJpaEntity;
import com.danasea.backend.modules.checkin.infrastructure.persistence.repositories.JpaCheckinTokenRepository;
import com.danasea.backend.modules.checkin.domain.services.QrTokenSigner;
import com.danasea.backend.modules.checkin.presentation.dtos.VerifyCheckinRequest;
import com.danasea.backend.modules.dispute.domain.models.DisputeReason;
import com.danasea.backend.modules.dispute.domain.models.DisputeStatus;
import com.danasea.backend.modules.dispute.infrastructure.persistence.entities.DisputeJpaEntity;
import com.danasea.backend.modules.dispute.infrastructure.persistence.repositories.JpaDisputeRepository;
import com.danasea.backend.modules.order.application.dtos.RequestRefundCommand;
import com.danasea.backend.modules.order.domain.models.MasterOrderStatus;
import com.danasea.backend.modules.order.domain.models.PaymentOrderStatus;
import com.danasea.backend.modules.order.domain.models.RefundReason;
import com.danasea.backend.modules.order.domain.models.RefundStatus;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.jobs.SubOrderAutoCompletionJob;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.RefundJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;
import com.danasea.backend.modules.service.domain.models.SlotStatus;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import io.github.bucket4j.redis.lettuce.cas.LettuceBasedProxyManager;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;

@SpringBootTest(properties = {"spring.flyway.enabled=true", "spring.jpa.hibernate.ddl-auto=validate"})
@ActiveProfiles("test")
@DisplayName("AutoCompleteSubOrders & NO_SHOW Real PostgreSQL Transaction & Concurrency Acceptance Tests")
class AutoCompleteSubOrdersPostgresIntegrationTest extends BaseE2ETest {

    @MockitoBean
    private LettuceBasedProxyManager<byte[]> proxyManager;

    @MockitoSpyBean
    private AuditLogInternalApi auditLogInternalApi;

    @Autowired
    private AutoCompleteSubOrdersUseCase autoCompleteSubOrdersUseCase;

    @Autowired
    private SubOrderAutoCompletionJob subOrderAutoCompletionJob;

    @Autowired
    private RequestRefundUseCase requestRefundUseCase;

    @Autowired
    private VerifyCheckinUseCase verifyCheckinUseCase;

    @Autowired
    private JpaCheckinTokenRepository checkinTokenRepository;

    @Autowired
    private QrTokenSigner qrTokenSigner;

    @Autowired
    private JpaDisputeRepository disputeRepository;

    @Autowired
    private JpaRefundRepository refundRepository;

    @Autowired
    private JdbcTemplate pgJdbc;

    private final AtomicReference<UUID> failAuditSubOrderId = new AtomicReference<>();

    @BeforeEach
    void configureAuditSpyAndCleanExtraTables() throws Exception {
        failAuditSubOrderId.set(null);
        subOrderAutoCompletionJob.setDryRun(false);
        pgJdbc.execute("TRUNCATE TABLE audit_logs, disputes, checkin_tokens CASCADE");
        doAnswer(inv -> {
            UUID entityId = inv.getArgument(3);
            if (entityId != null && entityId.equals(failAuditSubOrderId.get())) {
                throw new RuntimeException("Simulated audit log failure for rollback verification");
            }
            return inv.callRealMethod();
        }).when(auditLogInternalApi).recordTransactionalAuditLog(any(), any(), any(), any(), any());
    }

    @AfterEach
    void restoreDefaults() {
        failAuditSubOrderId.set(null);
        subOrderAutoCompletionJob.setDryRun(false);
        pgJdbc.execute("TRUNCATE TABLE audit_logs, disputes, checkin_tokens CASCADE");
    }

    @Test
    @DisplayName("1. Scheduler thật trên PostgreSQL: NO_SHOW + COMPLETED + giữ nguyên đơn loại trừ + idempotency + dry-run")
    void realSchedulerProcessesNoShowAndAutoCompleteIdempotentlyWithoutMutatingExclusions() {
        OffsetDateTime nowVn = OffsetDateTime.now(AutoCompleteSubOrdersUseCase.VIETNAM_ZONE);
        LocalDate pastDate = nowVn.toLocalDate().minusDays(2);
        ServiceSlotJpaEntity endedSlot = createSlot(
                serviceA1.getId(), pastDate, LocalTime.of(8, 0), LocalTime.of(10, 0), 10, 4, SlotStatus.OPEN);
        ServiceSlotJpaEntity cancelledSlot = createSlot(
                serviceA1.getId(), pastDate, LocalTime.of(13, 0), LocalTime.of(15, 0), 10, 1, SlotStatus.CANCELLED);

        // 1a. Eligible NO_SHOW (CONFIRMED, no check-in, ended slot)
        var noShowPair = createOrderWithSub(endedSlot.getId(), SubOrderStatus.CONFIRMED, null);
        // 1b. Eligible AUTO_COMPLETE (CHECKED_IN, checked in before end, ended slot)
        var completePair = createOrderWithSub(endedSlot.getId(), SubOrderStatus.CHECKED_IN,
                pastDate.atTime(7, 45).atZone(AutoCompleteSubOrdersUseCase.VIETNAM_ZONE).toOffsetDateTime());
        // 1c. Excluded: CONFIRMED with PENDING refund -> must stay CONFIRMED
        var refundedPair = createOrderWithSub(endedSlot.getId(), SubOrderStatus.CONFIRMED, null);
        createPendingRefund(refundedPair.sub().getId());
        // 1d. Excluded: CONFIRMED with OPEN dispute -> must stay CONFIRMED
        var disputePair = createOrderWithSub(endedSlot.getId(), SubOrderStatus.CONFIRMED, null);
        createOpenDispute(disputePair.master().getId(), disputePair.sub().getId());
        // 1e. Excluded: CONFIRMED on CANCELLED slot -> must stay CONFIRMED
        var cancelledSlotPair = createOrderWithSub(cancelledSlot.getId(), SubOrderStatus.CONFIRMED, null);
        // 1f. Excluded: BaseE2E paidSubOrder (tomorrow slot) -> must stay CONFIRMED

        // First: Dry-run mode via real SubOrderAutoCompletionJob must inspect backlog WITHOUT mutating DB
        subOrderAutoCompletionJob.setDryRun(true);
        subOrderAutoCompletionJob.processAutoCompletion();
        assertThat(fetchSubStatus(noShowPair.sub().getId())).isEqualTo("CONFIRMED");
        assertThat(fetchSubStatus(completePair.sub().getId())).isEqualTo("CHECKED_IN");
        assertThat(countAuditLogs()).isZero();

        var backlog = autoCompleteSubOrdersUseCase.inspectPendingBacklog(nowVn);
        assertThat(backlog.eligibleNoShows())
                .extracting(AutoCompleteSubOrdersUseCase.BacklogItem::subOrderId)
                .containsExactly(noShowPair.sub().getId());
        assertThat(backlog.eligibleAutoCompletions())
                .extracting(AutoCompleteSubOrdersUseCase.BacklogItem::subOrderId)
                .containsExactly(completePair.sub().getId());

        // Second: Turn off dry-run -> real SubOrderAutoCompletionJob executes all transitions
        subOrderAutoCompletionJob.setDryRun(false);
        subOrderAutoCompletionJob.processAutoCompletion();

        assertThat(fetchSubStatus(noShowPair.sub().getId())).isEqualTo("NO_SHOW");
        assertThat(fetchMasterStatus(noShowPair.master().getId())).isEqualTo("CANCELLED");

        assertThat(fetchSubStatus(completePair.sub().getId())).isEqualTo("COMPLETED");
        assertThat(fetchMasterStatus(completePair.master().getId())).isEqualTo("COMPLETED");

        // All excluded cases remain CONFIRMED
        assertThat(fetchSubStatus(refundedPair.sub().getId())).isEqualTo("CONFIRMED");
        assertThat(fetchSubStatus(disputePair.sub().getId())).isEqualTo("CONFIRMED");
        assertThat(fetchSubStatus(cancelledSlotPair.sub().getId())).isEqualTo("CONFIRMED");
        assertThat(fetchSubStatus(paidSubOrder.getId())).isEqualTo("CONFIRMED");

        assertThat(countAuditLogs(noShowPair.sub().getId(), "MARK_SUB_ORDER_NO_SHOW")).isEqualTo(1);
        assertThat(countAuditLogs(completePair.sub().getId(), "AUTO_COMPLETE_SUB_ORDER")).isEqualTo(1);

        // Third: Re-run must be strictly idempotent (zero transitions, no duplicate audit logs)
        int completedOnRerun = autoCompleteSubOrdersUseCase.executeAll(nowVn);
        assertThat(completedOnRerun).isZero();
        assertThat(countAuditLogs(noShowPair.sub().getId(), "MARK_SUB_ORDER_NO_SHOW")).isEqualTo(1);
        assertThat(countAuditLogs(completePair.sub().getId(), "AUTO_COMPLETE_SUB_ORDER")).isEqualTo(1);
    }

    @Test
    @DisplayName("2. Rollback nguyên tử & cô lập từng đơn: lỗi ở bước audit rollback cả SubOrder và MasterOrder, đơn sau vẫn chạy")
    void auditFailureRollsBackBothSubOrderAndMasterOrderWhileIsolatingSubsequentOrders() {
        OffsetDateTime nowVn = OffsetDateTime.now(AutoCompleteSubOrdersUseCase.VIETNAM_ZONE);
        LocalDate pastDate = nowVn.toLocalDate().minusDays(2);
        ServiceSlotJpaEntity endedSlot = createSlot(
                serviceA1.getId(), pastDate, LocalTime.of(8, 0), LocalTime.of(10, 0), 10, 2, SlotStatus.OPEN);

        var failingNoShow = createOrderWithSub(endedSlot.getId(), SubOrderStatus.CONFIRMED, null);
        var succeedingNoShow = createOrderWithSub(endedSlot.getId(), SubOrderStatus.CONFIRMED, null);

        // Phase A: NO_SHOW audit failure rolls back BOTH sub_orders and master_orders while isolating succeedingNoShow
        failAuditSubOrderId.set(failingNoShow.sub().getId());
        autoCompleteSubOrdersUseCase.executeAll(nowVn);

        assertThat(fetchSubStatus(failingNoShow.sub().getId())).isEqualTo("CONFIRMED");
        assertThat(fetchMasterStatus(failingNoShow.master().getId())).isEqualTo("PAID");
        assertThat(countAuditLogs(failingNoShow.sub().getId(), "MARK_SUB_ORDER_NO_SHOW")).isZero();

        assertThat(fetchSubStatus(succeedingNoShow.sub().getId())).isEqualTo("NO_SHOW");
        assertThat(fetchMasterStatus(succeedingNoShow.master().getId())).isEqualTo("CANCELLED");
        assertThat(countAuditLogs(succeedingNoShow.sub().getId(), "MARK_SUB_ORDER_NO_SHOW")).isEqualTo(1);

        // Phase B: completeSingleSubOrder audit failure rolls back BOTH sub_orders and master_orders without blocking sibling completion
        var failingComplete = createOrderWithSub(endedSlot.getId(), SubOrderStatus.CHECKED_IN,
                pastDate.atTime(7, 30).atZone(AutoCompleteSubOrdersUseCase.VIETNAM_ZONE).toOffsetDateTime());
        var succeedingComplete = createOrderWithSub(endedSlot.getId(), SubOrderStatus.CHECKED_IN,
                pastDate.atTime(7, 35).atZone(AutoCompleteSubOrdersUseCase.VIETNAM_ZONE).toOffsetDateTime());

        failAuditSubOrderId.set(failingComplete.sub().getId());
        int completedCount = autoCompleteSubOrdersUseCase.executeAll(nowVn);

        assertThat(completedCount).isEqualTo(1);
        assertThat(fetchSubStatus(failingComplete.sub().getId())).isEqualTo("CHECKED_IN");
        assertThat(fetchMasterStatus(failingComplete.master().getId())).isEqualTo("PAID");
        assertThat(countAuditLogs(failingComplete.sub().getId(), "AUTO_COMPLETE_SUB_ORDER")).isZero();

        assertThat(fetchSubStatus(succeedingComplete.sub().getId())).isEqualTo("COMPLETED");
        assertThat(fetchMasterStatus(succeedingComplete.master().getId())).isEqualTo("COMPLETED");
        assertThat(countAuditLogs(succeedingComplete.sub().getId(), "AUTO_COMPLETE_SUB_ORDER")).isEqualTo(1);
    }

    @Test
    @DisplayName("3. Đồng thời NO_SHOW vs RequestRefundUseCase trên PostgreSQL thật: cùng thứ tự khóa, không deadlock, bất biến chuẩn")
    void concurrentNoShowAndRequestRefundSerializeWithoutDeadlock() throws Exception {
        OffsetDateTime futureDeparture = OffsetDateTime.now(AutoCompleteSubOrdersUseCase.VIETNAM_ZONE).plusDays(2);
        ServiceSlotJpaEntity slot = createSlot(
                serviceA1.getId(),
                futureDeparture.toLocalDate(),
                LocalTime.of(8, 0),
                LocalTime.of(10, 0),
                20, 5, SlotStatus.OPEN);
        OffsetDateTime afterSlotEnd = futureDeparture.toLocalDate()
                .atTime(10, 5)
                .atZone(AutoCompleteSubOrdersUseCase.VIETNAM_ZONE)
                .toOffsetDateTime();

        var executor = Executors.newFixedThreadPool(2);
        try {
            for (int i = 0; i < 6; i++) {
                var pair = createOrderWithSub(slot.getId(), SubOrderStatus.CONFIRMED, null);
                UUID subId = pair.sub().getId();
                var startGate = new CountDownLatch(1);
                String idempKey = "concurrent-refund-" + i + "-" + UUID.randomUUID();

                Callable<Throwable> noShowTask = () -> {
                    startGate.await(5, TimeUnit.SECONDS);
                    try {
                        autoCompleteSubOrdersUseCase.markNoShows(afterSlotEnd);
                        return null;
                    } catch (Throwable t) {
                        return t;
                    }
                };
                Callable<Throwable> refundTask = () -> {
                    startGate.await(5, TimeUnit.SECONDS);
                    try {
                        requestRefundUseCase.execute(
                                new RequestRefundCommand(
                                        customerUser.getId(),
                                        subId,
                                        RefundReason.CUSTOMER_REQUEST,
                                        idempKey,
                                        null),
                                futureDeparture.toLocalDateTime());
                        return null;
                    } catch (Throwable t) {
                        return t;
                    }
                };

                Future<Throwable> f1 = executor.submit(noShowTask);
                Future<Throwable> f2 = executor.submit(refundTask);
                startGate.countDown();
                Throwable err1 = f1.get(15, TimeUnit.SECONDS);
                Throwable err2 = f2.get(15, TimeUnit.SECONDS);

                // Neither task may fail with a DB deadlock / lock-acquisition failure
                assertThat(hasDeadlock(err1)).isFalse();
                assertThat(hasDeadlock(err2)).isFalse();

                String subStatus = fetchSubStatus(subId);
                List<RefundJpaEntity> refunds = refundRepository.findBySubOrderId(subId);
                if ("NO_SHOW".equals(subStatus)) {
                    assertThat(refunds).isEmpty();
                    assertThat(countAuditLogs(subId, "MARK_SUB_ORDER_NO_SHOW")).isEqualTo(1);
                } else {
                    assertThat(refunds).hasSize(1);
                    assertThat(countAuditLogs(subId, "MARK_SUB_ORDER_NO_SHOW")).isZero();
                }
            }
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    @DisplayName("4. Đồng thời NO_SHOW vs VerifyCheckinUseCase trên PostgreSQL thật: không deadlock, không bao giờ vừa NO_SHOW vừa checkedInAt")
    void concurrentNoShowAndVerifyCheckinSerializeWithoutDeadlock() throws Exception {
        OffsetDateTime nowVn = OffsetDateTime.now(AutoCompleteSubOrdersUseCase.VIETNAM_ZONE);
        // Active slot around current time so VerifyCheckinUseCase can check in, while simulated nowAfterEnd triggers NO_SHOW race
        OffsetDateTime startVn = nowVn.minusMinutes(30);
        OffsetDateTime endVn = nowVn.plusHours(1);
        ServiceSlotJpaEntity activeSlot = createSlot(
                serviceA1.getId(),
                startVn.toLocalDate(),
                startVn.toLocalTime().withNano(0),
                endVn.toLocalTime().withNano(0),
                20, 5, SlotStatus.OPEN);
        final OffsetDateTime noShowEvalTime = endVn.toLocalTime().isBefore(startVn.toLocalTime())
                ? startVn.toLocalDate().plusDays(1)
                        .atTime(endVn.toLocalTime().withNano(0))
                        .atZone(AutoCompleteSubOrdersUseCase.VIETNAM_ZONE)
                        .toOffsetDateTime()
                        .plusMinutes(5)
                : endVn.plusMinutes(5);

        var executor = Executors.newFixedThreadPool(2);
        try {
            for (int i = 0; i < 6; i++) {
                var pair = createOrderWithSub(activeSlot.getId(), SubOrderStatus.CONFIRMED, null);
                UUID subId = pair.sub().getId();
                OffsetDateTime expiresAt = nowVn.plusHours(4);
                String rawToken = qrTokenSigner.generateToken(subId, expiresAt);
                checkinTokenRepository.saveAndFlush(CheckinTokenJpaEntity.builder()
                        .subOrderId(subId)
                        .qrTokenHash(QrTokenSigner.hashToken(rawToken))
                        .expiresAt(expiresAt)
                        .build());

                var startGate = new CountDownLatch(1);
                Callable<Throwable> noShowTask = () -> {
                    startGate.await(5, TimeUnit.SECONDS);
                    try {
                        autoCompleteSubOrdersUseCase.markNoShows(noShowEvalTime);
                        return null;
                    } catch (Throwable t) {
                        return t;
                    }
                };
                Callable<Throwable> checkinTask = () -> {
                    startGate.await(5, TimeUnit.SECONDS);
                    try {
                        verifyCheckinUseCase.execute(new VerifyCheckinRequest(rawToken), vendorUserA.getId());
                        return null;
                    } catch (Throwable t) {
                        return t;
                    }
                };

                Future<Throwable> f1 = executor.submit(noShowTask);
                Future<Throwable> f2 = executor.submit(checkinTask);
                startGate.countDown();
                Throwable err1 = f1.get(15, TimeUnit.SECONDS);
                Throwable err2 = f2.get(15, TimeUnit.SECONDS);

                assertThat(hasDeadlock(err1)).isFalse();
                assertThat(hasDeadlock(err2)).isFalse();

                var reloaded = subOrderRepository.findById(subId).orElseThrow();
                if (reloaded.getStatus() == SubOrderStatus.NO_SHOW) {
                    assertThat(reloaded.getCheckedInAt()).isNull();
                    assertThat(countAuditLogs(subId, "MARK_SUB_ORDER_NO_SHOW")).isEqualTo(1);
                } else {
                    assertThat(reloaded.getStatus()).isEqualTo(SubOrderStatus.CHECKED_IN);
                    assertThat(reloaded.getCheckedInAt()).isNotNull();
                    assertThat(countAuditLogs(subId, "MARK_SUB_ORDER_NO_SHOW")).isZero();
                }
            }
        } finally {
            executor.shutdownNow();
        }
    }

    private record OrderPair(MasterOrderJpaEntity master, SubOrderJpaEntity sub) {}

    private OrderPair createOrderWithSub(UUID slotId, SubOrderStatus status, OffsetDateTime checkedInAt) {
        MasterOrderJpaEntity master = new MasterOrderJpaEntity();
        master.setCustomerId(customerUser.getId());
        master.setStatus(MasterOrderStatus.PAID);
        master.setPaymentStatus(PaymentOrderStatus.PAID);
        master.setTotalAmount(new BigDecimal("500000.00"));
        master.setDiscountAmount(BigDecimal.ZERO);
        master.setPaymentDeadline(OffsetDateTime.now().plusDays(1));
        master = masterOrderRepository.saveAndFlush(master);

        SubOrderJpaEntity sub = new SubOrderJpaEntity();
        sub.setMasterOrderId(master.getId());
        sub.setVendorId(vendorProfileA.getId());
        sub.setServiceId(serviceA1.getId());
        sub.setSlotId(slotId);
        sub.setQuantity(1);
        sub.setUnitPrice(new BigDecimal("500000.00"));
        sub.setSubtotalAmount(new BigDecimal("500000.00"));
        sub.setDiscountAmount(BigDecimal.ZERO);
        sub.setFinalAmount(new BigDecimal("500000.00"));
        sub.setStatus(status);
        sub.setCheckedInAt(checkedInAt);
        sub = subOrderRepository.saveAndFlush(sub);

        return new OrderPair(master, sub);
    }

    private void createPendingRefund(UUID subOrderId) {
        RefundJpaEntity refund = new RefundJpaEntity();
        refund.setSubOrderId(subOrderId);
        refund.setAmount(new BigDecimal("500000.00"));
        refund.setRefundPercentage(new BigDecimal("100.00"));
        refund.setReason(RefundReason.CUSTOMER_REQUEST);
        refund.setStatus(RefundStatus.PENDING);
        refund.setRequestedBy(customerUser.getId());
        refund.setIdempotencyKey("pending-refund-" + subOrderId);
        refundRepository.saveAndFlush(refund);
    }

    private void createOpenDispute(UUID masterId, UUID subOrderId) {
        DisputeJpaEntity dispute = DisputeJpaEntity.builder()
                .orderId(masterId)
                .subOrderId(subOrderId)
                .customerId(customerUser.getId())
                .reason(DisputeReason.SERVICE_NOT_AS_DESCRIBED)
                .description("Test open dispute blocks NO_SHOW")
                .status(DisputeStatus.OPEN)
                .build();
        disputeRepository.saveAndFlush(dispute);
    }

    private String fetchSubStatus(UUID subOrderId) {
        return pgJdbc.queryForObject("SELECT status FROM sub_orders WHERE id = ?", String.class, subOrderId);
    }

    private String fetchMasterStatus(UUID masterOrderId) {
        return pgJdbc.queryForObject("SELECT status FROM master_orders WHERE id = ?", String.class, masterOrderId);
    }

    private int countAuditLogs() {
        Integer count = pgJdbc.queryForObject("SELECT COUNT(*) FROM audit_logs", Integer.class);
        return count == null ? 0 : count;
    }

    private int countAuditLogs(UUID entityId, String action) {
        Integer count = pgJdbc.queryForObject(
                "SELECT COUNT(*) FROM audit_logs WHERE entity_id = ? AND action = ?",
                Integer.class, entityId, action);
        return count == null ? 0 : count;
    }

    private static boolean hasDeadlock(Throwable err) {
        for (Throwable cur = err; cur != null; cur = cur.getCause()) {
            String msg = cur.getMessage() == null ? "" : cur.getMessage().toLowerCase();
            if (msg.contains("deadlock") || msg.contains("40p01")) {
                return true;
            }
        }
        return false;
    }
}
