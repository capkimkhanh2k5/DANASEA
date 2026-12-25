package com.danasea.backend.modules.communication;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;

import com.danasea.backend.modules.account.application.api.AccountInternalApi;
import com.danasea.backend.modules.account.domain.models.Role;
import com.danasea.backend.modules.ai.application.ports.CustomerSupportRequestStorePort.Request;
import com.danasea.backend.modules.ai.infrastructure.adapters.CustomerSupportNoticeAdapter;
import com.danasea.backend.modules.communication.application.email.EmailRequest;
import com.danasea.backend.modules.communication.application.email.RenderedEmail;
import com.danasea.backend.modules.communication.application.email.ResolvedRecipient;
import com.danasea.backend.modules.communication.application.email.TransactionalEmailPort;
import com.danasea.backend.modules.communication.application.usecases.SendNotificationUseCase;
import com.danasea.backend.modules.communication.domain.models.EmailDeliveryMode;
import com.danasea.backend.modules.communication.domain.models.EmailDeliveryStatus;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
import com.danasea.backend.modules.communication.infrastructure.email.AccountRecipientResolver;
import com.danasea.backend.modules.communication.infrastructure.email.DefaultTransactionalEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.TransactionalEmailProperties;
import com.danasea.backend.modules.communication.infrastructure.email.entities.TransactionalEmailDeliveryJpaEntity;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.OpsAlertEmailRenderer;
import com.danasea.backend.modules.dispute.application.services.DisputeWindowService;
import com.danasea.backend.modules.dispute.application.usecases.CreateDisputeUseCase;
import com.danasea.backend.modules.dispute.domain.models.DisputeReason;
import com.danasea.backend.modules.dispute.infrastructure.persistence.entities.DisputeJpaEntity;
import com.danasea.backend.modules.dispute.infrastructure.persistence.repositories.JpaDisputeRepository;
import com.danasea.backend.modules.dispute.presentation.dtos.CreateDisputeRequest;
import com.danasea.backend.modules.operation.infrastructure.persistence.entities.PayoutRequestJpaEntity;
import com.danasea.backend.modules.operation.infrastructure.persistence.repositories.JpaPayoutRequestRepository;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.modules.settlement.application.dtos.CreatePayoutRequestRequest;
import com.danasea.backend.modules.settlement.application.usecases.CreatePayoutRequestUseCase;
import com.danasea.backend.modules.settlement.domain.models.SettlementStatus;
import com.danasea.backend.modules.settlement.infrastructure.persistence.entities.SettlementJpaEntity;
import com.danasea.backend.modules.settlement.infrastructure.persistence.mappers.PayoutRequestMapper;
import com.danasea.backend.modules.settlement.infrastructure.persistence.repositories.JpaSettlementRepository;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

@ExtendWith(MockitoExtension.class)
@DisplayName("AdminOpsEmailNotificationTest")
class AdminOpsEmailNotificationTest {

    private ObjectMapper objectMapper;
    private TransactionalEmailProperties properties;

    @BeforeEach
    void setUp() {
        objectMapper = JsonMapper.builder().build();
        properties = new TransactionalEmailProperties();
        properties.setPublicBaseUrl("https://danasea.tailfc3563.ts.net/");
        properties.setSupportPhone("1900-6868");
    }

    @Nested
    @DisplayName("OPS Recipient Resolution")
    class OpsRecipientResolverTests {

        @Test
        void resolvesToDefaultWhenSpecificOpsEmailsAreUnsetOrBlank() {
            properties.getOpsEmails().put("default", "ops-default@danasea.example");
            properties.getOpsEmails().put("operations", "");
            properties.getOpsEmails().put("finance", "   ");

            AccountRecipientResolver resolver = new AccountRecipientResolver(mock(AccountInternalApi.class), properties);

            for (String key : List.of("OPS:OPERATIONS", "OPS:FINANCE", "OPS:SUPPORT")) {
                Optional<ResolvedRecipient> resolved = resolver.resolve(key);
                assertThat(resolved).isPresent();
                assertThat(resolved.get().email()).isEqualTo("ops-default@danasea.example");
                assertThat(resolved.get().locale()).isEqualTo("vi");
                assertThat(resolved.get().isEmailVerified()).isTrue();
                assertThat(resolved.get().isLocked()).isFalse();
            }
        }

