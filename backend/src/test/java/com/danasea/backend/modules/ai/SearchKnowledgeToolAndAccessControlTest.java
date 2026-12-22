package com.danasea.backend.modules.ai;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort;
import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.application.usecases.AssistantArtifactMapperContractHelper;
import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.modules.ai.domain.models.ToolCall;
import com.danasea.backend.modules.ai.domain.services.AIToolRegistry;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;
import com.danasea.backend.modules.ai.infrastructure.knowledge.KnowledgeTextNormalizer;
import com.danasea.backend.modules.ai.presentation.controllers.KnowledgeController;
import com.danasea.backend.security.authorization.domain.models.AuthorizationSubject;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

class SearchKnowledgeToolAndAccessControlTest {

    private final ObjectMapper objectMapper = JsonMapper.builder().build();

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void toolRegistryExposesSearchKnowledgeOnlyWhenEnabledForCustomer() {
        AIToolRegistry defaultRegistry = new AIToolRegistry();
        assertFalse(hasToolNamed(defaultRegistry, "search_knowledge"));

        StaticListableBeanFactory disabledFactory = new StaticListableBeanFactory();
        AiKnowledgeProperties disabledProps = new AiKnowledgeProperties();
        disabledProps.setEnabled(false);
        disabledFactory.addBean("aiKnowledgeProperties", disabledProps);
        assertFalse(hasToolNamed(
                new AIToolRegistry(disabledFactory.getBeanProvider(AiKnowledgeProperties.class)),
                "search_knowledge"));

        StaticListableBeanFactory customerOffFactory = new StaticListableBeanFactory();
        AiKnowledgeProperties customerOffProps = new AiKnowledgeProperties();
        customerOffProps.setEnabled(true);
        customerOffProps.setCustomerEnabled(false);
        customerOffFactory.addBean("aiKnowledgeProperties", customerOffProps);
        assertFalse(hasToolNamed(
                new AIToolRegistry(customerOffFactory.getBeanProvider(AiKnowledgeProperties.class)),
                "search_knowledge"));

        StaticListableBeanFactory enabledFactory = new StaticListableBeanFactory();
        AiKnowledgeProperties enabledProps = new AiKnowledgeProperties();
        enabledProps.setEnabled(true);
        enabledProps.setCustomerEnabled(true);
        enabledFactory.addBean("aiKnowledgeProperties", enabledProps);
        assertTrue(hasToolNamed(
                new AIToolRegistry(enabledFactory.getBeanProvider(AiKnowledgeProperties.class)),
                "search_knowledge"));
    }

    @Test
    void knowledgeAccessScopeEnforcesRoleVendorAndPermissionMatrix() {
        UUID vendorA = UUID.randomUUID();
        UUID vendorB = UUID.randomUUID();
        UUID userId = UUID.randomUUID();

        KnowledgeAccessScope guest = KnowledgeAccessScope.guest();
        assertTrue(guest.canAccessDocument("customer", null, null));
        assertFalse(guest.canAccessDocument("vendor", null, null));
        assertFalse(guest.canAccessDocument("admin", null, null));

        KnowledgeAccessScope customer = KnowledgeAccessScope.customer(userId);
        assertTrue(customer.canAccessDocument("customer", null, null));
        assertFalse(customer.canAccessDocument("customer", vendorA, null));
        assertFalse(customer.canAccessDocument("vendor", null, null));

        KnowledgeAccessScope vendorScope = KnowledgeAccessScope.vendor(userId, vendorA);
        assertTrue(vendorScope.canAccessDocument("customer", null, null));
        assertTrue(vendorScope.canAccessDocument("vendor", null, null));
        assertTrue(vendorScope.canAccessDocument("vendor", vendorA, null));
        assertFalse(vendorScope.canAccessDocument("vendor", vendorB, null));
        assertFalse(vendorScope.canAccessDocument("admin", null, null));

        KnowledgeAccessScope adminScope = KnowledgeAccessScope.admin(userId, Set.of("VIEW_RISK"));
        assertTrue(adminScope.canAccessDocument("admin", null, "VIEW_RISK"));
        assertFalse(adminScope.canAccessDocument("admin", null, "EDIT_PAYOUT"));

        AuthorizationSubject adminPrincipal = new AuthorizationSubject(
                userId, "admin@danasea.vn", Set.of("ADMIN"), Set.of("VIEW_RISK"));
        var auth = new TestingAuthenticationToken(adminPrincipal, null, "ROLE_ADMIN");
        auth.setAuthenticated(true);
        SecurityContextHolder.getContext().setAuthentication(auth);
        KnowledgeAccessScope resolved = KnowledgeAccessScope.fromSecurityContext();
        assertEquals(KnowledgeAccessScope.Role.ADMIN, resolved.role());
        assertTrue(resolved.permissions().contains("VIEW_RISK"));
    }

