package com.danasea.backend.modules.ai.application.usecases;

import java.util.Locale;
import java.util.UUID;
import java.util.stream.Collectors;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.shared.util.DisplayCodeFormatter;

import lombok.extern.slf4j.Slf4j;

/**
 * Formats verified Admin/Vendor attached entity records into sanitized prompt fact blocks.
 */
@Slf4j
final class CopilotAttachmentDescriber {

    private final AdminAiDataPort adminAiData;
    private final VendorAiDataPort vendorAiData;

    CopilotAttachmentDescriber(AdminAiDataPort adminAiData, VendorAiDataPort vendorAiData) {
        this.adminAiData = adminAiData;
        this.vendorAiData = vendorAiData;
    }

    String describe(
            boolean admin,
            UUID vendorId,
            String attachmentType,
            UUID attachmentId,
            String attachmentLabel
    ) {
        if (attachmentType == null || attachmentId == null) return null;
        String type = attachmentType.trim().toUpperCase(Locale.ROOT);
        if (admin) {
            try {
                return switch (type) {
                    case "ORDER" -> describeAdminOrder(attachmentId);
                    case "DISPUTE" -> describeAdminDispute(attachmentId);
                    case "VENDOR" -> describeAdminVendor(attachmentId);
                    case "SERVICE" -> describeAdminService(attachmentId);
                    default -> type + " id=" + attachmentId
                            + (attachmentLabel == null || attachmentLabel.isBlank() ? "" : "; label=" + sanitizeFactText(attachmentLabel, 120));
                };
            } catch (RuntimeException exception) {
                log.info("Admin attached {} lookup failed ({})", type, exception.getClass().getSimpleName());
            }
        }
        if (!admin && vendorId != null) {
            try {
                return switch (type) {
                    case "SERVICE" -> describeVendorService(vendorId, attachmentId);
                    case "ORDER" -> describeVendorOrder(vendorId, attachmentId);
                    case "DISPUTE" -> describeVendorDispute(vendorId, attachmentId);
                    case "REFUND" -> describeVendorRefund(vendorId, attachmentId);
                    case "EQUIPMENT" -> describeVendorEquipment(vendorId, attachmentId);
                    case "PAYOUT" -> describeVendorPayout(vendorId, attachmentId);
                    case "SLOT" -> describeVendorSlot(vendorId, attachmentId);
                    case "REVIEW" -> describeVendorReview(vendorId, attachmentId);
                    default -> type + " id=" + attachmentId
                            + (attachmentLabel == null || attachmentLabel.isBlank() ? "" : "; label=" + sanitizeFactText(attachmentLabel, 120));
                };
            } catch (RuntimeException exception) {
                log.info("Attached {} lookup failed ({})", type, exception.getClass().getSimpleName());
            }
        }
        return type + " id=" + attachmentId
                + (attachmentLabel == null || attachmentLabel.isBlank() ? "" : "; label=" + sanitizeFactText(attachmentLabel, 120));
    }

    static String sanitizeFactText(String value, int maxLen) {
        if (value == null || value.isBlank()) return null;
        String collapsed = value.replaceAll("[\\r\\n\\t]+", " ").trim();
        return collapsed.length() > maxLen ? collapsed.substring(0, maxLen) + "..." : collapsed;
    }

    private String describeAdminOrder(UUID orderId) {
        var detail = adminAiData.getOrderDetail(orderId);
        if (detail.isEmpty()) return notFoundInPlatform("ORDER", orderId);
        var d = detail.get();
        var sb = new StringBuilder("orderCode=#").append(DisplayCodeFormatter.format(d.masterOrderId(), "ORD"));
        appendFact(sb, "subOrderCode", "#" + DisplayCodeFormatter.format(d.subOrderId(), "SUB"));
        appendFact(sb, "subOrderId", d.subOrderId());
        appendFact(sb, "masterOrderId", d.masterOrderId());
        appendFact(sb, "vendor", sanitizeFactText(d.vendorBusinessName(), 150));
        appendFact(sb, "service", sanitizeFactText(d.serviceTitle(), 200));
        appendFact(sb, "customer", sanitizeFactText(d.customerName(), 120));
        appendFact(sb, "status", d.status());
        appendFact(sb, "paymentStatus", d.paymentStatus());
        if (d.slotDate() != null) {
            sb.append("; slot=").append(d.slotDate());
            if (d.slotStartTime() != null) sb.append(" ").append(d.slotStartTime());
            if (d.slotEndTime() != null) sb.append("-").append(d.slotEndTime());
        }
        appendFact(sb, "quantity", d.quantity());
        appendFact(sb, "finalAmountVnd", d.finalAmount());
        appendFact(sb, "commissionVnd", d.commissionAmount());
        appendFact(sb, "vendorPayoutVnd", d.vendorPayoutAmount());
        appendFact(sb, "checkedInAt", d.checkedInAt());
        appendFact(sb, "cancellationReason", d.cancellationReason());
        appendFact(sb, "createdAt", d.createdAt());
        return "ORDER (verified platform record): " + sb;
    }