        @Test
        void prefersSpecificOpsEmailAndFallsBackToDefaultForOthers() {
            properties.getOpsEmails().put("default", "ops-default@danasea.example");
            properties.getOpsEmails().put("finance", "finance-only@danasea.example");

            AccountRecipientResolver resolver = new AccountRecipientResolver(mock(AccountInternalApi.class), properties);

            assertThat(resolver.resolve("OPS:FINANCE"))
                    .map(ResolvedRecipient::email)
                    .contains("finance-only@danasea.example");
            assertThat(resolver.resolve("OPS:OPERATIONS"))
                    .map(ResolvedRecipient::email)
                    .contains("ops-default@danasea.example");
            assertThat(resolver.resolve("OPS:SUPPORT"))
                    .map(ResolvedRecipient::email)
                    .contains("ops-default@danasea.example");
        }

        @Test
        void returnsEmptyWhenNeitherSpecificNorDefaultConfigured() {
            AccountRecipientResolver resolver = new AccountRecipientResolver(mock(AccountInternalApi.class), properties);

            assertThat(resolver.resolve("OPS:OPERATIONS")).isEmpty();
            assertThat(resolver.resolve("OPS:FINANCE")).isEmpty();
            assertThat(resolver.resolve("OPS:SUPPORT")).isEmpty();
        }
    }

    @Nested
    @DisplayName("OpsAlertEmailRenderer via DefaultTransactionalEmailRenderer")
    class OpsRendererTests {

        private DefaultTransactionalEmailRenderer renderer;

        @BeforeEach
        void setUpRenderer() {
            OpsAlertEmailRenderer opsRenderer = new OpsAlertEmailRenderer(
                    LocalizedMessageService.standalone(),
                    properties,
                    objectMapper
            );
            renderer = new DefaultTransactionalEmailRenderer(
                    null, null, null, null, null, null, opsRenderer
            );
        }

        private TransactionalEmailDeliveryJpaEntity entity(TransactionalEmailType type, Map<String, Object> payload)
                throws Exception {
            OffsetDateTime now = OffsetDateTime.now();
            return TransactionalEmailDeliveryJpaEntity.builder()
                    .id(UUID.randomUUID())
                    .type(type)
                    .family(type.getFamily())
                    .businessKey("biz-" + UUID.randomUUID())
                    .recipientKey("OPS:SUPPORT")
                    .mode(EmailDeliveryMode.LIVE)
                    .status(EmailDeliveryStatus.PENDING)
                    .occurredAt(now)
                    .dueAt(now)
                    .nextAttemptAt(now)
                    .payload(objectMapper.writeValueAsString(payload))
                    .build();
        }

        @Test
        void rendersPayoutRequestedAlertInViAndEnWithNormalizedAdminLink() throws Exception {
            UUID payoutId = UUID.randomUUID();
            UUID settlementId = UUID.randomUUID();
            UUID vendorId = UUID.randomUUID();
            var entity = entity(TransactionalEmailType.OPS_FINANCIAL_ALERT, Map.of(
                    "alertKind", "PAYOUT_REQUESTED",
                    "payoutRequestId", payoutId.toString(),
                    "settlementId", settlementId.toString(),
                    "vendorId", vendorId.toString(),
                    "amount", 2500000.0,
                    "remainingBalanceAfter", 1500000.0,
                    "vendorNote", "Rut tien thang 12",
                    "occurredAt", "2026-12-24T10:30:00+07:00"
            ));

            RenderedEmail vi = renderer.render(entity, new ResolvedRecipient("ops@danasea.example", "vi", true, false));
            assertThat(vi.subject()).contains("[DANASEA Ops]").contains(payoutId.toString());
            assertThat(vi.textBody()).contains(settlementId.toString()).contains("2.500.000 VND").contains("1.500.000 VND");
            assertThat(vi.textBody()).contains("https://danasea.tailfc3563.ts.net/admin/payouts");
            assertThat(vi.htmlBody()).contains("https://danasea.tailfc3563.ts.net/admin/payouts");
            assertThat(vi.htmlBody()).doesNotContain(".net//admin");

            RenderedEmail en = renderer.render(entity, new ResolvedRecipient("ops@danasea.example", "en", true, false));
            assertThat(en.subject()).contains("[DANASEA Ops]").contains(payoutId.toString());
            assertThat(en.textBody()).contains("Payout Request ID").contains("https://danasea.tailfc3563.ts.net/admin/payouts");
            assertThat(en.htmlBody()).contains("Open Admin Payouts").doesNotContain(".net//admin");
        }

