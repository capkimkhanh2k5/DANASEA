package com.danasea.backend.modules.ai.infrastructure.knowledge;

import java.util.Locale;

import org.springframework.boot.context.properties.ConfigurationProperties;

import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
@ConfigurationProperties(prefix = "ai.knowledge")
public class AiKnowledgeProperties {

    private boolean enabled = true;
    private boolean autoSync = true;
    private boolean customerEnabled = true;
    private boolean vendorEnabled = false;
    private boolean adminEnabled = false;
    private String sourceDir = "";
    private int maxResults = 5;
    private int retrievalTimeoutMs = 250;

    public boolean isEnabledForRole(String role) {
        if (!enabled || role == null) {
            return false;
        }
        return switch (role.trim().toUpperCase(Locale.ROOT)) {
            case "GUEST", "CUSTOMER" -> customerEnabled;
            case "VENDOR" -> vendorEnabled;
            case "ADMIN" -> adminEnabled;
            default -> false;
        };
    }

    public int boundedMaxResults(Integer requestedLimit) {
        int cap = Math.max(1, Math.min(maxResults, 5));
        if (requestedLimit == null || requestedLimit <= 0) {
            return cap;
        }
        return Math.min(requestedLimit, cap);
    }
}
