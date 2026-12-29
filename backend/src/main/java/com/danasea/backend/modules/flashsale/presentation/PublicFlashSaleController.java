package com.danasea.backend.modules.flashsale.presentation;

import com.danasea.backend.modules.flashsale.application.FlashSaleService;
import com.danasea.backend.modules.flashsale.application.FlashSaleService.PublicOffer;
import com.danasea.backend.security.infrastructure.SecurityUtils;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/flash-sales")
public class PublicFlashSaleController {
    private final FlashSaleService service;
    public PublicFlashSaleController(FlashSaleService service) { this.service=service; }
    @GetMapping("/active") public List<PublicOffer> active() {
        UUID userId = SecurityUtils.getCurrentUserId().orElse(null);
        return service.activeForCustomer(userId);
    }
    @GetMapping("/{id}") public PublicOffer detail(@PathVariable UUID id) {
        UUID userId = SecurityUtils.getCurrentUserId().orElse(null);
        return service.publicDetail(id, userId);
    }
}
