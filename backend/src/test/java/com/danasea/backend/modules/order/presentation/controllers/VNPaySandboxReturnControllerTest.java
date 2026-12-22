package com.danasea.backend.modules.order.presentation.controllers;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

import com.danasea.backend.modules.order.application.VNPaySandboxVerifier;
import com.danasea.backend.modules.order.domain.exceptions.InvalidOrderStateException;
import com.danasea.backend.modules.order.domain.exceptions.PaymentVerificationException;
import com.danasea.backend.modules.order.domain.exceptions.UnauthorizedOrderAccessException;
import com.danasea.backend.modules.order.presentation.handlers.OrderExceptionHandler;
import com.danasea.backend.shared.presentation.GlobalExceptionHandler;

class VNPaySandboxReturnControllerTest {

    private VNPaySandboxVerifier verifier;
    private MockMvc mockMvc;
    private UUID customerId;

    @BeforeEach
    void setUp() {
        verifier = mock(VNPaySandboxVerifier.class);
        var controller = new VNPaySandboxReturnController(verifier);
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new OrderExceptionHandler(), new GlobalExceptionHandler())
                .build();

        customerId = UUID.randomUUID();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(
                        customerId.toString(),
                        null,
                        List.of(new SimpleGrantedAuthority("ROLE_CUSTOMER"))));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void requiresCustomerRoleOnController() {
        PreAuthorize annotation = VNPaySandboxReturnController.class.getAnnotation(PreAuthorize.class);
        assertNotNull(annotation);
        assertEquals("hasRole('CUSTOMER')", annotation.value());
    }

    @Test
    void getReturnsCapabilityWithNoStoreCacheControl() throws Exception {
        when(verifier.isEnabled()).thenReturn(true, false);

        mockMvc.perform(get("/api/payments/sandbox/vnpay/return"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(content().string("true"));

        mockMvc.perform(get("/api/payments/sandbox/vnpay/return"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(content().string("false"));
    }

    @Test
    void postValidFormReturnsNoContent() throws Exception {
        doNothing().when(verifier).verify(eq(customerId), any());

        mockMvc.perform(post("/api/payments/sandbox/vnpay/return")
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .param("vnp_TxnRef", UUID.randomUUID().toString())
                        .param("vnp_SecureHash", "sig"))
                .andExpect(status().isNoContent());

        verify(verifier).verify(eq(customerId), any());
    }

    @Test
    void mapsDomainAndHttpErrorsToProperCodes() throws Exception {
        doThrow(new PaymentVerificationException("bad sig")).when(verifier).verify(eq(customerId), any());
        mockMvc.perform(post("/api/payments/sandbox/vnpay/return")
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .param("vnp_SecureHash", "bad"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("PAYMENT_SIGNATURE_INVALID"));

        doThrow(new UnauthorizedOrderAccessException(UUID.randomUUID(), customerId))
                .when(verifier).verify(eq(customerId), any());
        mockMvc.perform(post("/api/payments/sandbox/vnpay/return")
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .param("vnp_SecureHash", "sig"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED_ORDER_ACCESS"));

        doThrow(new ResponseStatusException(HttpStatus.NOT_FOUND))
                .when(verifier).verify(eq(customerId), any());
        mockMvc.perform(post("/api/payments/sandbox/vnpay/return")
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .param("vnp_SecureHash", "sig"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("ENDPOINT_NOT_FOUND"));

        doThrow(new InvalidOrderStateException("conflict")).when(verifier).verify(eq(customerId), any());
        mockMvc.perform(post("/api/payments/sandbox/vnpay/return")
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .param("vnp_SecureHash", "sig"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INVALID_ORDER_STATE"));
    }

    @Test
    void unauthenticatedUserIsRejectedWithAccessDenied() throws Exception {
        SecurityContextHolder.clearContext();

        mockMvc.perform(post("/api/payments/sandbox/vnpay/return")
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .param("vnp_SecureHash", "sig"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));

        verifyNoInteractions(verifier);
    }
}