        @Test
        void rendersGenericFinancialAlertInViAndEn() throws Exception {
            var entity = entity(TransactionalEmailType.OPS_FINANCIAL_ALERT, Map.of(
                    "alertKind", "LEDGER_MISMATCH",
                    "reference", "ORDER-999",
                    "amount", 500000.0,
                    "detail", "Manual reconciliation required"
            ));

            RenderedEmail vi = renderer.render(entity, new ResolvedRecipient("ops@danasea.example", "vi", true, false));
            assertThat(vi.subject()).contains("[DANASEA Ops]").contains("LEDGER_MISMATCH");
            assertThat(vi.textBody()).contains("ORDER-999").contains("500.000 VND");
            assertThat(vi.htmlBody()).contains("https://danasea.tailfc3563.ts.net/admin/payouts").doesNotContain(".net//admin");

            RenderedEmail en = renderer.render(entity, new ResolvedRecipient("ops@danasea.example", "en", true, false));
            assertThat(en.subject()).contains("[DANASEA Ops]").contains("LEDGER_MISMATCH");
            assertThat(en.textBody()).contains("Manual reconciliation required");
            assertThat(en.htmlBody()).contains("Open Admin Payouts");
        }

        @Test
        void rendersDisputeOpenedAlertInViAndEn() throws Exception {
            UUID disputeId = UUID.randomUUID();
            UUID orderId = UUID.randomUUID();
            UUID subOrderId = UUID.randomUUID();
            var entity = entity(TransactionalEmailType.OPS_DISPUTE_OPENED, Map.of(
                    "disputeId", disputeId.toString(),
                    "orderId", orderId.toString(),
                    "subOrderId", subOrderId.toString(),
                    "reason", "SERVICE_NOT_AS_DESCRIBED",
                    "evidenceCount", 2,
                    "description", "Thuyen khong dung lich"
            ));

            RenderedEmail vi = renderer.render(entity, new ResolvedRecipient("ops@danasea.example", "vi", true, false));
            assertThat(vi.subject()).contains("[DANASEA Ops]").contains(disputeId.toString());
            assertThat(vi.textBody()).contains(orderId.toString()).contains("SERVICE_NOT_AS_DESCRIBED").contains("Thuyen khong dung lich");
            assertThat(vi.htmlBody()).contains("https://danasea.tailfc3563.ts.net/admin/disputes").doesNotContain(".net//admin");

            RenderedEmail en = renderer.render(entity, new ResolvedRecipient("ops@danasea.example", "en", true, false));
            assertThat(en.subject()).contains("[DANASEA Ops]").contains(disputeId.toString());
            assertThat(en.htmlBody()).contains("Open Admin Disputes").doesNotContain(".net//admin");
        }

        @Test
        void rendersSupportRequestedAlertInViAndEn() throws Exception {
            UUID requestId = UUID.randomUUID();
            UUID orderId = UUID.randomUUID();
            var entity = entity(TransactionalEmailType.OPS_SUPPORT_REQUESTED, Map.of(
                    "requestId", requestId.toString(),
                    "orderId", orderId.toString(),
                    "kind", "CHANGE_REQUEST",
                    "desiredDate", "2026-12-28",
                    "message", "Can doi gio khoi hanh"
            ));

            RenderedEmail vi = renderer.render(entity, new ResolvedRecipient("ops@danasea.example", "vi", true, false));
            assertThat(vi.subject()).contains("[DANASEA Ops]").contains(requestId.toString());
            assertThat(vi.textBody()).contains("CHANGE_REQUEST").contains("2026-12-28").contains("Can doi gio khoi hanh");
            assertThat(vi.htmlBody()).contains("https://danasea.tailfc3563.ts.net/admin/copilot").doesNotContain(".net//admin");

            RenderedEmail en = renderer.render(entity, new ResolvedRecipient("ops@danasea.example", "en", true, false));
            assertThat(en.subject()).contains("[DANASEA Ops]").contains(requestId.toString());
            assertThat(en.htmlBody()).contains("Open Admin Support Queue").doesNotContain(".net//admin");
        }
    }

    @Nested
    @DisplayName("Producer Enqueue Triggers")
    class ProducerEnqueueTests {

        @Mock
        private TransactionalEmailPort transactionalEmailPort;

