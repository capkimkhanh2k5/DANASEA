package com.danasea.backend.modules.order.infrastructure.persistence.entities;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class DiscountCodeJpaEntityTest {

    @Test
    @DisplayName("normalizeCode trims whitespace and uppercases voucher code cleanly while tolerating null")
    void normalizeCodeTrimsUppercasesAndHandlesNull() {
        DiscountCodeJpaEntity entity = new DiscountCodeJpaEntity();
        entity.setCode("  danasea10_test  ");
        entity.normalizeCode();
        assertThat(entity.getCode()).isEqualTo("DANASEA10_TEST");

        DiscountCodeJpaEntity nullCode = new DiscountCodeJpaEntity();
        nullCode.setCode(null);
        nullCode.normalizeCode();
        assertThat(nullCode.getCode()).isNull();
    }
}
