package com.danasea.backend.modules.flashsale.presentation;

import com.danasea.backend.modules.flashsale.application.FlashSaleService;
import com.danasea.backend.modules.flashsale.application.FlashSaleService.AdminDetail;
import com.danasea.backend.modules.flashsale.application.FlashSaleService.CampaignDetail;
import com.danasea.backend.modules.flashsale.application.FlashSaleService.CreateCampaignRequest;
import com.danasea.backend.modules.flashsale.application.FlashSaleService.Terms;
import com.danasea.backend.modules.flashsale.domain.FlashSalePricing.Policy;
import com.danasea.backend.security.infrastructure.SecurityUtils;
import java.math.BigDecimal;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/flash-sales")
@PreAuthorize("hasRole('ADMIN')")
public class AdminFlashSaleController {
    private final FlashSaleService service;
    public AdminFlashSaleController(FlashSaleService service) { this.service=service; }
    private UUID actor() { return SecurityUtils.getCurrentUserId().orElseThrow(); }
    public record Preview(UUID serviceId,UUID optionId,BigDecimal unitSubsidy) {}
    public record PolicyRequest(
            UUID id,
            UUID vendorId,
            Integer version,
            BigDecimal rate,
            BigDecimal maximumRatio,
            BigDecimal unitCost,
            BigDecimal minimumMargin,
            String provenance) {}
    @GetMapping("/eligible-services") public Object eligible(@RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="20") int size) { return service.eligible(page,size); }
    @PostMapping("/preview") public Object preview(@RequestBody Preview p) { return service.preview(p.serviceId(),p.optionId(),p.unitSubsidy()); }
    @PostMapping public ResponseEntity<AdminDetail> create(@RequestBody Terms t) { return ResponseEntity.status(HttpStatus.CREATED).body(service.create(t,actor())); }
    @GetMapping public Object list(@RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="20") int size) { return service.list(page,size); }
    @GetMapping("/{id}") public Object detail(@PathVariable UUID id) { return service.detail(id); }
    @PatchMapping("/{id}") public Object update(@PathVariable UUID id,@RequestBody Terms t) { return service.update(id,t,actor()); }
    @DeleteMapping("/{id}") public ResponseEntity<Void> delete(@PathVariable UUID id) { service.delete(id,actor()); return ResponseEntity.noContent().build(); }
    @PostMapping("/{id}/activate") public Object activate(@PathVariable UUID id) { return service.activate(id,actor()); }
    @PostMapping("/{id}/cancel") public Object cancel(@PathVariable UUID id) { return service.cancel(id,actor()); }
    @PostMapping("/campaigns") public ResponseEntity<CampaignDetail> createCampaign(@RequestBody CreateCampaignRequest r) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.createCampaign(r, actor()));
    }
    @GetMapping("/campaigns") public Object listCampaigns(@RequestParam(defaultValue="0") int page, @RequestParam(defaultValue="20") int size) {
        return service.listCampaigns(page, size);
    }
    @GetMapping("/campaigns/{id}") public Object campaignDetail(@PathVariable UUID id) { return service.campaignDetail(id); }
    @PostMapping("/campaigns/{id}/activate") public Object activateCampaign(@PathVariable UUID id) { return service.activateCampaign(id, actor()); }
    @PostMapping("/campaigns/{id}/cancel") public Object cancelCampaign(@PathVariable UUID id) { return service.cancelCampaign(id, actor()); }
    @DeleteMapping("/campaigns/{id}") public ResponseEntity<Void> deleteCampaign(@PathVariable UUID id) {
        service.deleteCampaign(id, actor());
        return ResponseEntity.noContent().build();
    }
    @PostMapping("/commission-policies") public Object policy(@RequestBody PolicyRequest p) {
        return service.configure(
                new Policy(
                        p.id(),
                        p.vendorId(),
                        p.version() != null ? p.version() : 1,
                        p.rate(),
                        p.maximumRatio(),
                        p.unitCost(),
                        p.minimumMargin(),
                        p.provenance()),
                actor());
    }
    @GetMapping("/commission-policies") public Object policies(@RequestParam UUID vendorId) { return service.policies(vendorId); }
}