    @Test
    void searchKnowledgeToolEnforcesFeatureFlagsFallbackAndArtifactMapping() {
        AiKnowledgeProperties props = new AiKnowledgeProperties();
        props.setEnabled(true);
        props.setCustomerEnabled(true);
        props.setVendorEnabled(false);
        props.setAdminEnabled(false);

        KnowledgeRetrievalPort stubPort = new KnowledgeRetrievalPort() {
            @Override
            public KnowledgeSearchResult search(KnowledgeSearchQuery query) {
                if (query.scope().role() == KnowledgeAccessScope.Role.GUEST
                        && query.language() == SupportedLanguage.EN
                        && query.query().contains("coral")) {
                    return new KnowledgeSearchResult(
                            "LOCALE_FALLBACK_AVAILABLE",
                            "en",
                            "vi",
                            "2026.12.13-customer-pilot.1",
                            List.of(new KnowledgeSearchHit(
                                    "customer-participation-conservation",
                                    "coral-and-marine-protection",
                                    "Bảo vệ rạn san hô và khu vực biển",
                                    "Điều kiện tham gia và bảo vệ môi trường biển",
                                    "vi",
                                    "1.0",
                                    OffsetDateTime.of(2026, 12, 13, 0, 0, 0, 0, ZoneOffset.UTC),
                                    "/policy/conservation#coral-and-marine-protection",
                                    "Không chạm vào san hô.",
                                    4.0,
                                    true)),
                            3L);
                }
                if (query.query().contains("dpo")) {
                    return new KnowledgeSearchResult(
                            "NO_MATCH", "vi", "vi", null, List.of(), 2L);
                }
                return new KnowledgeSearchResult(
                        "OK",
                        "vi",
                        "vi",
                        "2026.12.13-customer-pilot.1",
                        List.of(new KnowledgeSearchHit(
                                "customer-booking-check-in",
                                "select-and-hold",
                                "Chọn dịch vụ và giữ chỗ",
                                "Đặt trải nghiệm, cam kết an toàn và check-in",
                                "vi",
                                "1.0",
                                OffsetDateTime.of(2026, 12, 13, 0, 0, 0, 0, ZoneOffset.UTC),
                                "/policy/booking-guide#select-and-hold",
                                "Chỗ được giữ trong thời gian ghi trên màn hình.",
                                5.0,
                                false)),
                        4L);
            }

            @Override
            public Optional<KnowledgeDocumentView> findApprovedDocument(
                    String docId, String locale, KnowledgeAccessScope scope) {
                return Optional.empty();
            }
        };

        SearchKnowledgeTool tool = new SearchKnowledgeTool(stubPort, props, objectMapper);

        // Vendor role stays disabled in Stage 2 Customer Pilot.
        String vendorOutput = tool.execute(
                "{\"query\":\"high risk weather\"}",
                new ToolExecutionContext(
                        SupportedLanguage.VI,
                        UUID.randomUUID(),
                        UUID.randomUUID(),
                        KnowledgeAccessScope.vendor(UUID.randomUUID(), UUID.randomUUID())));
        JsonNode vendorJson = objectMapper.readTree(vendorOutput);
        assertEquals("DISABLED", vendorJson.path("status").asText());

        // EN -> VI locale fallback preserves version, effectiveFrom, canonicalUrl#sectionId.
        String fallbackOutput = tool.execute(
                "{\"query\":\"coral protection\"}",
                new ToolExecutionContext(SupportedLanguage.EN, UUID.randomUUID()));
        JsonNode fallbackJson = objectMapper.readTree(fallbackOutput);
        assertEquals("LOCALE_FALLBACK_AVAILABLE", fallbackJson.path("status").asText());
        assertEquals("vi", fallbackJson.path("resolvedLocale").asText());
        assertTrue(fallbackJson.path("untrustedReferenceNotice").asText().contains("reference data only"));

        ToolCall call = new ToolCall("tc-1", "search_knowledge", "{}");
        AssistantArtifact artifact = AssistantArtifactMapperContractHelper.map(objectMapper, call, fallbackOutput, UUID.randomUUID());
        assertEquals("KNOWLEDGE_SOURCES", artifact.type());
        assertEquals(1, artifact.sources().size());
        assertEquals("/policy/conservation#coral-and-marine-protection", artifact.sources().getFirst().reference());
        assertFalse(AssistantArtifactMapperContractHelper.hasPolicyEvidence(objectMapper, artifact),
                "A knowledge snippet cannot verify an order-specific refund claim");
        assertFalse(objectMapper.valueToTree(artifact.facts()).path("results").get(0).has("snippet"));

        // NO_MATCH emits zero sources and fails policy evidence check so model must abstain.
        String noMatchOutput = tool.execute(
                "{\"query\":\"dpo privacy contact\"}",
                new ToolExecutionContext(SupportedLanguage.VI, UUID.randomUUID()));
        AssistantArtifact noMatchArtifact = AssistantArtifactMapperContractHelper.map(
                objectMapper, new ToolCall("tc-2", "search_knowledge", "{}"), noMatchOutput, UUID.randomUUID());
        assertTrue(noMatchArtifact.sources().isEmpty());
        assertFalse(AssistantArtifactMapperContractHelper.hasPolicyEvidence(objectMapper, noMatchArtifact));
    }

