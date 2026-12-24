package com.danasea.backend.modules.service.domain.exceptions;

public class ActiveFlashSaleOptionLockedException extends RuntimeException {
    public ActiveFlashSaleOptionLockedException() {
        super("Option price and active status cannot be modified while an enabled Flash Sale is running or scheduled.");
    }
}
