package com.danasea.backend.modules.ai.infrastructure.cliproxy;

public class CliProxyException extends RuntimeException {
    private final boolean retryableOnFallback;

    public CliProxyException(String message) {
        this(message, true);
    }

    public CliProxyException(String message, boolean retryableOnFallback) {
        super(message);
        this.retryableOnFallback = retryableOnFallback;
    }

    public CliProxyException(String message, Throwable cause) {
        super(message, cause);
        this.retryableOnFallback = true;
    }

    public boolean isRetryableOnFallback() {
        return retryableOnFallback;
    }
}
