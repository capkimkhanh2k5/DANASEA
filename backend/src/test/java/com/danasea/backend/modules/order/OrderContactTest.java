package com.danasea.backend.modules.order;

import com.danasea.backend.modules.order.domain.models.MasterOrder;
import com.danasea.backend.modules.order.infrastructure.persistence.mappers.MasterOrderMapper;
import com.danasea.backend.modules.order.presentation.dtos.CreateOrderRequest;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class OrderContactTest {
    @Test
    void acceptsLegacyRequestAndValidatesNormalizedContactAsAGroup() {
        try (var factory = jakarta.validation.Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            var id = UUID.randomUUID();
            assertThat(validator.validate(new CreateOrderRequest(id))).isEmpty();
            for (String phone : java.util.List.of("0312345678", "0512345678", "0712345678", "0812345678", "0912345678", "+84 912 345 678", "+1 (202) 555-0123", "+44 20 7946 0958")) {
                assertThat(validator.validate(new CreateOrderRequest(id, null, "An", phone, "an@example.org", null)))
                        .as(phone).isEmpty();
            }
            for (String phone : java.util.List.of("0212345678", "091234567", "09123456789", "+840912345678", "+84212345678", "+849123456789", "84912345678", "12025550123", "+012345678", "+1234567", "+1234567890123456")) {
                assertThat(validator.validate(new CreateOrderRequest(id, null, "An", phone, "an@example.org", null)))
                        .as(phone).isNotEmpty();
            }
            var valid = new CreateOrderRequest(id, null, "  Lê An ", "+84 912 345 678", " a@example.org ", "ế".repeat(500));
            assertThat(validator.validate(valid)).isEmpty();
            assertThat(valid.contactName()).isEqualTo("Lê An");
            assertThat(valid.contactPhone()).isEqualTo("+84912345678");
            assertThat(valid.contactEmail()).isEqualTo("a@example.org");
            assertThat(validator.validate(new CreateOrderRequest(id, null, "An", null, null, null))).isNotEmpty();
            assertThat(validator.validate(new CreateOrderRequest(id, null, " ", "bad", "bad", null))).isNotEmpty();
            assertThat(validator.validate(new CreateOrderRequest(id, null, "An", "0912345678", "a@example.org", "ế".repeat(501)))).isNotEmpty();
        }
    }

    @Test
    void mapsSnapshotBothWaysWithoutChangingOwner() {
        var mapper = new MasterOrderMapper();
        var order = new MasterOrder();
        order.setId(UUID.randomUUID());
        order.setCustomerId(UUID.randomUUID());
        order.setContactName("An");
        order.setContactEmail("guest@example.org");
        order.setContactPhone("0901234567");
        order.setCustomerNotes("Tiếng Việt");
        var saved = mapper.toDomain(mapper.toEntity(order));
        assertThat(saved).extracting("customerId", "contactName", "contactPhone", "contactEmail", "customerNotes")
                .containsExactly(order.getCustomerId(), "An", "0901234567", "guest@example.org", "Tiếng Việt");
    }
}
