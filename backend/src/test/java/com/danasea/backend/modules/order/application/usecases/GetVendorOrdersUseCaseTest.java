package com.danasea.backend.modules.order.application.usecases;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;

import com.danasea.backend.modules.order.application.dtos.GetVendorOrdersQuery;
import com.danasea.backend.modules.order.application.dtos.SubOrderDetailResult;
import com.danasea.backend.modules.order.domain.models.OrderPagedResult;
import com.danasea.backend.modules.order.domain.models.SubOrder;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.domain.ports.SubOrderRepositoryPort;
import com.danasea.backend.modules.vendor.application.api.VendorInternalApi;
import com.danasea.backend.modules.vendor.domain.models.Vendor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@DisplayName("GetVendorOrdersUseCase Unit Tests")
class GetVendorOrdersUseCaseTest {

    @Mock
    private SubOrderRepositoryPort subOrderRepository;

    @Mock
    private VendorInternalApi vendorInternalApi;

    private GetVendorOrdersUseCase useCase;

    @BeforeEach
    void setUp() {
        useCase = new GetVendorOrdersUseCase(subOrderRepository, vendorInternalApi);
    }

    @Test
    @DisplayName("Resolves vendorId from userId and queries repository using resolved vendorId")
    void execute_ResolvesVendorIdFromUserIdAndReturnsPagedOrders() {
        UUID userId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        UUID subOrderId = UUID.randomUUID();

        Vendor vendor = new Vendor();
        vendor.setId(vendorId);
        vendor.setUserId(userId);

        SubOrder subOrder = new SubOrder();
        subOrder.setId(subOrderId);
        subOrder.setBookingItemId(UUID.randomUUID());
        subOrder.setMasterOrderId(UUID.randomUUID());
        subOrder.setVendorId(vendorId);
        subOrder.setServiceId(UUID.randomUUID());
        subOrder.setSlotId(UUID.randomUUID());
        subOrder.setQuantity(2);
        subOrder.setUnitPrice(new BigDecimal("500000"));
        subOrder.setSubtotalAmount(new BigDecimal("1000000"));
        subOrder.setCommissionRate(new BigDecimal("0.10"));
        subOrder.setCommissionAmount(new BigDecimal("100000"));
        subOrder.setVendorPayoutAmount(new BigDecimal("900000"));
        subOrder.setStatus(SubOrderStatus.CONFIRMED);
        subOrder.setCreatedAt(OffsetDateTime.now());

        OrderPagedResult<SubOrder> repoResult = new OrderPagedResult<>(
                List.of(subOrder), 0, 20, 1L, 1
        );

        when(vendorInternalApi.findByUserId(userId)).thenReturn(Optional.of(vendor));
        when(subOrderRepository.findByVendorId(vendorId, 0, 20)).thenReturn(repoResult);

        OrderPagedResult<SubOrderDetailResult> result = useCase.execute(new GetVendorOrdersQuery(userId, 0, 20));

        assertThat(result).isNotNull();
        assertThat(result.totalElements()).isEqualTo(1L);
        assertThat(result.totalPages()).isEqualTo(1);
        assertThat(result.page()).isZero();
        assertThat(result.size()).isEqualTo(20);
        assertThat(result.content()).hasSize(1);
        assertThat(result.content().get(0).id()).isEqualTo(subOrderId);
        assertThat(result.content().get(0).vendorId()).isEqualTo(vendorId);
        assertThat(result.content().get(0).status()).isEqualTo(SubOrderStatus.CONFIRMED);

        verify(vendorInternalApi).findByUserId(userId);
        verify(subOrderRepository).findByVendorId(vendorId, 0, 20);
    }

    @Test
    @DisplayName("Throws AccessDeniedException when vendor profile does not exist for userId")
    void execute_WhenVendorProfileNotFound_ThrowsAccessDeniedException() {
        UUID userId = UUID.randomUUID();
        when(vendorInternalApi.findByUserId(userId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> useCase.execute(new GetVendorOrdersQuery(userId, 0, 20)))
                .isInstanceOf(AccessDeniedException.class)
                .hasMessage("Vendor profile not found.");

        verifyNoInteractions(subOrderRepository);
    }

    @Test
    @DisplayName("Throws AccessDeniedException when resolved vendor has null id")
    void execute_WhenVendorHasNullId_ThrowsAccessDeniedException() {
        UUID userId = UUID.randomUUID();
        Vendor vendor = new Vendor();
        vendor.setId(null);
        vendor.setUserId(userId);
        when(vendorInternalApi.findByUserId(userId)).thenReturn(Optional.of(vendor));

        assertThatThrownBy(() -> useCase.execute(new GetVendorOrdersQuery(userId, 0, 20)))
                .isInstanceOf(AccessDeniedException.class)
                .hasMessage("Vendor profile not found.");

        verifyNoInteractions(subOrderRepository);
    }

    @Test
    @DisplayName("Throws IllegalArgumentException when query or userId is null")
    void execute_WhenQueryOrUserIdNull_ThrowsIllegalArgumentException() {
        assertThatThrownBy(() -> useCase.execute(null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("User ID is required.");

        assertThatThrownBy(() -> useCase.execute(new GetVendorOrdersQuery(null, 0, 20)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("User ID is required.");

        verifyNoInteractions(vendorInternalApi, subOrderRepository);
    }

    @Test
    @DisplayName("Normalizes negative page and out-of-range page sizes")
    void execute_NormalizesPaginationBounds() {
        UUID userId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();

        Vendor vendor = new Vendor();
        vendor.setId(vendorId);
        vendor.setUserId(userId);

        when(vendorInternalApi.findByUserId(userId)).thenReturn(Optional.of(vendor));
        when(subOrderRepository.findByVendorId(vendorId, 0, 10))
                .thenReturn(new OrderPagedResult<>(List.of(), 0, 10, 0L, 0));
        when(subOrderRepository.findByVendorId(vendorId, 0, 100))
                .thenReturn(new OrderPagedResult<>(List.of(), 0, 100, 0L, 0));

        useCase.execute(new GetVendorOrdersQuery(userId, -3, 0));
        useCase.execute(new GetVendorOrdersQuery(userId, -1, 500));

        verify(subOrderRepository).findByVendorId(vendorId, 0, 10);
        verify(subOrderRepository).findByVendorId(vendorId, 0, 100);
    }

    @Test
    void resolvesVendorBeforeListingAndRejectsMissingProfile() {
        var orders = mock(SubOrderRepositoryPort.class);
        var vendors = mock(VendorInternalApi.class);
        var useCase = new GetVendorOrdersUseCase(orders, vendors);
        var userId = UUID.randomUUID();
        var query = new GetVendorOrdersQuery(userId, 0, 50);
        assertThrows(AccessDeniedException.class, () -> useCase.execute(query));
        verifyNoInteractions(orders);
        var vendor = new Vendor();
        vendor.setId(UUID.randomUUID());
        when(vendors.findByUserId(userId)).thenReturn(Optional.of(vendor));
        when(orders.findByVendorId(vendor.getId(), 0, 50))
                .thenReturn(new OrderPagedResult<>(List.of(), 0, 50, 0L, 0));
        useCase.execute(query);
        verify(orders).findByVendorId(vendor.getId(), 0, 50);
    }
}
