package com.danasea.backend.modules.ai.domain.services;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Role-scoped function-calling tool definitions for Vendor and Admin Copilots.
 * Vendor tools never accept a vendorId argument — vendor scope is strictly injected server-side from JWT.
 */
public final class RoleCopilotToolDefinitions {

    private RoleCopilotToolDefinitions() {}

    public static List<Map<String, Object>> vendorDefinitions() {
        return vendorDefinitions(false);
    }

    public static List<Map<String, Object>> vendorDefinitions(boolean includeKnowledge) {
        var defs = List.of(
                definition(
                        "vendor_revenue_and_bookings",
                        "Get this vendor's GMV, net payout, total/cancelled orders, cancellation rate, occupancy, rating and performance alerts for a date range (YYYY-MM-DD).",
                        Map.of(
                                "from", dateField("Start date (YYYY-MM-DD)"),
                                "to", dateField("End date (YYYY-MM-DD)")
                        ),
                        List.of()
                ),
                definition(
                        "vendor_service_count",
                        "Count this vendor's services broken down by status (PUBLISHED, PENDING_REVIEW, DRAFT, PAUSED, REJECTED).",
                        Map.of(),
                        List.of()
                ),
                definition(
                        "vendor_service_detail",
                        "Read full detail, status, base price, capacity, rating and active pricing options for ONE service owned by this vendor.",
                        Map.of("serviceId", uuidField("Owned service UUID")),
                        List.of("serviceId")
                ),
                definition(
                        "vendor_review_coaching",
                        "Analyze verified customer reviews for this vendor (all services or one specific serviceId) including strengths, negative complaints, pillars and badge advice.",
                        Map.of("serviceId", uuidField("Optional owned service UUID; omit to analyze all shop reviews")),
                        List.of()
                ),
                definition(
                        "vendor_review_reply_draft",
                        "Draft a polite, policy-compliant reply (draft only, never auto-published, never promises refunds) for a specific review owned by this vendor.",
                        Map.of("reviewId", uuidField("Owned review UUID")),
                        List.of("reviewId")
                ),
                definition(
                        "vendor_slot_advisor",
                        "Advise on upcoming OPEN slots, fill rates, low/high occupancy and marine weather risks for this vendor (1 to 14 days).",
                        Map.of(
                                "serviceId", uuidField("Optional owned service UUID"),
                                "horizonDays", Map.of("type", "integer", "minimum", 1, "maximum", 14, "description", "Days ahead to analyze (1..14, default 7)"),
                                "targetDate", dateField("Optional specific YYYY-MM-DD date within 14 days")
                        ),
                        List.of()
                ),
                definition(
                        "vendor_optimize_listing",
                        "Evaluate and produce a draft listing optimization (never auto-published) for an owned serviceId or explicit draft title/description.",
                        Map.of(
                                "serviceId", uuidField("Owned service UUID to optimize"),
                                "title", Map.of("type", "string", "description", "Optional draft title when not referencing an existing serviceId"),
                                "description", Map.of("type", "string", "description", "Optional draft description when not referencing an existing serviceId")
                        ),
                        List.of()
                ),
                definition(
                        "vendor_text_assessment",
                        "Assess listing or reply text for policy compliance (external contacts, off-platform payments, excessive promotion). Does not auto-approve.",
                        Map.of(
                                "text", Map.of("type", "string", "description", "Text snippet to assess"),
                                "serviceId", uuidField("Optional owned service UUID"),
                                "persist", Map.of("type", "boolean", "description", "Whether to persist an assessment case (default false)")
                        ),
                        List.of()
                )
        );
        return appendKnowledgeIfEnabled(defs, includeKnowledge);
    }

    public static List<Map<String, Object>> adminDefinitions() {
        return adminDefinitions(false);
    }

