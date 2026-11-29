package com.danasea.backend.modules.ai.application.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;

import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiItineraryJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiItineraryRepository;
import com.danasea.backend.modules.dispute.infrastructure.persistence.entities.DisputeJpaEntity;
import com.danasea.backend.modules.dispute.infrastructure.persistence.repositories.JpaDisputeRepository;
import com.danasea.backend.modules.operation.infrastructure.persistence.entities.PayoutRequestJpaEntity;
import com.danasea.backend.modules.operation.infrastructure.persistence.entities.ReviewJpaEntity;
import com.danasea.backend.modules.operation.infrastructure.persistence.repositories.JpaPayoutRequestRepository;
import com.danasea.backend.modules.operation.infrastructure.persistence.repositories.JpaReviewRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.PaymentJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.RefundJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaPaymentRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.EquipmentStore;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.modules.settlement.infrastructure.persistence.entities.SettlementJpaEntity;
import com.danasea.backend.modules.settlement.infrastructure.persistence.repositories.JpaSettlementRepository;
import com.danasea.backend.modules.vendor.infrastructure.persistence.entities.VendorJpaEntity;
import com.danasea.backend.modules.vendor.infrastructure.persistence.repositories.JpaVendorRepository;
import com.danasea.backend.shared.util.DisplayCodeFormatter;

class AiEntityReferenceResolverTest {

    private final JpaMasterOrderRepository masterRepo = mock(JpaMasterOrderRepository.class);
    private final JpaSubOrderRepository subRepo = mock(JpaSubOrderRepository.class);
    private final JpaDisputeRepository disputeRepo = mock(JpaDisputeRepository.class);
    private final AiEntityReferenceResolver resolver = new AiEntityReferenceResolver(masterRepo, subRepo, disputeRepo);

    @Test
    void stripUuidsRemovesUuidsContainingPhoneLikeSubstringsAndHandlesBlank() {
        String text = "Kiểm tra đơn 14ceea3b-a086-4975-854a-1bdbaedc8a1d giúp tôi";
        String stripped = AiEntityReferenceResolver.stripUuids(text);
        assertThat(stripped).doesNotContain("086-4975-854");
        assertThat(AiEntityReferenceResolver.stripUuids(null)).isNull();
        assertThat(AiEntityReferenceResolver.stripUuids("")).isEmpty();
    }

    @Test
    void extractorsFilterDeduplicateAndDetectReferences() {
        assertThat(resolver.extractUuids(null)).isEmpty();
        assertThat(resolver.extractUuids("   ")).isEmpty();
        assertThat(resolver.extractCodes(null, Set.of("ORD"))).isEmpty();
        assertThat(resolver.extractCodes("   ", Set.of("ORD"))).isEmpty();
        assertThat(resolver.containsOrderLikeReference("Xin chào")).isFalse();
        assertThat(resolver.containsOrderOrDisputeCode("Xin chào")).isFalse();

        UUID id = UUID.fromString("14ceea3b-a086-4975-854a-1bdbaedc8a1d");
        assertThat(resolver.extractUuids(id + " and " + id)).containsExactly(id);
        assertThat(resolver.containsOrderLikeReference("Đơn " + id)).isTrue();
        assertThat(resolver.containsOrderOrDisputeCode("Khiếu nại #DISP-77777704")).isTrue();
        assertThat(resolver.containsOrderLikeReference("Khiếu nại #DISP-77777704")).isFalse();

        var allCodes = resolver.extractCodes("#ord-7a2f1c4d ORD-7A2F1C4D #DISP-77777704", null);
        assertThat(allCodes).hasSize(2);
        var onlyOrd = resolver.extractCodes("#ord-7a2f1c4d #DISP-77777704", Set.of("ORD"));
        assertThat(onlyOrd).extracting(AiEntityReferenceResolver.ExtractedCode::normalizedCode)
                .containsExactly("ORD-7A2F1C4D");
    }

