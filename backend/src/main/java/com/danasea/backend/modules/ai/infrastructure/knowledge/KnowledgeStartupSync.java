package com.danasea.backend.modules.ai.infrastructure.knowledge;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

@Component
class KnowledgeStartupSync {
    private static final Logger log = LoggerFactory.getLogger(KnowledgeStartupSync.class);

    private final AiKnowledgeProperties properties;
    private final KnowledgeSyncService syncService;

    KnowledgeStartupSync(AiKnowledgeProperties properties, KnowledgeSyncService syncService) {
        this.properties = properties;
        this.syncService = syncService;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onApplicationReady() {
        if (!properties.isEnabled() || !properties.isAutoSync()) {
            return;
        }
        try {
            syncService.syncNow();
        } catch (RuntimeException ex) {
            log.error("AI knowledge startup sync failed; previous corpus retained", ex);
        }
    }
}