    private String describeAdminDispute(UUID disputeId) {
        var detail = adminAiData.getDisputeFullEvidence(disputeId);
        if (detail.isEmpty()) return notFoundInPlatform("DISPUTE", disputeId);
        var d = detail.get();
        var sb = new StringBuilder("disputeId=").append(d.disputeId());
        appendFact(sb, "subOrderId", d.subOrderId());
        appendFact(sb, "vendor", sanitizeFactText(d.vendorBusinessName(), 150));
        appendFact(sb, "service", sanitizeFactText(d.serviceTitle(), 200));
        appendFact(sb, "customer", sanitizeFactText(d.customerName(), 120));
        appendFact(sb, "status", d.status());
        appendFact(sb, "reason", d.disputeReason());
        appendFact(sb, "description", sanitizeFactText(d.description(), 300));
        appendFact(sb, "subtotalVnd", d.subtotalAmount());
        appendFact(sb, "checkinUsed", d.checkinUsed());
        appendFact(sb, "vendorResponse", sanitizeFactText(d.vendorResponse(), 300));
        appendFact(sb, "createdAt", d.disputeCreatedAt());
        return "DISPUTE (verified platform record): " + sb;
    }

    private String describeAdminVendor(UUID vendorId) {
        var detail = adminAiData.getVendorDetail(vendorId);
        if (detail.isEmpty()) return notFoundInPlatform("VENDOR", vendorId);
        var d = detail.get();
        var sb = new StringBuilder("vendorId=").append(d.id());
        appendFact(sb, "businessName", sanitizeFactText(d.businessName(), 150));
        appendFact(sb, "status", d.status());
        appendFact(sb, "badgeTier", d.badgeTier());
        appendFact(sb, "ratingAvg", d.ratingAvg());
        appendFact(sb, "ratingCount", d.ratingCount());
        sb.append("; publishedServicesCount=").append(d.publishedServicesCount());
        return "VENDOR (verified platform record): " + sb;
    }

    private String describeAdminService(UUID serviceId) {
        var detail = adminAiData.getServiceDetail(serviceId);
        if (detail.isEmpty()) return notFoundInPlatform("SERVICE", serviceId);
        var d = detail.get();
        var sb = new StringBuilder("serviceId=").append(d.id());
        appendFact(sb, "vendor", sanitizeFactText(d.vendorBusinessName(), 150));
        appendFact(sb, "title", sanitizeFactText(d.title(), 200));
        appendFact(sb, "category", sanitizeFactText(d.categoryName(), 120));
        appendFact(sb, "status", d.status());
        appendFact(sb, "basePriceVnd", d.basePrice());
        appendFact(sb, "durationMinutes", d.durationMinutes());
        appendFact(sb, "capacityPerSlot", d.capacityPerSlot());
        appendFact(sb, "averageRating", d.averageRating());
        appendFact(sb, "reviewCount", d.reviewCount());
        return "SERVICE (verified platform record): " + sb;
    }

    private static String notFoundInPlatform(String type, UUID id) {
        return type + " " + id + " is NOT found in the platform database; say so clearly and do not invent or guess its details.";
    }

