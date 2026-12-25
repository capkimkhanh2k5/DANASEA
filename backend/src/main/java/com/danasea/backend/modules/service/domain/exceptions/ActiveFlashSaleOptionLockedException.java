package com.danasea.backend.modules.service.domain.exceptions;

public class ActiveFlashSaleOptionLockedException extends RuntimeException {
    private final String errorCode;

    public ActiveFlashSaleOptionLockedException() {
        this("FLASH_SALE_ACTIVE_OPTION_LOCKED",
                "Option price and active status cannot be modified while an enabled Flash Sale is running or scheduled.");
    }

    public ActiveFlashSaleOptionLockedException(String errorCode, String message) {
        super(message);
        this.errorCode = errorCode;
    }

    public String getErrorCode() {
        return errorCode;
    }
}
