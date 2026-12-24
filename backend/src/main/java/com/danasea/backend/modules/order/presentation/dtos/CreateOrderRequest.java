package com.danasea.backend.modules.order.presentation.dtos;

import java.util.UUID;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record CreateOrderRequest(
        @NotNull UUID bookingId,
        String discountCode,
        @Size(max = 150) String contactName,
        @Size(max = 30) @Pattern(regexp = "(?:(?:0|\\+84)[35789][0-9]{8}|\\+(?!84)[1-9][0-9]{7,14})") String contactPhone,
        @Size(max = 254) @Email @Pattern(regexp = "[^\\s@]+@[^\\s@]+\\.[^\\s@]+") String contactEmail,
        @Size(max = 500) String customerNotes
) {
    public CreateOrderRequest {
        contactName = contactName == null ? null : contactName.strip();
        contactPhone = contactPhone == null ? null : contactPhone.strip().replaceAll("[ ().-]", "");
        contactEmail = contactEmail == null ? null : contactEmail.strip();
        customerNotes = customerNotes == null || customerNotes.isBlank() ? null : customerNotes.strip();
    }

    @AssertTrue(message = "Provide the contact name, phone and email together.")
    public boolean isContactComplete() {
        if (contactName == null && contactPhone == null && contactEmail == null && customerNotes == null) return true;
        return contactName != null && !contactName.isBlank() && contactPhone != null && contactEmail != null;
    }

    public CreateOrderRequest(UUID bookingId, String discountCode) {
        this(bookingId, discountCode, null, null, null, null);
    }

    public CreateOrderRequest(@NotNull UUID bookingId) {
        this(bookingId, null);
    }
}