    private String describeVendorService(UUID vendorId, UUID serviceId) {
        var detail = vendorAiData.getServiceDetail(vendorId, serviceId);
        if (detail.isPresent()) {
            var d = detail.get();
            var sb = new StringBuilder("title=").append(sanitizeFactText(d.title(), 200));
            appendFact(sb, "category", d.categoryName());
            appendFact(sb, "status", d.status());
            appendFact(sb, "basePrice", d.basePrice());
            appendFact(sb, "durationMinutes", d.durationMinutes());
            appendFact(sb, "capacityPerSlot", d.capacityPerSlot());
            appendFact(sb, "averageRating", d.averageRating());
            appendFact(sb, "reviewCount", d.reviewCount());
            if (d.options() != null && !d.options().isEmpty()) {
                sb.append("; options=");
                sb.append(d.options().stream()
                        .map(o -> sanitizeFactText(o.name(), 80) + " " + o.price() + " (" + o.pricingUnit() + ", " + o.status() + ")")
                        .collect(Collectors.joining(" | ")));
            }
            return "SERVICE (verified, owned by this vendor): " + sb;
        }
        var item = vendorAiData.getService(vendorId, serviceId);
        if (item.isPresent()) {
            var sb = new StringBuilder("title=").append(sanitizeFactText(item.get().title(), 200));
            appendFact(sb, "category", item.get().categoryName());
            appendFact(sb, "description", sanitizeFactText(item.get().description(), 300));
            return "SERVICE (verified, owned by this vendor): " + sb;
        }
        return notFoundInShop("SERVICE", serviceId);
    }

    private String describeVendorOrder(UUID vendorId, UUID orderId) {
        var detail = vendorAiData.getOrderDetail(vendorId, orderId);
        if (detail.isEmpty()) return notFoundInShop("ORDER", orderId);
        var d = detail.get();
        var sb = new StringBuilder("subOrderCode=#").append(DisplayCodeFormatter.format(d.id(), "SUB"));
        appendFact(sb, "orderCode", "#" + DisplayCodeFormatter.format(d.masterOrderId(), "ORD"));
        appendFact(sb, "subOrderId", d.id());
        appendFact(sb, "masterOrderId", d.masterOrderId());
        appendFact(sb, "service", sanitizeFactText(d.serviceTitle(), 200));
        appendFact(sb, "status", d.status());
        appendFact(sb, "paymentStatus", d.paymentStatus());
        if (d.slotDate() != null) {
            sb.append("; slot=").append(d.slotDate());
            if (d.slotStartTime() != null) sb.append(" ").append(d.slotStartTime());
            if (d.slotEndTime() != null) sb.append("-").append(d.slotEndTime());
        }
        appendFact(sb, "quantity", d.quantity());
        appendFact(sb, "unitPriceVnd", d.unitPrice());
        appendFact(sb, "subtotalVnd", d.subtotalAmount());
        appendFact(sb, "discountVnd", d.discountAmount());
        appendFact(sb, "finalAmountVnd", d.finalAmount());
        appendFact(sb, "commissionVnd", d.commissionAmount());
        appendFact(sb, "vendorPayoutVnd", d.vendorPayoutAmount());
        appendFact(sb, "checkedInAt", d.checkedInAt());
        appendFact(sb, "cancellationReason", d.cancellationReason());
        appendFact(sb, "createdAt", d.createdAt());
        return "ORDER (verified, owned by this vendor): " + sb;
    }

    private String describeVendorDispute(UUID vendorId, UUID disputeId) {
        var detail = vendorAiData.getDisputeDetail(vendorId, disputeId);
        if (detail.isEmpty()) return notFoundInShop("DISPUTE", disputeId);
        var d = detail.get();
        var sb = new StringBuilder("id=").append(d.id());
        appendFact(sb, "subOrderId", d.subOrderId());
        appendFact(sb, "service", sanitizeFactText(d.serviceTitle(), 200));
        appendFact(sb, "status", d.status());
        appendFact(sb, "reason", d.reason());
        appendFact(sb, "description", sanitizeFactText(d.description(), 300));
        appendFact(sb, "orderFinalAmountVnd", d.orderFinalAmount());
        appendFact(sb, "refundPercentage", d.refundPercentage());
        appendFact(sb, "vendorResponse", sanitizeFactText(d.vendorResponse(), 300));
        appendFact(sb, "adminNote", sanitizeFactText(d.adminNote(), 300));
        appendFact(sb, "createdAt", d.createdAt());
        appendFact(sb, "resolvedAt", d.resolvedAt());
        return "DISPUTE (verified, owned by this vendor): " + sb;
    }

    private String describeVendorRefund(UUID vendorId, UUID refundId) {
        var detail = vendorAiData.getRefundDetail(vendorId, refundId);
        if (detail.isEmpty()) return notFoundInShop("REFUND", refundId);
        var d = detail.get();
        var sb = new StringBuilder("id=").append(d.id());
        appendFact(sb, "subOrderId", d.subOrderId());
        appendFact(sb, "service", sanitizeFactText(d.serviceTitle(), 200));
        appendFact(sb, "status", d.status());
        appendFact(sb, "amountVnd", d.amount());
        appendFact(sb, "refundPercentage", d.refundPercentage());
        appendFact(sb, "reason", d.reason());
        appendFact(sb, "provider", d.provider());
        appendFact(sb, "createdAt", d.createdAt());
        appendFact(sb, "processedAt", d.processedAt());
        return "REFUND (verified, owned by this vendor): " + sb;
    }