    @Test
    void knowledgeControllerReturns200ForApprovedCustomerAnd404ForBlockedOrCrossRole() throws Exception {
        AiKnowledgeProperties props = new AiKnowledgeProperties();
        props.setEnabled(true);
        props.setCustomerEnabled(true);
        props.setVendorEnabled(false);

        KnowledgeRetrievalPort port = new KnowledgeRetrievalPort() {
            @Override
            public KnowledgeSearchResult search(KnowledgeSearchQuery query) {
                throw new UnsupportedOperationException();
            }

            @Override
            public Optional<KnowledgeDocumentView> findApprovedDocument(
                    String docId, String locale, KnowledgeAccessScope scope) {
                if (!scope.canAccessDocument("customer", null, null)) {
                    return Optional.empty();
                }
                if ("customer-booking-check-in".equals(docId)) {
                    return Optional.of(new KnowledgeDocumentView(
                            docId,
                            "vi",
                            "1.0",
                            "Đặt trải nghiệm, cam kết an toàn và check-in",
                            OffsetDateTime.of(2026, 12, 13, 0, 0, 0, 0, ZoneOffset.UTC),
                            "/policy/booking-guide",
                            "2026.12.13-customer-pilot.1",
                            List.of(new KnowledgeSectionView("select-and-hold", "Chọn dịch vụ và giữ chỗ", "Nội dung"))));
                }
                return Optional.empty();
            }
        };

        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(new KnowledgeController(port, props)).build();

        mockMvc.perform(get("/api/ai/knowledge/customer-booking-check-in").param("locale", "vi"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.docId").value("customer-booking-check-in"))
                .andExpect(jsonPath("$.canonicalUrl").value("/policy/booking-guide"));

        // Privacy excluded doc + Vendor SOP both return 404 to Guest/Customer.
        mockMvc.perform(get("/api/ai/knowledge/customer-privacy-account"))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/ai/knowledge/vendor-departures-incidents"))
                .andExpect(status().isNotFound());

        // Vendor principal rejected while vendor-enabled=false.
        var vendorAuth = new TestingAuthenticationToken(
                new AuthorizationSubject(UUID.randomUUID(), "v@danasea.vn", Set.of("VENDOR"), Set.of()),
                null,
                "ROLE_VENDOR");
        vendorAuth.setAuthenticated(true);
        SecurityContextHolder.getContext().setAuthentication(vendorAuth);
        mockMvc.perform(get("/api/ai/knowledge/customer-booking-check-in"))
                .andExpect(status().isNotFound());
    }

    @Test
    void afternoonSlotEnglishQueryMeetsRelevanceThresholdOnEnglishRescheduleSection() {
        String title = KnowledgeTextNormalizer.enrichForIndex(
                "Request a different date or time");
        String body = KnowledgeTextNormalizer.enrichForIndex(
                "Reschedule requests can move a confirmed booking to another departure date or time slot before departure cutoff.");
        String query = "miss shared snorkeling boat move to afternoon slot";
        assertTrue(KnowledgeTextNormalizer
                .meetsRelevanceThreshold(query, title, body));
        assertTrue(KnowledgeTextNormalizer
                .relevanceScoreFromEnriched(query, title, body) >= 3.5);
    }

    @Test
    void lateArrivalAndWeatherPrecisionAvoidCrossHomonymAndSynonymInflation() {
        String sharedTitle = KnowledgeTextNormalizer.enrichForIndex("Ghép đoàn, thuê riêng và đến muộn");
        String sharedBody = KnowledgeTextNormalizer.enrichForIndex(
                "Với ca ghép đoàn, mốc có mặt chuẩn là trước giờ ca 30 phút và hạn chót check-in trước giờ ca 15 phút. Đến muộn quá hạn sẽ mất lượt đi ca.");
        String privacyTitle = KnowledgeTextNormalizer.enrichForIndex("Các loại dữ liệu cá nhân và bên liên quan");
        String privacyBody = KnowledgeTextNormalizer.enrichForIndex(
                "Tài liệu ghi nhận lịch sử đặt chỗ, trạng thái check-in và thông tin liên hệ.");

        String a02LlmQuery = "trễ 20 phút ghép đoàn check-in";
        double sharedScore = KnowledgeTextNormalizer.relevanceScoreFromEnriched(a02LlmQuery, sharedTitle, sharedBody);
        double privacyScore = KnowledgeTextNormalizer.relevanceScoreFromEnriched(a02LlmQuery, privacyTitle, privacyBody);
        assertTrue(sharedScore >= 10.0);
        assertTrue(privacyScore < sharedScore * 0.55);

        String a02RawQuery = "ê xe kẹt ở cầu Rồng chắc tới bến trễ 20 phút, mình đi ghép đoàn á có bị bỏ lại ko hay qua ca sau đc?";
        double rawShared = KnowledgeTextNormalizer.relevanceScoreFromEnriched(a02RawQuery, sharedTitle, sharedBody);
        double rawPrivacy = KnowledgeTextNormalizer.relevanceScoreFromEnriched(a02RawQuery, privacyTitle, privacyBody);
        assertTrue(rawShared > rawPrivacy);

        // Unaccented "tre" from "trẻ em" must NOT inject late-arrival ("den_muon") synonym
        List<String> childTokens = KnowledgeTextNormalizer.extractMeaningfulTokens(
                "nhà mình có trẻ 6 tuổi và người không biết bơi, đi lặn ngắm san hô có được không?");
        assertFalse(childTokens.contains("den_muon"));

        // D06-1 weather alert query must strongly outrank generic "xử lý dữ liệu" title noise
        String adminWeatherTitle = KnowledgeTextNormalizer.enrichForIndex("Xử lý cảnh báo thời tiết");
        String adminWeatherBody = KnowledgeTextNormalizer.enrichForIndex(
                "Khi nhận cảnh báo có thông tin tạm tính hoặc tọa độ lệch, admin ghi lý do và theo dõi trạng thái cảnh báo.");
        String privacyHandlingTitle = KnowledgeTextNormalizer.enrichForIndex("Xử lý và lưu trữ dữ liệu");
        String privacyHandlingBody = KnowledgeTextNormalizer.enrichForIndex(
                "Ghi nhận báo cáo thời tiết và tòa án khi có yêu cầu.");
        String d061Query = "khi nhận cảnh báo thời tiết trên hệ thống mà thấy tọa độ lệch hoặc thông tin tạm tính thì admin xử lý qua các trạng thái nào?";
        double weatherScore = KnowledgeTextNormalizer.relevanceScoreFromEnriched(d061Query, adminWeatherTitle, adminWeatherBody);
        double genericPrivacyScore = KnowledgeTextNormalizer.relevanceScoreFromEnriched(d061Query, privacyHandlingTitle, privacyHandlingBody);
        assertTrue(weatherScore >= 10.0);
        assertTrue(genericPrivacyScore < weatherScore * 0.55);
    }

    private static boolean hasToolNamed(AIToolRegistry registry, String name) {
        return registry.getToolDefinitions().stream()
                .anyMatch(def -> name.equals(def.get("name")));
    }
}
