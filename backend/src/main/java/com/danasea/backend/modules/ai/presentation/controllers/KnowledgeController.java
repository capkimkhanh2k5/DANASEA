package com.danasea.backend.modules.ai.presentation.controllers;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeDocumentView;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;

/**
 * Exposes approved, active knowledge documents under strict shared {@link KnowledgeAccessScope} checks.
 * Draft, revoked, privacy-excluded, and cross-role documents return HTTP 404 without leaking existence.
 */
@RestController
@RequestMapping("/api/ai/knowledge")
public class KnowledgeController {

    private final KnowledgeRetrievalPort retrievalPort;
    private final AiKnowledgeProperties properties;

    public KnowledgeController(KnowledgeRetrievalPort retrievalPort, AiKnowledgeProperties properties) {
        this.retrievalPort = retrievalPort;
        this.properties = properties;
    }

    @GetMapping("/{docId}")
    public ResponseEntity<KnowledgeDocumentView> getDocument(
            @PathVariable String docId,
            @RequestParam(required = false) String locale) {
        KnowledgeAccessScope scope = KnowledgeAccessScope.fromSecurityContext();
        if (!properties.isEnabledForRole(scope.role().name())) {
            return ResponseEntity.notFound().build();
        }
        return retrievalPort.findApprovedDocument(docId, locale, scope)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
    }
}
