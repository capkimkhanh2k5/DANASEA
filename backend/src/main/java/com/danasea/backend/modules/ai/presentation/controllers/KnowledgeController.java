package com.danasea.backend.modules.ai.presentation.controllers;

import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeDocumentView;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;

/**
 * Exposes approved, active knowledge documents under strict shared {@link KnowledgeAccessScope} checks.
 * Draft, revoked, and out-of-scope documents return HTTP 404.
 */
@RestController
@RequestMapping("/api/ai/knowledge")
public class KnowledgeController {

    private final KnowledgeRetrievalPort retrievalPort;
    private final AiKnowledgeProperties properties;
    private VendorAiDataPort vendorAiDataPort;

    public KnowledgeController(KnowledgeRetrievalPort retrievalPort, AiKnowledgeProperties properties) {
        this.retrievalPort = retrievalPort;
        this.properties = properties;
    }

    @Autowired(required = false)
    public void setVendorAiDataPort(VendorAiDataPort vendorAiDataPort) {
        this.vendorAiDataPort = vendorAiDataPort;
    }

    @GetMapping("/{docId}")
    public ResponseEntity<KnowledgeDocumentView> getDocument(
            @PathVariable String docId,
            @RequestParam(required = false) String locale) {
        KnowledgeAccessScope scope = KnowledgeAccessScope.fromSecurityContext();
        if (scope.role() == KnowledgeAccessScope.Role.VENDOR
                && scope.vendorId() == null
                && scope.userId() != null
                && vendorAiDataPort != null) {
            UUID resolvedVendorId = vendorAiDataPort.findProfileByUserId(scope.userId())
                    .map(VendorAiDataPort.VendorProfile::id)
                    .orElse(null);
            scope = KnowledgeAccessScope.vendor(scope.userId(), resolvedVendorId);
        }
        if (!properties.isEnabledForRole(scope.role().name())) {
            return ResponseEntity.notFound().cacheControl(CacheControl.noStore()).build();
        }
        return retrievalPort.findApprovedDocument(docId, locale, scope)
                .map(doc -> ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(doc))
                .orElseGet(() -> ResponseEntity.notFound().cacheControl(CacheControl.noStore()).build());
    }
}