    private String describeVendorEquipment(UUID vendorId, UUID equipmentId) {
        var detail = vendorAiData.getEquipmentDetail(vendorId, equipmentId);
        if (detail.isEmpty()) return notFoundInShop("EQUIPMENT", equipmentId);
        var d = detail.get();
        var sb = new StringBuilder("id=").append(d.id());
        appendFact(sb, "name", sanitizeFactText(d.name(), 200));
        appendFact(sb, "compatibilityGroup", sanitizeFactText(d.compatibilityGroup(), 100));
        sb.append("; capacity=").append(d.capacity());
        sb.append("; upcomingMaintenanceCount=").append(d.upcomingMaintenanceCount());
        appendFact(sb, "nextMaintenance", sanitizeFactText(d.nextMaintenanceSummary(), 200));
        return "EQUIPMENT (verified, owned by this vendor): " + sb;
    }

    private String describeVendorPayout(UUID vendorId, UUID payoutId) {
        var detail = vendorAiData.getPayoutDetail(vendorId, payoutId);
        if (detail.isEmpty()) return notFoundInShop("PAYOUT", payoutId);
        var d = detail.get();
        var sb = new StringBuilder("id=").append(d.id());
        appendFact(sb, "settlementId", d.settlementId());
        appendFact(sb, "status", d.status());
        appendFact(sb, "amountVnd", d.amount());
        appendFact(sb, "bankReference", sanitizeFactText(d.bankReference(), 100));
        appendFact(sb, "vendorNote", sanitizeFactText(d.vendorNote(), 200));
        appendFact(sb, "adminNote", sanitizeFactText(d.adminNote(), 200));
        appendFact(sb, "rejectionReason", sanitizeFactText(d.rejectionReason(), 200));
        appendFact(sb, "createdAt", d.createdAt());
        appendFact(sb, "processedAt", d.processedAt());
        return "PAYOUT (verified, owned by this vendor): " + sb;
    }

    private String describeVendorSlot(UUID vendorId, UUID slotId) {
        var detail = vendorAiData.getSlotDetail(vendorId, slotId);
        if (detail.isEmpty()) return notFoundInShop("SLOT", slotId);
        var d = detail.get();
        var sb = new StringBuilder("slotId=").append(d.slotId());
        appendFact(sb, "service", sanitizeFactText(d.serviceTitle(), 200));
        appendFact(sb, "date", d.date());
        appendFact(sb, "startTime", d.startTime());
        appendFact(sb, "endTime", d.endTime());
        sb.append("; capacity=").append(d.capacity());
        sb.append("; bookedCount=").append(d.bookedCount());
        sb.append("; remainingSeats=").append(Math.max(0, d.capacity() - d.bookedCount()));
        appendFact(sb, "status", d.status());
        return "SLOT (verified, owned by this vendor): " + sb;
    }

    private String describeVendorReview(UUID vendorId, UUID reviewId) {
        var detail = vendorAiData.getReviewDetail(vendorId, reviewId);
        if (detail.isEmpty()) return notFoundInShop("REVIEW", reviewId);
        var d = detail.get();
        var sb = new StringBuilder("id=").append(d.id());
        appendFact(sb, "service", sanitizeFactText(d.serviceTitle(), 200));
        sb.append("; rating=").append(d.rating()).append("/5");
        appendFact(sb, "comment", sanitizeFactText(d.comment(), 300));
        appendFact(sb, "vendorReply", sanitizeFactText(d.vendorReply(), 300));
        appendFact(sb, "createdAt", d.createdAt());
        return "REVIEW (verified, owned by this vendor): " + sb;
    }

    private static String notFoundInShop(String type, UUID id) {
        return type + " " + id + " is NOT found in this vendor's shop; say so clearly and do not invent or guess its details.";
    }

    private static void appendFact(StringBuilder sb, String key, Object value) {
        if (value == null) return;
        String text = value.toString();
        if (text.isBlank()) return;
        sb.append("; ").append(key).append("=").append(text);
    }
}
