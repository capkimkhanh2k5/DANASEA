package com.danasea.backend.modules.service.domain.ports;

import java.util.UUID;

public interface ActiveFlashSaleOptionPort {
    boolean hasActiveEnabledFlashSale(UUID optionId);
}
