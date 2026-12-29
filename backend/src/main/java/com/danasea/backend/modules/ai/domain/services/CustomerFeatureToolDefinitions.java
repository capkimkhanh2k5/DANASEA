package com.danasea.backend.modules.ai.domain.services;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class CustomerFeatureToolDefinitions {
    private CustomerFeatureToolDefinitions() {}

    public static List<Map<String, Object>> definitions() {
        Map<String, Object> criteria = Map.of("type", "object", "properties", Map.ofEntries(
                Map.entry("query", Map.of("type", "string")),
                Map.entry("partySize", Map.of("type", "integer", "minimum", 1, "maximum", 50, "description", "Explicit number of travelers stated by the user. Omit when not explicitly stated; NEVER guess a count for collective nouns like 'family' or 'group'.")),
                Map.entry("totalBudget", Map.of("type", "number", "description", "Total VND budget for the entire party")),
                Map.entry("from", Map.of("type", "string", "format", "date", "description", "Start travel date in YYYY-MM-DD format (e.g. 2026-12-01). Put dates here, NOT in dayStart/dayEnd.")),
                Map.entry("to", Map.of("type", "string", "format", "date", "description", "End travel date in YYYY-MM-DD format (e.g. 2026-12-01). Put dates here, NOT in dayStart/dayEnd.")),
                Map.entry("dayStart", Map.of("type", "string", "description", "Daily start time-of-day in HH:mm format ONLY (e.g. 08:00). NEVER pass YYYY-MM-DD dates here.")),
                Map.entry("dayEnd", Map.of("type", "string", "description", "Daily end time-of-day in HH:mm format ONLY (e.g. 17:00). NEVER pass YYYY-MM-DD dates here.")),
                Map.entry("latitude", Map.of("type", "number")),
                Map.entry("longitude", Map.of("type", "number")),
                Map.entry("radiusKm", Map.of("type", "number")),
                Map.entry("interests", Map.of("type", "array", "items", Map.of("type", "string"), "maxItems", 10)),
                Map.entry("useSavedPreferences", Map.of("type", "boolean", "description", "For recommendations, set false if the customer asks to ignore saved preferences.")),
                Map.entry("limit", Map.of("type", "integer", "maximum", 20)),
                Map.entry("maxActivities", Map.of("type", "integer", "minimum", 1, "maximum", 5)),
                Map.entry("weatherSafeOnly", Map.of("type", "boolean"))));
        return List.of(
                definition("ai_smart_search", "Primary search tool for published Da Nang marine services using natural language and explicit party, budget, activity, or date constraints. Prices are current active-option party quotes. Do NOT call for generic booking or comparison requests that lack any service, activity, or search criteria — ask the user first.", Map.of("criteria", criteria), List.of("criteria")),
                definition("ai_recommend_services", "Recommend currently bookable services using provided preferences and optional Quyet relevance suggestions. This is not a proven personalized ranking model.", Map.of("criteria", criteria), List.of("criteria")),
                definition("ai_nearby_services", "Find currently bookable experiences near explicit coordinates; ask for location if missing.", Map.of("criteria", criteria), List.of("criteria")),
                definition("ai_compare_services", "Compare two to four specific published services in a single call using verified source data, active options, party-size pricing, duration, and ratings. Ask which services to compare if the user has not identified at least 2 services and no prior candidate list exists — never run a random search to pick arbitrary services. Do NOT call get_service_detail or get_weather_forecast separately just to compare; if status is PARTIAL, report the incomplete source limitation directly.", Map.of("criteria", criteria, "serviceIds", ids(4)), List.of("criteria", "serviceIds")),
                definition("ai_plan_itinerary", "Create an owned itinerary proposal with current slots, budget, and estimated transfers (reserves no inventory and charges nothing). Only call when the user provides at least one concrete planning constraint (e.g. maxActivities cap, budget, specific activity/area, or stated date and headcount). Ask for missing headcount when 'family'/'group' is mentioned without a number, or ask for date/headcount/interests if the planning request is completely underspecified.", Map.of("criteria", criteria), List.of("criteria")),
                definition("ai_replan_itinerary", "Replan an owned itinerary or move a specific activity (1-based targetItemIndex) to a target time window at an expected version. Creates a PENDING proposal and never changes existing bookings.", Map.ofEntries(
                        Map.entry("criteria", criteria),
                        Map.entry("itineraryId", Map.of("type", "string", "description", "Itinerary UUID or #ITIN-XXXXXXXX display code")),
                        Map.entry("expectedVersion", Map.of("type", "integer", "minimum", 0)),
                        Map.entry("excludedServiceIds", ids(20)),
                        Map.entry("excludedSlotIds", ids(50)),
                        Map.entry("trigger", Map.of("type", "string")),
                        Map.entry("targetItemIndex", Map.of("type", "integer", "minimum", 1, "maximum", 20, "description", "1-based index of the activity to move or replace")),
                        Map.entry("targetDayStart", Map.of("type", "string", "description", "HH:mm target start time for the moved activity")),
                        Map.entry("targetDayEnd", Map.of("type", "string", "description", "HH:mm target end time for the moved activity"))), List.of("itineraryId", "expectedVersion")),
                definition("ai_list_itineraries", "List the authenticated customer's saved itineraries with 1-based display index, standardized itineraryCode (#ITIN-XXXXXXXX), version, lifecycle, and activity items.", Map.of(
                        "page", Map.of("type", "integer", "minimum", 0, "maximum", 10000, "description", "0-based page index (ALWAYS pass 0 for the first page; default 0)."),
                        "size", Map.of("type", "integer", "minimum", 1, "maximum", 20, "description", "Page size (default 10).")), List.of()),
                definition("ai_get_itinerary", "Read a saved itinerary owned by the authenticated customer, including current version, itineraryCode (#ITIN-XXXXXXXX), items, and pending proposals.", Map.of("itineraryId", Map.of("type", "string", "description", "Itinerary UUID or #ITIN-XXXXXXXX display code")), List.of("itineraryId")),
                definition("ai_itinerary_history", "Read revision history and proposals for an owned itinerary, and optionally create a PENDING restore proposal from a prior revision after live revalidation.", Map.of(
                        "itineraryId", Map.of("type", "string", "description", "Itinerary UUID or #ITIN-XXXXXXXX display code"),
                        "restoreRevisionVersion", Map.of("type", "integer", "minimum", 0),
                        "expectedVersion", Map.of("type", "integer", "minimum", 0)), List.of("itineraryId")),
                definition("ai_review_summary", "Read an extractive summary with real public review IDs, rating counts and tentative Quyet aspect/sentiment suggestions. No reviews means no claims.", Map.of("serviceId", Map.of("type", "string", "description", "Service UUID or #SRV-XXXXXXXX display code")), List.of("serviceId")),
                definition("ai_weather_slot", "Evaluate backend weather rules for a specific slot (UUID or #SLOT-XXXXXXXX display code). Only slotId is required; serviceId, optionId and criteria are optional and resolved automatically from the slot. Unknown or stale data never authorizes booking.", Map.of(
                        "slotId", Map.of("type", "string", "description", "Slot UUID or #SLOT-XXXXXXXX display code"),
                        "serviceId", Map.of("type", "string", "description", "Optional service UUID or #SRV-XXXXXXXX code"),
                        "optionId", uuid(),
                        "criteria", criteria), List.of("slotId")),
                definition("ai_list_orders", "List the authenticated customer's recent orders with standardized order codes (#ORD-XXXXXXXX), statuses, totals, and sub-order items.", Map.of(
                        "limit", Map.of("type", "integer", "minimum", 1, "maximum", 10)), List.of()),
                definition("ai_customer_support", "Read the authenticated customer's own order (by UUID or display code such as #ORD-XXXXXXXX / #SUB-XXXXXXXX) and optional cancellation preview. Ask for an order ID if missing. Never cancel, refund or change payment state.", Map.of("orderId", Map.of("type", "string", "description", "Order UUID or display code (#ORD-XXXXXXXX / #SUB-XXXXXXXX)"), "message", Map.of("type", "string"), "includeCancellationPreview", Map.of("type", "boolean")), List.of("message")),
                definition("ai_marine_briefing", "Read pre-trip marine briefing, safety checklist, and slot weather summary for an owned order (UUID or #ORD-XXXXXXXX).", Map.of("orderId", Map.of("type", "string", "description", "Order UUID or display code (#ORD-XXXXXXXX / #SUB-XXXXXXXX)")), List.of("orderId")));
    }

    private static Map<String, Object> definition(String name, String description, Map<String, Object> properties, List<String> required) {
        Map<String, Object> schema = new LinkedHashMap<>();
        schema.put("type", "object"); schema.put("properties", properties); schema.put("required", required);
        return Map.of("name", name, "description", description, "parameters", schema);
    }
    private static Map<String, Object> uuid() { return Map.of("type", "string", "format", "uuid"); }
    private static Map<String, Object> ids(int maximum) { return Map.of("type", "array", "items", uuid(), "maxItems", maximum); }
}
