package com.danasea.backend.modules.flashsale.application;

import com.danasea.backend.modules.flashsale.domain.FlashSale;
import com.danasea.backend.modules.flashsale.domain.FlashSaleCampaign;
import com.danasea.backend.modules.flashsale.domain.FlashSalePricing.Policy;
import com.danasea.backend.modules.flashsale.domain.FlashSalePricing.Snapshot;
import java.math.BigDecimal;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

public interface FlashSaleStore {
    record Option(UUID serviceId, UUID optionId, UUID vendorId, BigDecimal price, String pricingUnit,
            String name, String nameEn, String image, boolean eligible, UUID categoryId) {
        public Option(UUID serviceId, UUID optionId, UUID vendorId, BigDecimal price, String pricingUnit,
                String name, String image, boolean eligible, UUID categoryId) {
            this(serviceId, optionId, vendorId, price, pricingUnit, name, null, image, eligible, categoryId);
        }

        public Option(UUID serviceId, UUID optionId, UUID vendorId, BigDecimal price, String pricingUnit,
                String name, String image, boolean eligible) {
            this(serviceId, optionId, vendorId, price, pricingUnit, name, null, image, eligible, null);
        }
    }
    record Usage(int quantity, BigDecimal budget, int reservedQuantity, int consumedQuantity,
            long releasedQuantity, BigDecimal reservedBudget, BigDecimal consumedBudget, BigDecimal releasedBudget) {
        public static Usage empty() {
            return new Usage(0, BigDecimal.ZERO, 0, 0, 0L, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO);
        }
    }
    record Request(UUID bookingId, String fingerprint) {}
    Option option(UUID serviceId, UUID optionId);
    default Map<UUID, Option> optionsByOptionIds(Collection<UUID> optionIds) { return Map.of(); }
    List<Option> eligible(int page, int size);
    Policy policy(UUID id);
    Policy latestPolicy(UUID vendorId);
    Policy createPolicy(Policy policy, UUID actor);
    List<Policy> policies(UUID vendorId);
    FlashSale sale(UUID id, boolean lock);
    List<FlashSale> sales(int page, int size);
    List<FlashSale> enabledSales();
    default Map<UUID, List<FlashSale>> enabledSalesByServiceIds(Collection<UUID> serviceIds) { return Map.of(); }
    void save(FlashSale sale);
    void delete(UUID id);
    void saveCampaign(FlashSaleCampaign campaign);
    FlashSaleCampaign campaign(UUID id, boolean lock);
    List<FlashSaleCampaign> campaigns(int page, int size);
    Map<UUID, FlashSaleCampaign> campaignsByIds(Collection<UUID> campaignIds);
    List<FlashSale> salesByCampaign(UUID campaignId, boolean lock);
    default Map<UUID, List<FlashSale>> salesByCampaignIds(Collection<UUID> campaignIds) { return Map.of(); }
    void deleteCampaign(UUID id);
    Usage usage(UUID id);
    default Map<UUID, Usage> usagesBySaleIds(Collection<UUID> saleIds) { return Map.of(); }
    default int usageByCustomer(UUID saleId, UUID customerId) { return 0; }
    default Map<UUID, Integer> usageByCustomerForSales(Collection<UUID> saleIds, UUID customerId) {
        if (saleIds == null || saleIds.isEmpty() || customerId == null) return Map.of();
        Map<UUID, Integer> result = new HashMap<>();
        for (UUID saleId : saleIds) {
            if (saleId != null) {
                result.put(saleId, usageByCustomer(saleId, customerId));
            }
        }
        return result;
    }
    void allocate(UUID saleId, UUID bookingId, UUID itemId, String pricingUnit, Snapshot snapshot);
    default void allocate(UUID saleId, UUID bookingId, UUID itemId, UUID customerId, String pricingUnit, Snapshot snapshot) {
        allocate(saleId, bookingId, itemId, pricingUnit, snapshot);
    }
    Optional<Snapshot> snapshot(UUID itemId);
    boolean hasAllocation(UUID bookingId);
    default List<UUID> saleIdsByBooking(UUID bookingId) { return List.of(); }
    Request lockRequest(UUID customerId, String key);
    void saveRequest(UUID customerId, String key, String fingerprint, UUID bookingId);
}
