package com.danasea.backend.modules.service.domain.ports;

import java.util.UUID;

public interface ActiveFlashSaleOptionPort {
    boolean hasActiveEnabledFlashSale(UUID optionId);

    default boolean hasActiveEnabledFlashSaleForService(UUID serviceId) {
        return false;
    }

    default boolean hasActiveEnabledCategoryFlashSaleForService(UUID serviceId) {
        return false;
    }
}