        @Test
        void createDisputeEnqueuesOpsDisputeOpenedToSupport() {
            JpaDisputeRepository disputeRepository = mock(JpaDisputeRepository.class);
            JpaMasterOrderRepository masterOrderRepository = mock(JpaMasterOrderRepository.class);
            JpaSubOrderRepository subOrderRepository = mock(JpaSubOrderRepository.class);
            JpaServiceSlotRepository slotRepository = mock(JpaServiceSlotRepository.class);

            CreateDisputeUseCase useCase = new CreateDisputeUseCase(
                    disputeRepository,
                    masterOrderRepository,
                    subOrderRepository,
                    new DisputeWindowService(slotRepository, Clock.systemDefaultZone())
            );
            useCase.setTransactionalEmailPort(transactionalEmailPort);

            UUID customerId = UUID.randomUUID();
            UUID orderId = UUID.randomUUID();
            UUID subOrderId = UUID.randomUUID();
            UUID slotId = UUID.randomUUID();
            UUID disputeId = UUID.randomUUID();

            MasterOrderJpaEntity masterOrder = new MasterOrderJpaEntity();
            masterOrder.setId(orderId);
            masterOrder.setCustomerId(customerId);

            SubOrderJpaEntity subOrder = new SubOrderJpaEntity();
            subOrder.setId(subOrderId);
            subOrder.setMasterOrderId(orderId);
            subOrder.setSlotId(slotId);
            subOrder.setStatus(SubOrderStatus.COMPLETED);

            ServiceSlotJpaEntity slot = new ServiceSlotJpaEntity();
            slot.setId(slotId);
            slot.setDate(LocalDate.now().minusDays(1));

            when(masterOrderRepository.findById(orderId)).thenReturn(Optional.of(masterOrder));
            when(subOrderRepository.findByIdForUpdate(subOrderId)).thenReturn(Optional.of(subOrder));
            when(slotRepository.findById(slotId)).thenReturn(Optional.of(slot));
            when(disputeRepository.existsBySubOrderIdAndStatusIn(eq(subOrderId), any())).thenReturn(false);
            when(disputeRepository.save(any(DisputeJpaEntity.class))).thenAnswer(inv -> {
                DisputeJpaEntity entity = inv.getArgument(0);
                entity.setId(disputeId);
                entity.setCreatedAt(OffsetDateTime.now());
                return entity;
            });

            String longDescription = "A".repeat(450);
            useCase.execute(orderId, new CreateDisputeRequest(
                    subOrderId,
                    DisputeReason.VENDOR_NO_SHOW,
                    longDescription,
                    List.of("https://img.example/1.jpg", "https://img.example/2.jpg")
            ), customerId);

            ArgumentCaptor<EmailRequest> captor = ArgumentCaptor.forClass(EmailRequest.class);
            verify(transactionalEmailPort).enqueue(captor.capture());

            EmailRequest req = captor.getValue();
            assertThat(req.type()).isEqualTo(TransactionalEmailType.OPS_DISPUTE_OPENED);
            assertThat(req.businessKey()).isEqualTo("dispute:" + disputeId + ":opened");
            assertThat(req.recipientKey()).isEqualTo("OPS:SUPPORT");
            assertThat(req.payload().get("disputeId")).isEqualTo(disputeId.toString());
            assertThat(req.payload().get("orderId")).isEqualTo(orderId.toString());
            assertThat(req.payload().get("subOrderId")).isEqualTo(subOrderId.toString());
            assertThat(req.payload().get("customerId")).isEqualTo(customerId.toString());
            assertThat(req.payload().get("reason")).isEqualTo("VENDOR_NO_SHOW");
            assertThat(req.payload().get("evidenceCount")).isEqualTo(2);
            assertThat(req.payload().get("description").toString()).hasSize(400).endsWith("...");
        }