    public static List<Map<String, Object>> adminDefinitions(boolean includeKnowledge) {
        var defs = List.of(
                definition(
                        "admin_platform_dashboard",
                        "Read platform-wide executive operational snapshot (total GMV, net vendor payout, gross commission, platform subsidy breakdown across Flash Sale and platform vouchers, net platform revenue, total bookings, active services/vendors, and operational alerts).",
                        Map.of(),
                        List.of()
                ),
                definition(
                        "admin_revenue_timeseries",
                        "Read platform GMV, cash collected, refunds, gross platform commission, platform subsidy breakdown (Flash Sale + platform vouchers), net platform revenue, and net vendor payout in a daily/weekly/monthly timeseries for a YYYY-MM-DD date range.",
                        Map.of(
                                "from", dateField("Start date (YYYY-MM-DD)"),
                                "to", dateField("End date (YYYY-MM-DD)"),
                                "groupBy", Map.of("type", "string", "enum", List.of("day", "week", "month"), "description", "Aggregation bucket (default day)")
                        ),
                        List.of()
                ),
                definition(
                        "admin_voucher_budget_summary",
                        "Read platform-sponsored voucher budget status (active voucher count, capped vouchers, exhausted vouchers, spent budget, allocated budget caps, remaining budget, and per-code progress).",
                        Map.of(),
                        List.of()
                ),
                definition(
                        "admin_booking_cancellation_breakdown",
                        "Read booking volume vs cancellation breakdown by cause (customer, vendor fault, weather) for a YYYY-MM-DD date range.",
                        Map.of(
                                "from", dateField("Start date (YYYY-MM-DD)"),
                                "to", dateField("End date (YYYY-MM-DD)"),
                                "groupBy", Map.of("type", "string", "enum", List.of("day", "week", "month"))
                        ),
                        List.of()
                ),
                definition(
                        "admin_vendor_diagnostics",
                        "Diagnose vendor GMV, cancellation rate, occupancy, rating and risk alerts for a date range (single vendorId, list vendorIds, or top limit).",
                        Map.of(
                                "from", dateField("Start date (YYYY-MM-DD)"),
                                "to", dateField("End date (YYYY-MM-DD)"),
                                "vendorId", uuidField("Optional specific vendor UUID"),
                                "limit", Map.of("type", "integer", "minimum", 1, "maximum", 50),
                                "sortOrder", Map.of("type", "string", "enum", List.of("desc", "asc"))
                        ),
                        List.of()
                ),
                definition(
                        "admin_dispute_summarize",
                        "Read verified evidence timeline and recommendation (human review required; never auto-refunds) for a specific disputeId.",
                        Map.of("disputeId", uuidField("Dispute UUID")),
                        List.of("disputeId")
                ),
                definition(
                        "admin_risk_and_support_queue_overview",
                        "Read current counts of pending support/reschedule requests (WAITING_REVIEW), risk/moderation cases (NEEDS_REVIEW), and open disputes.",
                        Map.of(),
                        List.of()
                ),
                definition(
                        "admin_order_risk_assessment",
                        "Inspect observed velocity facts (Velocity 3/5/3) and risk signals for an orderId or existing risk assessment caseId. Never confirms fraud or locks accounts.",
                        Map.of(
                                "orderId", uuidField("Master or sub-order UUID"),
                                "caseId", uuidField("Optional existing assessment case UUID"),
                                "createNewAssessment", Map.of("type", "boolean", "description", "Default false (read-only)")
                        ),
                        List.of()
                ),
                definition(
                        "admin_text_assessment",
                        "Assess text content for off-platform solicitation, external contact info, or policy violations.",
                        Map.of(
                                "text", Map.of("type", "string", "description", "Text snippet to assess"),
                                "persist", Map.of("type", "boolean", "description", "Default false")
                        ),
                        List.of("text")
                )
        );
        return appendKnowledgeIfEnabled(defs, includeKnowledge);
    }

    private static List<Map<String, Object>> appendKnowledgeIfEnabled(
            List<Map<String, Object>> baseDefs,
            boolean includeKnowledge
    ) {
        if (!includeKnowledge) {
            return baseDefs;
        }
        var combined = new ArrayList<>(baseDefs);
        combined.add(searchKnowledgeDefinition());
        return List.copyOf(combined);
    }

    private static Map<String, Object> searchKnowledgeDefinition() {
        return definition(
                "search_knowledge",
                "Search approved, role-scoped DANASEA operational SOPs, policies, and guidelines.",
                Map.of(
                        "query", Map.of("type", "string", "description", "Search query for DANASEA operational SOPs, policies, and guidelines"),
                        "limit", Map.of("type", "integer", "minimum", 1, "maximum", 5, "description", "Optional maximum results (1..5)")
                ),
                List.of("query")
        );
    }

    private static Map<String, Object> definition(
            String name, String description, Map<String, Object> properties, List<String> required
    ) {
        Map<String, Object> schema = new LinkedHashMap<>();
        schema.put("type", "object");
        schema.put("properties", properties);
        schema.put("required", required);
        return Map.of("name", name, "description", description, "parameters", schema);
    }

    private static Map<String, Object> uuidField(String description) {
        return Map.of("type", "string", "format", "uuid", "description", description);
    }

    private static Map<String, Object> dateField(String description) {
        return Map.of("type", "string", "format", "date", "description", description);
    }
}
