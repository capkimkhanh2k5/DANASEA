package com.danasea.backend.modules.order.presentation.controllers;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;

import com.danasea.backend.modules.order.application.dtos.GetVendorOrdersQuery;
import com.danasea.backend.modules.order.application.dtos.SubOrderDetailResult;
import com.danasea.backend.modules.order.application.usecases.GetVendorOrdersUseCase;
import com.danasea.backend.modules.order.domain.models.OrderPagedResult;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.presentation.dtos.OrderPageResponse;
import com.danasea.backend.modules.order.presentation.dtos.SubOrderResponse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@DisplayName("VendorOrderController Unit Tests")
class VendorOrderControllerTest {

    @Mock
    private GetVendorOrdersUseCase getVendorOrdersUseCase;

    @InjectMocks
    private VendorOrderController vendorOrderController;

    private UUID userId;
    private UUID vendorId;

    @BeforeEach
    void setUp() {
        userId = UUID.randomUUID();
        vendorId = UUID.randomUUID();
        var authorities = List.of(new SimpleGrantedAuthority("ROLE_VENDOR"));
        var auth = new UsernamePasswordAuthenticationToken(userId.toString(), "credentials", authorities);
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(auth);
        SecurityContextHolder.setContext(context);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("Vendor views their orders -> delegates authenticated userId to GetVendorOrdersUseCase and returns 200 OK")
    void getVendorOrders_DelegatesWithAuthenticatedUserId_Returns200Ok() {
        UUID subOrderId = UUID.randomUUID();
        SubOrderDetailResult item = new SubOrderDetailResult(
                subOrderId,
                UUID.randomUUID(),
                UUID.randomUUID(),
                vendorId,
                UUID.randomUUID(),
                UUID.randomUUID(),
                2,
                new BigDecimal("500000"),
                new BigDecimal("1000000"),
                new BigDecimal("0.10"),
                new BigDecimal("100000"),
                new BigDecimal("900000"),
                SubOrderStatus.CONFIRMED,
                true,
                null,
                null
        );

        OrderPagedResult<SubOrderDetailResult> pagedResult = new OrderPagedResult<>(
                List.of(item), 0, 20, 1L, 1
        );

        when(getVendorOrdersUseCase.execute(any(GetVendorOrdersQuery.class))).thenReturn(pagedResult);

        ResponseEntity<OrderPageResponse<SubOrderResponse>> response =
                vendorOrderController.getVendorOrders(0, 20);

        assertNotNull(response);
        assertEquals(200, response.getStatusCode().value());
        OrderPageResponse<SubOrderResponse> body = response.getBody();
        assertNotNull(body);
        assertEquals(1, body.totalElements());
        assertEquals(subOrderId, body.content().get(0).id());
        assertEquals(vendorId, body.content().get(0).vendorId());
        assertEquals(SubOrderStatus.CONFIRMED, body.content().get(0).status());

        ArgumentCaptor<GetVendorOrdersQuery> queryCaptor = ArgumentCaptor.forClass(GetVendorOrdersQuery.class);
        verify(getVendorOrdersUseCase).execute(queryCaptor.capture());
        assertEquals(userId, queryCaptor.getValue().userId());
        assertEquals(0, queryCaptor.getValue().page());
        assertEquals(20, queryCaptor.getValue().size());
    }

    @Test
    @DisplayName("Unauthenticated request -> throws AccessDeniedException without calling use case")
    void getVendorOrders_WhenUnauthenticated_ThrowsAccessDeniedException() {
        SecurityContextHolder.clearContext();

        AccessDeniedException ex = assertThrows(
                AccessDeniedException.class,
                () -> vendorOrderController.getVendorOrders(0, 20)
        );

        assertEquals("User is not authenticated", ex.getMessage());
        verifyNoInteractions(getVendorOrdersUseCase);
    }

    @Test
    @DisplayName("Missing vendor profile -> propagates AccessDeniedException from use case")
    void getVendorOrders_WhenUseCaseDeniesVendor_PropagatesAccessDeniedException() {
        when(getVendorOrdersUseCase.execute(any(GetVendorOrdersQuery.class)))
                .thenThrow(new AccessDeniedException("Vendor profile not found."));

        AccessDeniedException ex = assertThrows(
                AccessDeniedException.class,
                () -> vendorOrderController.getVendorOrders(0, 20)
        );

        assertEquals("Vendor profile not found.", ex.getMessage());
    }
}
