package com.danasea.backend.modules.booking.domain.exceptions;

import java.util.UUID;

public class ActiveBookingHoldExistsException extends BookingDomainException {

    private final UUID customerId;

    public ActiveBookingHoldExistsException(UUID customerId) {
        super("Customer " + customerId + " already has an active booking hold");
        this.customerId = customerId;
    }

    public UUID getCustomerId() {
        return customerId;
    }
}
