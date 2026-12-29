package com.danasea.backend.modules.flashsale.domain;

import java.util.UUID;

public class FlashSaleException extends IllegalArgumentException {
    private final String code;
    private final UUID flashSaleId;
    private final UUID slotId;

    public FlashSaleException(String code) {
        this(code, null, null, null);
    }

    private FlashSaleException(String code, UUID flashSaleId, UUID slotId, FlashSaleException cause) {
        super(code, cause);
        this.code = code;
        this.flashSaleId = flashSaleId;
        this.slotId = slotId;
    }

    public FlashSaleException forBookingItem(UUID flashSaleId, UUID slotId) {
        return new FlashSaleException(code, flashSaleId, slotId, this);
    }

    public String code() { return code; }
    public UUID flashSaleId() { return flashSaleId; }
    public UUID slotId() { return slotId; }
}
