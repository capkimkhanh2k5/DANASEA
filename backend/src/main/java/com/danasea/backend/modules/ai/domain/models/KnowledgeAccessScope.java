package com.danasea.backend.modules.ai.domain.models;

import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import com.danasea.backend.security.authorization.domain.models.AuthorizationSubject;
import com.danasea.backend.security.infrastructure.SecurityUtils;

/**
 * Authenticated backend principal scope enforced prior to ranking and top-k cutoff
 * across retrieval, locale fallback, and document fetch endpoints.
 */
public record KnowledgeAccessScope(
        Role role,
        UUID userId,
        UUID vendorId,
        Set<String> permissions) {

    public enum Role {
        GUEST,
        CUSTOMER,
        VENDOR,
        ADMIN
    }

    public KnowledgeAccessScope {
        role = role == null ? Role.GUEST : role;
        permissions = permissions == null ? Set.of() : Set.copyOf(permissions);
    }

    public static KnowledgeAccessScope guest() {
        return new KnowledgeAccessScope(Role.GUEST, null, null, Set.of());
    }

    public static KnowledgeAccessScope customer(UUID userId) {
        if (userId == null) {
            return guest();
        }
        return new KnowledgeAccessScope(Role.CUSTOMER, userId, null, Set.of());
    }

    public static KnowledgeAccessScope vendor(UUID userId, UUID vendorId) {
        return new KnowledgeAccessScope(Role.VENDOR, userId, vendorId, Set.of());
    }

    public static KnowledgeAccessScope admin(UUID userId, Set<String> permissions) {
        return new KnowledgeAccessScope(Role.ADMIN, userId, null, permissions);
    }

    public static KnowledgeAccessScope fromSecurityContext() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null
                || !authentication.isAuthenticated()
                || authentication instanceof AnonymousAuthenticationToken
                || "anonymousUser".equalsIgnoreCase(authentication.getName())) {
            return guest();
        }

        UUID userId = SecurityUtils.getCurrentUserId().orElse(null);
        Set<String> roles = new HashSet<>();
        Set<String> permissions = new HashSet<>();

        extractSubject(authentication.getDetails(), roles, permissions);
        extractSubject(authentication.getPrincipal(), roles, permissions);

        Collection<? extends GrantedAuthority> authorities = authentication.getAuthorities();
        if (authorities != null) {
            for (GrantedAuthority authority : authorities) {
                if (authority != null && authority.getAuthority() != null) {
                    String value = authority.getAuthority().trim();
                    if (value.startsWith("ROLE_")) {
                        roles.add(value.substring("ROLE_".length()).toUpperCase(Locale.ROOT));
                    } else if (!value.isEmpty()) {
                        permissions.add(value);
                    }
                }
            }
        }

        if (roles.contains("ADMIN")) {
            return admin(userId, permissions);
        }
        if (roles.contains("VENDOR")) {
            return vendor(userId, null);
        }
        if (userId != null || roles.contains("CUSTOMER")) {
            return customer(userId);
        }
        return guest();
    }

    private static void extractSubject(Object candidate, Set<String> roles, Set<String> permissions) {
        if (candidate instanceof AuthorizationSubject subject) {
            for (String role : subject.roles()) {
                if (role != null && !role.isBlank()) {
                    String normalized = role.trim().toUpperCase(Locale.ROOT);
                    if (normalized.startsWith("ROLE_")) {
                        normalized = normalized.substring("ROLE_".length());
                    }
                    roles.add(normalized);
                }
            }
            for (String permission : subject.permissions()) {
                if (permission != null && !permission.isBlank()) {
                    permissions.add(permission.trim());
                }
            }
        }
    }

    public List<String> allowedAudiences() {
        return switch (role) {
            case GUEST, CUSTOMER -> List.of("customer");
            case VENDOR -> List.of("customer", "vendor");
            case ADMIN -> List.of("customer", "vendor", "admin");
        };
    }

    public boolean canAccessDocument(String audience, UUID ownerVendorId, String requiredPermission) {
        if (audience == null) {
            return false;
        }
        String normalizedAudience = audience.trim().toLowerCase(Locale.ROOT);
        if (!allowedAudiences().contains(normalizedAudience)) {
            return false;
        }
        boolean permissionOk = requiredPermission == null
                || requiredPermission.isBlank()
                || (role == Role.ADMIN && permissions.contains(requiredPermission));
        if (!permissionOk) {
            return false;
        }
        return switch (role) {
            case GUEST, CUSTOMER -> "customer".equals(normalizedAudience) && ownerVendorId == null;
            case VENDOR -> ("customer".equals(normalizedAudience) && ownerVendorId == null)
                    || ("vendor".equals(normalizedAudience)
                            && (ownerVendorId == null || Objects.equals(vendorId, ownerVendorId)));
            case ADMIN -> true;
        };
    }
}
