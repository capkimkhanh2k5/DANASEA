package com.danasea.backend.modules.order.presentation.controllers;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.danasea.backend.modules.order.application.VNPaySandboxVerifier;
import com.danasea.backend.security.infrastructure.SecurityUtils;

import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/payments/sandbox/vnpay/return")
@PreAuthorize("hasRole('CUSTOMER')")
@RequiredArgsConstructor
public class VNPaySandboxReturnController {
    private final VNPaySandboxVerifier verifier;

    @GetMapping
    public ResponseEntity<Boolean> enabled() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(verifier.isEnabled());
    }

    @PostMapping(consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void verify(@RequestParam MultiValueMap<String, String> form) {
        var customer = SecurityUtils.getCurrentUserId()
                .orElseThrow(() -> new AccessDeniedException("User is not authenticated"));
        verifier.verify(customer, form);
    }
}
