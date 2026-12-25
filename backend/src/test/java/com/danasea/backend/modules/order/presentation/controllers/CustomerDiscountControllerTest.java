package com.danasea.backend.modules.order.presentation.controllers;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.danasea.backend.modules.order.domain.models.DiscountScope;
import com.danasea.backend.modules.order.domain.models.DiscountSponsorType;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountCodeRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountRedemptionRepository;
import com.danasea.backend.modules.order.presentation.dtos.PublicDiscountCodeResponse;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

class CustomerDiscountControllerTest {

    private final JpaDiscountCodeRepository discounts = mock(JpaDiscountCodeRepository.class);
    private final JpaDiscountRedemptionRepository redemptions = mock(JpaDiscountRedemptionRepository.class);
    private final JpaServiceRepository services = mock(JpaServiceRepository.class);
    private final CustomerDiscountController controller = new CustomerDiscountController(discounts, redemptions, services);

    @AfterEach
    void clearAuth() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("listPublicPlatformVouchers returns null user counts for guests and computes remainingUserUses for logged-in customer")
    @SuppressWarnings("unchecked")
    void listPublicPlatformVouchersGuestAndCustomer() {
        UUID codeId = UUID.randomUUID();
        UUID serviceId = UUID.randomUUID();
        UUID categoryId = UUID.randomUUID();

        ServiceJpaEntity svc = new ServiceJpaEntity();
        svc.setId(serviceId);
        svc.setCategoryId(categoryId);
        when(services.findById(serviceId)).thenReturn(Optional.of(svc));

        DiscountCodeJpaEntity entity = new DiscountCodeJpaEntity();
        entity.setId(codeId);
        entity.setCode("DANASEA10");
        entity.setScope(DiscountScope.PLATFORM);
        entity.setSponsorType(DiscountSponsorType.PLATFORM);
        entity.setDiscountType(DiscountType.PERCENTAGE);
        entity.setDiscountValue(new BigDecimal("10.00"));
        entity.setMinOrderAmount(new BigDecimal("200000.00"));
        entity.setMaxDiscountAmount(new BigDecimal("50000.00"));
        entity.setMaxUses(100);
        entity.setUsedCount(12);
        entity.setMaxUsesPerUser(2);
        entity.setValidFrom(OffsetDateTime.now().minusDays(1));
        entity.setValidTo(OffsetDateTime.now().plusDays(10));
        entity.setIsActive(true);

        when(discounts.findAll(any(Specification.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(entity)));

        // Guest user
        Page<PublicDiscountCodeResponse> guestPage = controller.listPublicPlatformVouchers(null, serviceId, 0, 20);
        assertThat(guestPage.getContent()).hasSize(1);
        PublicDiscountCodeResponse guestItem = guestPage.getContent().get(0);
        assertThat(guestItem.code()).isEqualTo("DANASEA10");
        assertThat(guestItem.userUsedCount()).isNull();
        assertThat(guestItem.remainingUserUses()).isNull();

        // Authenticated customer with 1 redemption
        UUID customerId = UUID.randomUUID();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(customerId.toString(), null, List.of()));
        when(redemptions.countByCustomerAndDiscountCodeIds(customerId, List.of(codeId)))
                .thenReturn(List.<Object[]>of(new Object[]{codeId, 1L}));

        Page<PublicDiscountCodeResponse> customerPage = controller.listPublicPlatformVouchers(null, null, 0, 20);
        PublicDiscountCodeResponse customerItem = customerPage.getContent().get(0);
        assertThat(customerItem.userUsedCount()).isEqualTo(1L);
        assertThat(customerItem.remainingUserUses()).isEqualTo(1L);
    }

    @Test
    @DisplayName("listPublicPlatformVouchers validates page and size bounds")
    void validatesBounds() {
        assertThatThrownBy(() -> controller.listPublicPlatformVouchers(null, null, -1, 20))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> controller.listPublicPlatformVouchers(null, null, 0, 0))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> controller.listPublicPlatformVouchers(null, null, 0, 51))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
