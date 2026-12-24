package com.danasea.backend.modules.checkin.domain.exceptions;

public class InvalidCheckinStateException extends RuntimeException {
    public enum Reason {
        INVALID_CHECKIN_STATE, CHECKIN_NOT_OPEN, CHECKIN_CLOSED, SLOT_ALREADY_CONCLUDED
    }

    private final Reason reason;

    public InvalidCheckinStateException(String message) {
        this(Reason.INVALID_CHECKIN_STATE, message);
    }

    public InvalidCheckinStateException(Reason reason, String message) {
        super(message);
        this.reason = reason;
    }

    public Reason reason() {
        return reason;
    }

    public InvalidCheckinStateException(String message, Throwable cause) {
        super(message, cause);
        this.reason = Reason.INVALID_CHECKIN_STATE;
    }
}
