package com.danasea.backend.modules.report.application.ports;

import com.danasea.backend.modules.order.domain.models.RefundReason;
import com.danasea.backend.modules.report.domain.models.TimeRange;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Port trích xuất dữ liệu thô và projection từ cơ sở dữ liệu phục vụ các Use Case của Module
 * Report.
 */
public interface ReportDataPort {

    /**
     * Lấy danh sách SubOrder trong khoảng thời gian TimeRange.
     *
     * @param timeRange khoảng thời gian bắt buộc (chuẩn UTC+7)
     * @param vendorId ID của vendor (nếu null: lấy toàn bộ hệ thống)
     * @return danh sách SubOrderRecord
     */
    List<SubOrderRecord> findSubOrders(TimeRange timeRange, UUID vendorId);

    List<SubOrderRecord> findSubOrdersByMasterOrderIds(Collection<UUID> ids);

    List<SubOrderRecord> findSubOrdersByIds(Collection<UUID> ids);

    /**
     * Lấy danh sách MasterOrder trong khoảng thời gian TimeRange.
     *
     * @param timeRange khoảng thời gian bắt buộc
     * @return danh sách MasterOrderRecord
     */
    List<MasterOrderRecord> findMasterOrders(TimeRange timeRange);

    /** Lấy danh sách MasterOrder theo tập hợp ID. */
    List<MasterOrderRecord> findMasterOrdersByIds(Collection<UUID> masterOrderIds);

    /** Lấy danh sách Payment trong khoảng thời gian TimeRange. */
    List<PaymentRecord> findPayments(TimeRange timeRange);

    /** Lấy danh sách Payment theo tập hợp MasterOrder ID. */
    List<PaymentRecord> findPaymentsByMasterOrderIds(Collection<UUID> masterOrderIds);

    /** Lấy danh sách Refund trong khoảng thời gian TimeRange (hỗ trợ lọc theo vendorId). */
    List<RefundRecord> findRefunds(TimeRange timeRange, UUID vendorId);

    /** Lấy danh sách Refund theo tập hợp SubOrder ID. */
    List<RefundRecord> findRefundsBySubOrderIds(Collection<UUID> subOrderIds);

    /** Thống kê số lượng hoàn tiền phân rã theo RefundReason trong khoảng thời gian TimeRange. */
    Map<RefundReason, Long> countRefundsByReason(TimeRange timeRange, UUID vendorId);

    /** Lấy danh sách ServiceSlot trong khoảng ngày của TimeRange (hỗ trợ lọc theo vendorId). */
    List<ServiceSlotRecord> findServiceSlots(TimeRange timeRange, UUID vendorId);

    /** Lấy danh sách tất cả các Vendor đã được phê duyệt hoạt động (APPROVED). */
    List<VendorRecord> findApprovedVendors();

    /** Lấy thông tin Vendor theo Vendor ID. */
    Optional<VendorRecord> findVendorById(UUID vendorId);

    /** Lấy thông tin Vendor theo User ID (hỗ trợ cơ chế phân giải Vendor Isolation). */
    Optional<VendorRecord> findVendorByUserId(UUID userId);

    /**
     * Lấy danh sách Review đánh giá trong khoảng thời gian TimeRange (hỗ trợ lọc theo vendorId).
     */
    List<ReviewRecord> findReviews(TimeRange timeRange, UUID vendorId);

    /** Lấy danh sách dịch vụ thuộc quyền quản lý của một Vendor. */
    default List<ServiceRecord> findServicesByVendor(UUID vendorId) {
        return List.of();
    }

    /** Lấy danh sách ServiceSlot theo tập hợp slot ID. */
    default List<ServiceSlotRecord> findServiceSlotsByIds(Collection<UUID> slotIds) {
        return List.of();
    }

    /** Đếm số dịch vụ đang mở bán (PUBLISHED) toàn hệ thống. */
    default long countActiveServices() {
        return 0L;
    }

    /** Đếm số yêu cầu hoàn tiền đang chờ xử lý (PENDING) toàn hệ thống. */
    default long countPendingRefunds() {
        return 0L;
    }

    /** Lấy toàn bộ giao dịch thanh toán (mọi trạng thái) phát sinh trong khoảng thời gian. */
    default List<PaymentRecord> findAllPayments(TimeRange timeRange) {
        return List.of();
    }

    /** Đếm số booking giữ chỗ (hold) đã quá hạn thanh toán trong khoảng thời gian. */
    default long countExpiredHolds(TimeRange timeRange) {
        return 0L;
    }

    /** Đếm số hồ sơ rủi ro/kiểm duyệt AI đang chờ xử lý (NEEDS_REVIEW). */
    default long countPendingAiRiskCases() {
        return 0L;
    }

    /** Đếm số sub-order được điều phối đi sớm sang ca khác (actualSlotId != slotId). */
    default long countEarlyDispatchedSubOrders(UUID vendorId, TimeRange timeRange) {
        return 0L;
    }

    /** Tra cứu trợ giá Flash Sale bất biến theo tập booking_item_id. */
    default Map<UUID, BigDecimal> findFlashSaleSubsidiesByBookingItemIds(
            Collection<UUID> bookingItemIds) {
        return Map.of();
    }

    /** Tra cứu tập master_order_id áp dụng voucher bồi hoàn lỗi Vendor hoặc voucher thay thế. */
    default Set<UUID> findCompensationOrReplacementMasterOrderIds(
            Collection<UUID> masterOrderIds) {
        return Set.of();
    }
}
