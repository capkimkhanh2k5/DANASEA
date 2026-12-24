package com.danasea.backend.modules.flashsale;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import com.danasea.backend.modules.flashsale.application.FlashSaleService;
import com.danasea.backend.modules.flashsale.application.FlashSaleService.CampaignDetail;
import com.danasea.backend.modules.flashsale.application.FlashSaleService.CampaignItemRequest;
import com.danasea.backend.modules.flashsale.application.FlashSaleService.CreateCampaignRequest;
import com.danasea.backend.modules.flashsale.application.FlashSaleStore;
import com.danasea.backend.modules.flashsale.domain.FlashSale;
import com.danasea.backend.modules.flashsale.domain.FlashSaleCampaign;
import com.danasea.backend.modules.flashsale.domain.FlashSaleException;
import com.danasea.backend.modules.flashsale.domain.FlashSalePricing.Policy;
import com.danasea.backend.modules.order.infrastructure.adapters.CommissionPolicyAdapter;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class FlashSaleCampaignServiceTest {

    private final FlashSaleStore store = mock(FlashSaleStore.class);
    private final AuditLogInternalApi audit = mock(AuditLogInternalApi.class);
    private final CommissionPolicyAdapter commissionPolicy = mock(CommissionPolicyAdapter.class);
    private FlashSaleService service;

    private final Instant now = Instant.parse("2026-12-24T08:00:00Z");
    private final UUID actorId = UUID.randomUUID();
    private final UUID vendorId = UUID.randomUUID();
    private final UUID otherVendorId = UUID.randomUUID();
    private final UUID categoryA = UUID.randomUUID();
    private final UUID categoryB = UUID.randomUUID();
    private final UUID serviceA = UUID.randomUUID();
    private final UUID optionA = UUID.randomUUID();
    private final UUID serviceB = UUID.randomUUID();
    private final UUID optionB = UUID.randomUUID();
    private final UUID serviceOther = UUID.randomUUID();
    private final UUID optionOther = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        service = new FlashSaleService(store, audit, commissionPolicy);
        service.setClock(Clock.fixed(now, ZoneOffset.UTC));

        Policy policy = new Policy(
                null,
                vendorId,
                1,
                new BigDecimal("0.10"),
                new BigDecimal("0.80"),
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                "PLATFORM_CONFIG"
        );
        when(store.option(serviceA, optionA)).thenReturn(new FlashSaleStore.Option(
                serviceA, optionA, vendorId, new BigDecimal("500000"), "PER_PACKAGE", "Tour A", null, true, categoryA));
        when(store.option(serviceB, optionB)).thenReturn(new FlashSaleStore.Option(
                serviceB, optionB, vendorId, new BigDecimal("600000"), "PER_PERSON", "Tour B", null, true, categoryA));
        when(store.option(serviceOther, optionOther)).thenReturn(new FlashSaleStore.Option(
                serviceOther, optionOther, otherVendorId, new BigDecimal("700000"), "PER_PERSON", "Tour Other", null, true, categoryB));
        when(commissionPolicy.resolveFlashSalePolicy(vendorId, serviceA, null)).thenReturn(policy);
        when(commissionPolicy.resolveFlashSalePolicy(vendorId, serviceB, null)).thenReturn(policy);
        when(store.usage(any(UUID.class))).thenReturn(new FlashSaleStore.Usage(
                0, BigDecimal.ZERO, 0, 0, 0L, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO));
    }

    @Test
    @DisplayName("createCampaign persists parent campaign + DRAFT children with shared campaignId and aggregated totals")
    void createCampaignSuccess() {
        OffsetDateTime starts = OffsetDateTime.ofInstant(now.plusSeconds(3600), ZoneOffset.UTC);
        OffsetDateTime ends = OffsetDateTime.ofInstant(now.plusSeconds(86400), ZoneOffset.UTC);
        CreateCampaignRequest req = new CreateCampaignRequest(
                "Flash Sale Cuối Tuần",
                "VENDOR",
                vendorId,
                starts,
                ends,
                List.of(
                        new CampaignItemRequest(serviceA, optionA, new BigDecimal("25000"), 10, new BigDecimal("250000")),
                        new CampaignItemRequest(serviceB, optionB, new BigDecimal("30000"), 15, new BigDecimal("450000"))
                )
        );

        CampaignDetail detail = service.createCampaign(req, actorId);

        assertThat(detail.campaign().name()).isEqualTo("Flash Sale Cuối Tuần");
        assertThat(detail.campaign().scopeType()).isEqualTo("VENDOR");
        assertThat(detail.status()).isEqualTo("DRAFT");
        assertThat(detail.itemCount()).isEqualTo(2);
        assertThat(detail.draftCount()).isEqualTo(2);
        assertThat(detail.totalQuota()).isEqualTo(25);
        assertThat(detail.totalBudget()).isEqualByComparingTo("700000");

        UUID campaignId = detail.campaign().id();
        verify(store).saveCampaign(argThat(c -> c.id().equals(campaignId) && "VENDOR".equals(c.scopeType())));
        verify(store, times(2)).save(argThat(s -> campaignId.equals(s.campaignId()) && "DRAFT".equals(s.status())));
    }

    @Test
    @DisplayName("createCampaign rejects blank name, invalid scope, and duplicate service/option pairs")
    void createCampaignRejectsInvalidInputs() {
        OffsetDateTime starts = OffsetDateTime.ofInstant(now.plusSeconds(3600), ZoneOffset.UTC);
        OffsetDateTime ends = OffsetDateTime.ofInstant(now.plusSeconds(86400), ZoneOffset.UTC);

        assertThatThrownBy(() -> service.createCampaign(
                new CreateCampaignRequest("   ", "CATEGORY", UUID.randomUUID(), starts, ends,
                        List.of(new CampaignItemRequest(serviceA, optionA, new BigDecimal("20000"), 5, new BigDecimal("100000")))),
                actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessage("INVALID_CAMPAIGN_NAME");

        assertThatThrownBy(() -> service.createCampaign(
                new CreateCampaignRequest("Sale Hè", "ALL", null, starts, ends,
                        List.of(new CampaignItemRequest(serviceA, optionA, new BigDecimal("20000"), 5, new BigDecimal("100000")))),
                actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessage("INVALID_CAMPAIGN_SCOPE");

        assertThatThrownBy(() -> service.createCampaign(
                new CreateCampaignRequest("Sale Hè", "SPECIFIC", null, starts, ends,
                        List.of(
                                new CampaignItemRequest(serviceA, optionA, new BigDecimal("20000"), 5, new BigDecimal("100000")),
                                new CampaignItemRequest(serviceA, optionA, new BigDecimal("25000"), 10, new BigDecimal("250000"))
                        )),
                actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessage("DUPLICATE_CAMPAIGN_OPTION");

        verify(store, never()).saveCampaign(any());
    }

    @Test
    @DisplayName("activateCampaign enables all DRAFT children and cancelCampaign cancels active children")
    void activateAndCancelCampaign() {
        UUID campaignId = UUID.randomUUID();
        FlashSaleCampaign campaign = new FlashSaleCampaign(
                campaignId, "Sale Biển Đảo", "CATEGORY", categoryA,
                now.plusSeconds(3600), now.plusSeconds(86400), actorId, now);
        FlashSale draft1 = new FlashSale(
                UUID.randomUUID(), serviceA, optionA, "DRAFT", new BigDecimal("20000"),
                campaign.startsAt(), campaign.endsAt(), 10, new BigDecimal("200000"), null, null, actorId, campaignId);
        FlashSale draft2 = new FlashSale(
                UUID.randomUUID(), serviceB, optionB, "DRAFT", new BigDecimal("25000"),
                campaign.startsAt(), campaign.endsAt(), 10, new BigDecimal("250000"), null, null, actorId, campaignId);

        when(store.campaign(campaignId, true)).thenReturn(campaign);
        when(store.salesByCampaign(campaignId, true)).thenReturn(List.of(draft1, draft2));

        CampaignDetail activated = service.activateCampaign(campaignId, actorId);
        assertThat(activated.status()).isEqualTo("ENABLED");
        assertThat(activated.enabledCount()).isEqualTo(2);
        verify(store, times(2)).save(argThat(s -> "ENABLED".equals(s.status())));

        when(store.salesByCampaign(campaignId, true))
                .thenReturn(activated.items().stream().map(FlashSaleService.AdminDetail::flashSale).toList());
        CampaignDetail cancelled = service.cancelCampaign(campaignId, actorId);
        assertThat(cancelled.status()).isEqualTo("CANCELLED");
        assertThat(cancelled.cancelledCount()).isEqualTo(2);
        verify(store, atLeastOnce()).save(argThat(s -> "CANCELLED".equals(s.status())));
    }

    @Test
    @DisplayName("deleteCampaign removes DRAFT campaign + children, and rejects campaign with ENABLED child")
    void deleteCampaignGuardsImmutableChildren() {
        UUID draftCampaignId = UUID.randomUUID();
        FlashSaleCampaign draftCampaign = new FlashSaleCampaign(
                draftCampaignId, "Nháp Tour", "SPECIFIC", null,
                now.plusSeconds(3600), now.plusSeconds(86400), actorId, now);
        FlashSale draftChild = new FlashSale(
                UUID.randomUUID(), serviceA, optionA, "DRAFT", new BigDecimal("20000"),
                draftCampaign.startsAt(), draftCampaign.endsAt(), 5, new BigDecimal("100000"), null, null, actorId, draftCampaignId);

        when(store.campaign(draftCampaignId, true)).thenReturn(draftCampaign);
        when(store.salesByCampaign(draftCampaignId, true)).thenReturn(List.of(draftChild));

        service.deleteCampaign(draftCampaignId, actorId);
        verify(store).delete(draftChild.id());
        verify(store).deleteCampaign(draftCampaignId);

        UUID enabledCampaignId = UUID.randomUUID();
        FlashSaleCampaign enabledCampaign = new FlashSaleCampaign(
                enabledCampaignId, "Đang chạy", "SPECIFIC", null,
                now.plusSeconds(3600), now.plusSeconds(86400), actorId, now);
        FlashSale enabledChild = new FlashSale(
                UUID.randomUUID(), serviceA, optionA, "ENABLED", new BigDecimal("20000"),
                enabledCampaign.startsAt(), enabledCampaign.endsAt(), 5, new BigDecimal("100000"),
                new BigDecimal("500000"), UUID.randomUUID(), actorId, enabledCampaignId);

        when(store.campaign(enabledCampaignId, true)).thenReturn(enabledCampaign);
        when(store.salesByCampaign(enabledCampaignId, true)).thenReturn(List.of(enabledChild));

        assertThatThrownBy(() -> service.deleteCampaign(enabledCampaignId, actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessage("FLASH_SALE_TERMS_IMMUTABLE");
        verify(store, never()).deleteCampaign(enabledCampaignId);
    }

    @Test
    @DisplayName("createCampaign validates scope target presence, ownership, SPECIFIC null target, and budget >= unitSubsidy")
    void createCampaignEnforcesScopeIntegrityAndBudget() {
        OffsetDateTime starts = OffsetDateTime.ofInstant(now.plusSeconds(3600), ZoneOffset.UTC);
        OffsetDateTime ends = OffsetDateTime.ofInstant(now.plusSeconds(86400), ZoneOffset.UTC);

        // CATEGORY without scopeTargetId -> INVALID_CAMPAIGN_SCOPE
        assertThatThrownBy(() -> service.createCampaign(
                new CreateCampaignRequest("Missing Target", "CATEGORY", null, starts, ends,
                        List.of(new CampaignItemRequest(serviceA, optionA, new BigDecimal("20000"), 5, new BigDecimal("100000")))),
                actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessage("INVALID_CAMPAIGN_SCOPE");

        // VENDOR item belonging to different vendor -> CAMPAIGN_ITEM_SCOPE_MISMATCH
        assertThatThrownBy(() -> service.createCampaign(
                new CreateCampaignRequest("Wrong Vendor Item", "VENDOR", vendorId, starts, ends,
                        List.of(new CampaignItemRequest(serviceOther, optionOther, new BigDecimal("20000"), 5, new BigDecimal("100000")))),
                actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessage("CAMPAIGN_ITEM_SCOPE_MISMATCH");

        // CATEGORY item belonging to different category -> CAMPAIGN_ITEM_SCOPE_MISMATCH
        assertThatThrownBy(() -> service.createCampaign(
                new CreateCampaignRequest("Wrong Category Item", "CATEGORY", categoryA, starts, ends,
                        List.of(new CampaignItemRequest(serviceOther, optionOther, new BigDecimal("20000"), 5, new BigDecimal("100000")))),
                actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessage("CAMPAIGN_ITEM_SCOPE_MISMATCH");

        // budget < unitSubsidy rejected upfront -> BUDGET_BELOW_ONE_UNIT
        assertThatThrownBy(() -> service.createCampaign(
                new CreateCampaignRequest("Low Budget", "SPECIFIC", UUID.randomUUID(), starts, ends,
                        List.of(new CampaignItemRequest(serviceA, optionA, new BigDecimal("30000"), 5, new BigDecimal("25000")))),
                actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessage("BUDGET_BELOW_ONE_UNIT");

        // SPECIFIC clears extraneous scopeTargetId
        CampaignDetail specific = service.createCampaign(
                new CreateCampaignRequest("Gói Chọn Lọc", "SPECIFIC", UUID.randomUUID(), starts, ends,
                        List.of(new CampaignItemRequest(serviceA, optionA, new BigDecimal("20000"), 5, new BigDecimal("100000")))),
                actorId);
        assertThat(specific.campaign().scopeTargetId()).isNull();
    }

    @Test
    @DisplayName("campaign child update locks serviceId/optionId/window, and deleting last DRAFT child deletes orphan campaign")
    void childUpdateLockedAndOrphanCampaignCleaned() {
        UUID campaignId = UUID.randomUUID();
        UUID childId = UUID.randomUUID();
        Instant starts = now.plusSeconds(3600);
        Instant ends = now.plusSeconds(86400);
        FlashSale draftChild = new FlashSale(
                childId, serviceA, optionA, "DRAFT", new BigDecimal("20000"),
                starts, ends, 5, new BigDecimal("100000"), null, null, actorId, campaignId);

        when(store.sale(childId, true)).thenReturn(draftChild);

        // Changing window on a campaign child throws CAMPAIGN_ITEM_TERMS_LOCKED
        assertThatThrownBy(() -> service.update(
                childId,
                new FlashSaleService.Terms(
                        serviceA, optionA, new BigDecimal("25000"),
                        OffsetDateTime.ofInstant(starts, ZoneOffset.UTC),
                        OffsetDateTime.ofInstant(ends.plusSeconds(600), ZoneOffset.UTC),
                        5, new BigDecimal("125000")),
                actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessage("CAMPAIGN_ITEM_TERMS_LOCKED");

        // Deleting last child removes orphan campaign
        when(store.sale(childId, false)).thenReturn(draftChild);
        when(store.salesByCampaign(campaignId, false)).thenReturn(List.of());
        service.delete(childId, actorId);
        verify(store).delete(childId);
        verify(store).deleteCampaign(campaignId);
    }
}