    @Test
    void resolvesCustomerMasterOrderByRandomUuidDisplayCodeAndBlocksOtherCustomers() {
        UUID customerA = UUID.randomUUID();
        UUID customerB = UUID.randomUUID();
        UUID orderId = UUID.fromString("7a2f1c4d-1234-4abc-9def-0123456789ab");
        MasterOrderJpaEntity order = master(orderId, customerA, "ORD-7A2F1C4D");

        when(masterRepo.findByCustomerIdAndOrderCodeIgnoreCase(customerA, "ORD-7A2F1C4D"))
                .thenReturn(Optional.of(order));
        when(masterRepo.findByCustomerIdAndOrderCodeIgnoreCase(customerB, "ORD-7A2F1C4D"))
                .thenReturn(Optional.empty());
        when(masterRepo.findByCustomerIdOrderByCreatedAtDesc(eq(customerB), any(Pageable.class)))
                .thenReturn(List.of());

        var owned = resolver.resolveOrderForCustomer(customerA, "Trạng thái đơn #ORD-7A2F1C4D");
        assertThat(owned).isPresent();
        assertThat(owned.get().masterOrderId()).isEqualTo(orderId);
        assertThat(owned.get().displayCode()).isEqualTo("ORD-7A2F1C4D");

        assertThat(resolver.resolveOrderForCustomer(customerB, "Trạng thái đơn #ORD-7A2F1C4D")).isEmpty();
        assertThat(resolver.resolveOrderForCustomer(null, "#ORD-7A2F1C4D")).isEmpty();
        assertThat(resolver.resolveOrderForCustomer(customerA, "   ")).isEmpty();
    }