        @Test
        void createPayoutRequestEnqueuesOpsFinancialAlertToFinance() {
            JpaPayoutRequestRepository payoutRepo = mock(JpaPayoutRequestRepository.class);
            JpaSettlementRepository settlementRepo = mock(JpaSettlementRepository.class);
            CreatePayoutRequestUseCase useCase = new CreatePayoutRequestUseCase(
                    payoutRepo,
                    settlementRepo,
                    new PayoutRequestMapper()
            );
            useCase.setTransactionalEmailPort(transactionalEmailPort);

            UUID vendorId = UUID.randomUUID();
            UUID settlementId = UUID.randomUUID();

            SettlementJpaEntity settlement = new SettlementJpaEntity();
            settlement.setId(settlementId);
            settlement.setVendorId(vendorId);
            settlement.setNetPayableAmount(new BigDecimal("9000000.00"));
            settlement.setStatus(SettlementStatus.FINALIZED);

            when(settlementRepo.findByIdForUpdate(settlementId)).thenReturn(Optional.of(settlement));
            when(payoutRepo.sumAmountBySettlementIdAndStatusIn(eq(settlementId), any()))
                    .thenReturn(new BigDecimal("1000000.00"));
            when(payoutRepo.save(any(PayoutRequestJpaEntity.class))).thenAnswer(inv -> inv.getArgument(0));

            var response = useCase.execute(vendorId, new CreatePayoutRequestRequest(
                    settlementId,
                    new BigDecimal("3000000.00"),
                    "Rut dot 2"
            ));

            ArgumentCaptor<EmailRequest> captor = ArgumentCaptor.forClass(EmailRequest.class);
            verify(transactionalEmailPort).enqueue(captor.capture());

            EmailRequest req = captor.getValue();
            assertThat(req.type()).isEqualTo(TransactionalEmailType.OPS_FINANCIAL_ALERT);
            assertThat(req.businessKey()).isEqualTo("payout:" + response.id() + ":requested");
            assertThat(req.recipientKey()).isEqualTo("OPS:FINANCE");
            assertThat(req.payload().get("alertKind")).isEqualTo("PAYOUT_REQUESTED");
            assertThat(req.payload().get("payoutRequestId")).isEqualTo(response.id().toString());
            assertThat(req.payload().get("settlementId")).isEqualTo(settlementId.toString());
            assertThat(req.payload().get("vendorId")).isEqualTo(vendorId.toString());
            assertThat(req.payload().get("amount")).isEqualTo(3000000.0);
            assertThat(req.payload().get("remainingBalanceAfter")).isEqualTo(5000000.0);
            assertThat(req.payload().get("vendorNote")).isEqualTo("Rut dot 2");
        }

        @Test
        void customerSupportCreatedEnqueuesOpsSupportRequestedToSupport() {
            AccountInternalApi accountInternalApi = mock(AccountInternalApi.class);
            SendNotificationUseCase sendNotificationUseCase = mock(SendNotificationUseCase.class);
            CustomerSupportNoticeAdapter adapter = new CustomerSupportNoticeAdapter(
                    accountInternalApi,
                    sendNotificationUseCase
            );
            adapter.setTransactionalEmailPort(transactionalEmailPort);

            when(accountInternalApi.findUsers(any(), eq(Role.ADMIN), eq(false), isNull()))
                    .thenReturn(Page.empty());

            UUID requestId = UUID.randomUUID();
            UUID ownerId = UUID.randomUUID();
            UUID orderId = UUID.randomUUID();
            UUID slotId = UUID.randomUUID();
            LocalDate desiredDate = LocalDate.of(2026, 12, 30);

            Request request = new Request(
                    requestId,
                    ownerId,
                    orderId,
                    "CHANGE_REQUEST",
                    "Can doi sang ngay khac",
                    desiredDate,
                    slotId,
                    "WAITING_REVIEW",
                    0L,
                    "idem-1",
                    "hash-1",
                    OffsetDateTime.now(),
                    OffsetDateTime.now(),
                    "MANUAL_SUPPORT",
                    false,
                    false,
                    null,
                    null,
                    null
            );

            adapter.created(request);

            ArgumentCaptor<EmailRequest> captor = ArgumentCaptor.forClass(EmailRequest.class);
            verify(transactionalEmailPort).enqueue(captor.capture());

            EmailRequest req = captor.getValue();
            assertThat(req.type()).isEqualTo(TransactionalEmailType.OPS_SUPPORT_REQUESTED);
            assertThat(req.businessKey()).isEqualTo("support-request:" + requestId + ":created");
            assertThat(req.recipientKey()).isEqualTo("OPS:SUPPORT");
            assertThat(req.payload().get("requestId")).isEqualTo(requestId.toString());
            assertThat(req.payload().get("orderId")).isEqualTo(orderId.toString());
            assertThat(req.payload().get("customerId")).isEqualTo(ownerId.toString());
            assertThat(req.payload().get("kind")).isEqualTo("CHANGE_REQUEST");
            assertThat(req.payload().get("desiredDate")).isEqualTo("2026-12-30");
            assertThat(req.payload().get("desiredSlotId")).isEqualTo(slotId.toString());
            assertThat(req.payload().get("message")).isEqualTo("Can doi sang ngay khac");
        }
    }
}