    @Test
    void resolvesCustomerByUuidSeedAndFallbackScans() {
        UUID customer = UUID.randomUUID();
        UUID otherCustomer = UUID.randomUUID();
        UUID masterUuid = UUID.fromString("9c112233-1234-4abc-9def-0123456789ab");
        UUID subUuid = UUID.fromString("ec938b9f-1234-4abc-9def-0123456789ab");
        UUID seedMasterUuid = UUID.fromString("00010000-0000-0000-0000-000000000042");
        UUID seedSubUuid = UUID.fromString("00020000-0000-0000-0000-000000000015");

        MasterOrderJpaEntity masterOrder = master(masterUuid, customer, null);
        SubOrderJpaEntity subOrder = sub(subUuid, masterUuid, UUID.randomUUID(), null);
        MasterOrderJpaEntity seedMaster = master(seedMasterUuid, customer, "ORD-00010042");
        SubOrderJpaEntity seedSub = sub(seedSubUuid, seedMasterUuid, UUID.randomUUID(), "SUB-00020015");

        when(masterRepo.findById(masterUuid)).thenReturn(Optional.of(masterOrder));
        when(masterRepo.findById(subUuid)).thenReturn(Optional.empty());
        when(subRepo.findById(subUuid)).thenReturn(Optional.of(subOrder));
        when(masterRepo.findById(seedMasterUuid)).thenReturn(Optional.of(seedMaster));
        when(subRepo.findById(seedSubUuid)).thenReturn(Optional.of(seedSub));

        assertThat(resolver.resolveOrderForCustomer(customer, "Check " + masterUuid))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::displayCode).isEqualTo("ORD-9C112233");
        assertThat(resolver.resolveOrderForCustomer(otherCustomer, "Check " + masterUuid)).isEmpty();
        assertThat(resolver.resolveOrderForCustomer(customer, "Check " + subUuid))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::resolvedFromSubOrder).isEqualTo(true);
        assertThat(resolver.resolveOrderForCustomer(otherCustomer, "Check " + subUuid)).isEmpty();

        assertThat(resolver.resolveOrderForCustomer(customer, "#ORD-00010042"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::masterOrderId).isEqualTo(seedMasterUuid);
        assertThat(resolver.resolveOrderForCustomer(customer, "#SUB-00020015"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::subOrderId).isEqualTo(seedSubUuid);

        when(masterRepo.findByCustomerIdAndOrderCodeIgnoreCase(customer, "ORD-9C1122")).thenReturn(Optional.empty());
        when(masterRepo.findByCustomerIdOrderByCreatedAtDesc(eq(customer), any(Pageable.class)))
                .thenReturn(List.of(masterOrder));
        assertThat(resolver.resolveOrderForCustomer(customer, "DNS-9C1122"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::masterOrderId).isEqualTo(masterUuid);

        when(subRepo.findBySubOrderCodeIgnoreCase("SUB-EC938B")).thenReturn(Optional.empty());
        when(subRepo.findByMasterOrderIdIn(List.of(masterUuid))).thenReturn(List.of(subOrder));
        assertThat(resolver.resolveOrderForCustomer(customer, "#SUB-EC938B"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::subOrderId).isEqualTo(subUuid);

        when(masterRepo.findByCustomerIdOrderByCreatedAtDesc(eq(otherCustomer), any(Pageable.class)))
                .thenReturn(List.of());
        when(subRepo.findBySubOrderCodeIgnoreCase("SUB-999999")).thenReturn(Optional.empty());
        assertThat(resolver.resolveOrderForCustomer(otherCustomer, "#SUB-999999")).isEmpty();

        AiEntityReferenceResolver nullRepos = new AiEntityReferenceResolver(null, null, null);
        assertThat(nullRepos.resolveOrderForCustomer(customer, "#ORD-7A2F1C4D")).isEmpty();
        assertThat(nullRepos.resolveOrderForCustomer(customer, "#SUB-EC938B9F")).isEmpty();
    }

    @Test
    void resolvesCustomerSubOrderCodeAndLegacyDnsCode() {
        UUID customerId = UUID.randomUUID();
        UUID masterId = UUID.fromString("9c112233-1234-4abc-9def-0123456789ab");
        UUID subId = UUID.fromString("ec938b9f-1234-4abc-9def-0123456789ab");

        MasterOrderJpaEntity master = master(masterId, customerId, DisplayCodeFormatter.format(masterId, "ORD"));
        SubOrderJpaEntity sub = sub(subId, masterId, UUID.randomUUID(), "SUB-EC938B9F");

        when(subRepo.findBySubOrderCodeIgnoreCase("SUB-EC938B9F")).thenReturn(Optional.of(sub));
        when(masterRepo.findById(masterId)).thenReturn(Optional.of(master));
        when(masterRepo.findByCustomerIdAndOrderCodeIgnoreCase(customerId, "ORD-9C112233"))
                .thenReturn(Optional.of(master));

        var subResolved = resolver.resolveOrderForCustomer(customerId, "Kiểm tra đơn phụ #SUB-EC938B9F");
        assertThat(subResolved).isPresent();
        assertThat(subResolved.get().masterOrderId()).isEqualTo(masterId);
        assertThat(subResolved.get().subOrderId()).isEqualTo(subId);
        assertThat(subResolved.get().resolvedFromSubOrder()).isTrue();

        var dnsResolved = resolver.resolveOrderForCustomer(customerId, "DNS-9C112233");
        assertThat(dnsResolved).isPresent();
        assertThat(dnsResolved.get().masterOrderId()).isEqualTo(masterId);
    }

    @Test
    void resolvesVendorOrdersAcrossUuidSeedExactAndFallbackScansWithinScope() {
        UUID vendorA = UUID.randomUUID();
        UUID vendorB = UUID.randomUUID();
        UUID masterId = UUID.fromString("7a2f1c4d-1234-4abc-9def-0123456789ab");
        UUID subId = UUID.fromString("ec938b9f-1234-4abc-9def-0123456789ab");
        UUID seedMasterId = UUID.fromString("00010000-0000-0000-0000-000000000042");
        UUID seedSubId = UUID.fromString("00020000-0000-0000-0000-000000000015");

        MasterOrderJpaEntity masterOrder = master(masterId, UUID.randomUUID(), "ORD-7A2F1C4D");
        SubOrderJpaEntity subOrder = sub(subId, masterId, vendorA, "SUB-EC938B9F");
        SubOrderJpaEntity seedSub = sub(seedSubId, seedMasterId, vendorA, "SUB-00020015");

        assertThat(resolver.resolveOrderForVendor(null, "#SUB-EC938B9F")).isEmpty();
        assertThat(resolver.resolveOrderForVendor(vendorA, "  ")).isEmpty();
        assertThat(new AiEntityReferenceResolver(masterRepo, null, disputeRepo)
                .resolveOrderForVendor(vendorA, "#SUB-EC938B9F")).isEmpty();

        when(subRepo.findById(subId)).thenReturn(Optional.of(subOrder));
        when(subRepo.findById(masterId)).thenReturn(Optional.empty());
        when(subRepo.findByMasterOrderId(masterId)).thenReturn(List.of(subOrder));
        assertThat(resolver.resolveOrderForVendor(vendorA, "Sub " + subId))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::resolvedFromSubOrder).isEqualTo(true);
        assertThat(resolver.resolveOrderForVendor(vendorB, "Sub " + subId)).isEmpty();
        assertThat(resolver.resolveOrderForVendor(vendorA, "Master " + masterId))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::masterOrderId).isEqualTo(masterId);

        when(subRepo.findById(seedSubId)).thenReturn(Optional.of(seedSub));
        when(subRepo.findByMasterOrderId(seedMasterId)).thenReturn(List.of(seedSub));
        assertThat(resolver.resolveOrderForVendor(vendorA, "#SUB-00020015"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::subOrderId).isEqualTo(seedSubId);
        assertThat(resolver.resolveOrderForVendor(vendorA, "#ORD-00010042"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::masterOrderId).isEqualTo(seedMasterId);

        when(subRepo.findBySubOrderCodeIgnoreCase("SUB-EC938B9F")).thenReturn(Optional.of(subOrder));
        assertThat(resolver.resolveOrderForVendor(vendorA, "#SUB-EC938B9F"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::subOrderId).isEqualTo(subId);

        when(subRepo.findBySubOrderCodeIgnoreCase("SUB-EC938B")).thenReturn(Optional.empty());
        when(subRepo.findByVendorIdOrderByCreatedAtDesc(eq(vendorA), any(Pageable.class)))
                .thenReturn(List.of(subOrder));
        assertThat(resolver.resolveOrderForVendor(vendorA, "#SUB-EC938B"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::subOrderId).isEqualTo(subId);

        when(masterRepo.findByOrderCodeIgnoreCase("ORD-7A2F1C4D")).thenReturn(Optional.of(masterOrder));
        assertThat(resolver.resolveOrderForVendor(vendorA, "#ORD-7A2F1C4D"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::masterOrderId).isEqualTo(masterId);

        when(masterRepo.findByOrderCodeIgnoreCase("ORD-7A2F1C")).thenReturn(Optional.empty());
        when(masterRepo.findAllById(List.of(masterId))).thenReturn(List.of(masterOrder));
        assertThat(resolver.resolveOrderForVendor(vendorA, "DNS-7A2F1C"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::masterOrderId).isEqualTo(masterId);

        when(subRepo.findByVendorIdOrderByCreatedAtDesc(eq(vendorB), any(Pageable.class))).thenReturn(List.of());
        assertThat(resolver.resolveOrderForVendor(vendorB, "#ORD-7A2F1C4D")).isEmpty();
    }

    @Test
    void resolvesAdminOrdersAcrossUuidSeedExactAndFallbackScans() {
        UUID masterId = UUID.fromString("7a2f1c4d-1234-4abc-9def-0123456789ab");
        UUID subId = UUID.fromString("ec938b9f-1234-4abc-9def-0123456789ab");
        UUID seedMasterId = UUID.fromString("00010000-0000-0000-0000-000000000042");
        UUID seedSubId = UUID.fromString("00020000-0000-0000-0000-000000000015");

        MasterOrderJpaEntity masterOrder = master(masterId, UUID.randomUUID(), "ORD-7A2F1C4D");
        SubOrderJpaEntity subOrder = sub(subId, masterId, UUID.randomUUID(), "SUB-EC938B9F");
        MasterOrderJpaEntity seedMaster = master(seedMasterId, UUID.randomUUID(), "ORD-00010042");
        SubOrderJpaEntity seedSub = sub(seedSubId, seedMasterId, UUID.randomUUID(), "SUB-00020015");

        assertThat(resolver.resolveOrderForAdmin(null)).isEmpty();
        assertThat(resolver.resolveOrderForAdmin("  ")).isEmpty();

        when(masterRepo.findById(masterId)).thenReturn(Optional.of(masterOrder));
        when(masterRepo.findById(subId)).thenReturn(Optional.empty());
        when(subRepo.findById(subId)).thenReturn(Optional.of(subOrder));
        assertThat(resolver.resolveOrderForAdmin("Master " + masterId))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::masterOrderId).isEqualTo(masterId);
        assertThat(resolver.resolveOrderForAdmin("Sub " + subId))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::subOrderId).isEqualTo(subId);

        when(subRepo.findById(seedSubId)).thenReturn(Optional.of(seedSub));
        when(masterRepo.findById(seedMasterId)).thenReturn(Optional.of(seedMaster));
        assertThat(resolver.resolveOrderForAdmin("#SUB-00020015"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::subOrderId).isEqualTo(seedSubId);
        assertThat(resolver.resolveOrderForAdmin("#ORD-00010042"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::masterOrderId).isEqualTo(seedMasterId);

        when(subRepo.findBySubOrderCodeIgnoreCase("SUB-EC938B9F")).thenReturn(Optional.of(subOrder));
        when(masterRepo.findByOrderCodeIgnoreCase("ORD-7A2F1C4D")).thenReturn(Optional.of(masterOrder));
        assertThat(resolver.resolveOrderForAdmin("#SUB-EC938B9F"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::subOrderId).isEqualTo(subId);
        assertThat(resolver.resolveOrderForAdmin("#ORD-7A2F1C4D"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::masterOrderId).isEqualTo(masterId);

        when(subRepo.findBySubOrderCodeIgnoreCase("SUB-EC938B")).thenReturn(Optional.empty());
        when(subRepo.findAll(any(Pageable.class))).thenReturn(new PageImpl<>(List.of(subOrder)));
        assertThat(resolver.resolveOrderForAdmin("#SUB-EC938B"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::subOrderId).isEqualTo(subId);

        when(masterRepo.findByOrderCodeIgnoreCase("ORD-7A2F1C")).thenReturn(Optional.empty());
        when(masterRepo.findAll(any(Pageable.class))).thenReturn(new PageImpl<>(List.of(masterOrder)));
        assertThat(resolver.resolveOrderForAdmin("DNS-7A2F1C"))
                .get().extracting(AiEntityReferenceResolver.ResolvedOrder::masterOrderId).isEqualTo(masterId);

        assertThat(new AiEntityReferenceResolver(null, null, null).resolveOrderForAdmin("#ORD-7A2F1C4D")).isEmpty();
    }

    @Test
    void resolvesDisputeWithinVendorScopeOnlyAndHandlesUuidAndFallbackScan() {
        UUID vendorA = UUID.randomUUID();
        UUID vendorB = UUID.randomUUID();
        UUID subId = UUID.randomUUID();
        UUID seedDisputeId = UUID.fromString("77777777-7777-7777-7777-777777777704");
        UUID randomDisputeId = UUID.fromString("a1b2c3d4-1234-4abc-9def-0123456789ab");

        DisputeJpaEntity seedDispute = new DisputeJpaEntity();
        seedDispute.setId(seedDisputeId);
        seedDispute.setSubOrderId(subId);

        DisputeJpaEntity randomDispute = new DisputeJpaEntity();
        randomDispute.setId(randomDisputeId);
        randomDispute.setSubOrderId(subId);

        DisputeJpaEntity unlinkedDispute = new DisputeJpaEntity();
        unlinkedDispute.setId(UUID.randomUUID());
        unlinkedDispute.setSubOrderId(null);

        SubOrderJpaEntity sub = sub(subId, UUID.randomUUID(), vendorA, "SUB-11112222");

        when(disputeRepo.findById(seedDisputeId)).thenReturn(Optional.of(seedDispute));
        when(disputeRepo.findById(randomDisputeId)).thenReturn(Optional.of(randomDispute));
        when(disputeRepo.findById(unlinkedDispute.getId())).thenReturn(Optional.of(unlinkedDispute));
        when(disputeRepo.findAll(any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(seedDispute, randomDispute)));
        when(subRepo.findById(subId)).thenReturn(Optional.of(sub));

        assertThat(resolver.resolveDisputeForVendor(null, "#DISP-77777704")).isEmpty();
        assertThat(resolver.resolveDisputeForAdmin("   ")).isEmpty();
        assertThat(new AiEntityReferenceResolver(masterRepo, subRepo, null).resolveDisputeForAdmin("#DISP-77777704")).isEmpty();

        assertThat(resolver.resolveDisputeForVendor(vendorA, "Tóm tắt #DISP-77777704")).contains(seedDisputeId);
        assertThat(resolver.resolveDisputeForVendor(vendorB, "Tóm tắt #DISP-77777704")).isEmpty();
        assertThat(resolver.resolveDisputeForAdmin("Tóm tắt #DISP-77777704")).contains(seedDisputeId);

        assertThat(resolver.resolveDisputeForVendor(vendorA, "Dispute " + randomDisputeId)).contains(randomDisputeId);
        assertThat(resolver.resolveDisputeForVendor(vendorB, "Dispute " + randomDisputeId)).isEmpty();
        assertThat(resolver.resolveDisputeForVendor(vendorA, "Unlinked " + unlinkedDispute.getId())).isEmpty();
        assertThat(resolver.resolveDisputeForAdmin("Random #DISP-A1B2C3D4")).contains(randomDisputeId);
        assertThat(resolver.resolveDisputeForVendor(vendorA, "Random #DISP-A1B2C3D4")).contains(randomDisputeId);
    }

    @Test
    void resolvesAllExtendedStandardizedCodesViaIndexedQueriesAndRespectsScope() {
        JpaServiceRepository serviceRepo = mock(JpaServiceRepository.class);
        JpaServiceSlotRepository slotRepo = mock(JpaServiceSlotRepository.class);
        JpaAiItineraryRepository itineraryRepo = mock(JpaAiItineraryRepository.class);
        JpaReviewRepository reviewRepo = mock(JpaReviewRepository.class);
        JpaVendorRepository vendorRepo = mock(JpaVendorRepository.class);
        JpaRefundRepository refundRepo = mock(JpaRefundRepository.class);
        JpaPayoutRequestRepository payoutRepo = mock(JpaPayoutRequestRepository.class);
        JpaPaymentRepository paymentRepo = mock(JpaPaymentRepository.class);
        JpaSettlementRepository settlementRepo = mock(JpaSettlementRepository.class);
        EquipmentStore equipmentStore = mock(EquipmentStore.class);

        resolver.setExtendedRepositories(serviceRepo, slotRepo, itineraryRepo, reviewRepo, vendorRepo,
                refundRepo, payoutRepo, paymentRepo, settlementRepo, equipmentStore);

        UUID customerA = UUID.randomUUID();
        UUID vendorA = UUID.randomUUID();
        UUID vendorB = UUID.randomUUID();

        UUID srvId = UUID.fromString("4190046d-1234-4abc-9def-0123456789ab");
        ServiceJpaEntity srv = new ServiceJpaEntity();
        srv.setId(srvId);
        srv.setServiceCode("SRV-4190046D");
        when(serviceRepo.findByServiceCodeIgnoreCase("SRV-4190046D")).thenReturn(Optional.of(srv));
        assertThat(resolver.resolveServiceId("Chi tiết #SRV-4190046D")).contains(srvId);
        assertThat(resolver.resolveServiceId("Legacy #SVC-4190046D")).contains(srvId);

        UUID slotId = UUID.fromString("85e6bffc-1234-4abc-9def-0123456789ab");
        ServiceSlotJpaEntity slot = new ServiceSlotJpaEntity();
        slot.setId(slotId);
        slot.setSlotCode("SLOT-85E6BFFC");
        when(slotRepo.findBySlotCodeIgnoreCase("SLOT-85E6BFFC")).thenReturn(Optional.of(slot));
        assertThat(resolver.resolveSlotId("Thời tiết ca #SLOT-85E6BFFC")).contains(slotId);

        UUID itinId = UUID.fromString("3b2c4d5e-1234-4abc-9def-0123456789ab");
        AiItineraryJpaEntity itin = new AiItineraryJpaEntity();
        itin.setId(itinId);
        itin.setOwnerId(customerA);
        itin.setItineraryCode("ITIN-3B2C4D5E");
        when(itineraryRepo.findByOwnerIdAndItineraryCodeIgnoreCase(customerA, "ITIN-3B2C4D5E")).thenReturn(Optional.of(itin));
        assertThat(resolver.resolveItineraryForCustomer(customerA, "Xem lịch trình #ITIN-3B2C4D5E")).contains(itinId);
        assertThat(resolver.resolveItineraryForCustomer(UUID.randomUUID(), "Xem lịch trình #ITIN-3B2C4D5E")).isEmpty();

        UUID revId = UUID.fromString("5a6b7c8d-1234-4abc-9def-0123456789ab");
        ReviewJpaEntity rev = new ReviewJpaEntity();
        rev.setId(revId);
        rev.setVendorId(vendorA);
        rev.setReviewCode("REV-5A6B7C8D");
        when(reviewRepo.findByReviewCodeIgnoreCase("REV-5A6B7C8D")).thenReturn(Optional.of(rev));
        assertThat(resolver.resolveReviewForVendor(vendorA, "Trả lời #REV-5A6B7C8D")).contains(revId);
        assertThat(resolver.resolveReviewForVendor(vendorB, "Trả lời #REV-5A6B7C8D")).isEmpty();

        UUID vndId = UUID.fromString("9a8b7c6d-1234-4abc-9def-0123456789ab");
        VendorJpaEntity vnd = new VendorJpaEntity();
        vnd.setId(vndId);
        vnd.setVendorCode("VEN-9A8B7C6D");
        when(vendorRepo.findByVendorCodeIgnoreCase("VEN-9A8B7C6D")).thenReturn(Optional.of(vnd));
        assertThat(resolver.resolveVendorId("Kiểm tra #VEN-9A8B7C6D")).contains(vndId);
        assertThat(resolver.resolveVendorId("Legacy #VND-9A8B7C6D")).contains(vndId);

        UUID payoutId = UUID.fromString("18b958c2-28cb-4f1a-b67c-96beec944919");
        PayoutRequestJpaEntity payout = new PayoutRequestJpaEntity();
        payout.setId(payoutId);
        payout.setVendorId(vendorA);
        payout.setPayoutCode("PAYV-18B958C2");
        when(payoutRepo.findByPayoutCodeIgnoreCase("PAYV-18B958C2")).thenReturn(Optional.of(payout));
        assertThat(resolver.resolvePayoutId(vendorA, "Lệnh rút #PAYV-18B958C2")).contains(payoutId);
        assertThat(resolver.resolvePayoutId(vendorA, "Legacy #PAY-18B958C2")).contains(payoutId);
        assertThat(resolver.resolvePayoutId(vendorB, "Lệnh rút #PAYV-18B958C2")).isEmpty();

        UUID paymentId = UUID.fromString("28c958c2-28cb-4f1a-b67c-96beec944919");
        PaymentJpaEntity payment = new PaymentJpaEntity();
        payment.setId(paymentId);
        payment.setPaymentCode("PAYU-28C958C2");
        when(paymentRepo.findByPaymentCodeIgnoreCase("PAYU-28C958C2")).thenReturn(Optional.of(payment));
        assertThat(resolver.resolvePaymentId("Giao dịch #PAYU-28C958C2")).contains(paymentId);

        UUID stlId = UUID.fromString("38d958c2-28cb-4f1a-b67c-96beec944919");
        SettlementJpaEntity stl = new SettlementJpaEntity();
        stl.setId(stlId);
        stl.setVendorId(vendorA);
        stl.setSettlementCode("STL-38D958C2");
        when(settlementRepo.findBySettlementCodeIgnoreCase("STL-38D958C2")).thenReturn(Optional.of(stl));
        assertThat(resolver.resolveSettlementId(vendorA, "Kỳ đối soát #STL-38D958C2")).contains(stlId);

        UUID eqpId = UUID.fromString("48e958c2-28cb-4f1a-b67c-96beec944919");
        when(equipmentStore.findIdByEquipmentCode(vendorA, "EQP-48E958C2")).thenReturn(Optional.of(eqpId));
        assertThat(resolver.resolveEquipmentForVendor(vendorA, "Thiết bị #EQP-48E958C2")).contains(eqpId);
        assertThat(resolver.resolveEquipmentForVendor(vendorA, "Legacy #EQ-48E958C2")).contains(eqpId);

        UUID refId = UUID.fromString("58f958c2-28cb-4f1a-b67c-96beec944919");
        RefundJpaEntity ref = new RefundJpaEntity();
        ref.setId(refId);
        ref.setRefundCode("REF-58F958C2");
        when(refundRepo.findByRefundCodeIgnoreCase("REF-58F958C2")).thenReturn(Optional.of(ref));
        assertThat(resolver.resolveRefundId(null, "Hoàn tiền #REF-58F958C2")).contains(refId);
    }

    private static MasterOrderJpaEntity master(UUID id, UUID customerId, String orderCode) {
        MasterOrderJpaEntity entity = new MasterOrderJpaEntity();
        entity.setId(id);
        entity.setCustomerId(customerId);
        entity.setOrderCode(orderCode);
        return entity;
    }

    private static SubOrderJpaEntity sub(UUID id, UUID masterOrderId, UUID vendorId, String subOrderCode) {
        SubOrderJpaEntity entity = new SubOrderJpaEntity();
        entity.setId(id);
        entity.setMasterOrderId(masterOrderId);
        entity.setVendorId(vendorId);
        entity.setSubOrderCode(subOrderCode);
        return entity;
    }
}
