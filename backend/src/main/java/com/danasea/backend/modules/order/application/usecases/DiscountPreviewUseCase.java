package com.danasea.backend.modules.order.application.usecases;

import com.danasea.backend.modules.booking.domain.ports.FlashSaleBookingPort;
import com.danasea.backend.modules.flashsale.domain.FlashSaleException;
import com.danasea.backend.modules.order.domain.exceptions.OrderNotFoundException;
import com.danasea.backend.modules.order.domain.exceptions.UnauthorizedOrderAccessException;
import com.danasea.backend.modules.order.domain.models.DiscountCode;
import com.danasea.backend.modules.order.domain.ports.BookingLookupPort;
import com.danasea.backend.modules.order.domain.ports.BookingOrderView;
import com.danasea.backend.modules.order.domain.ports.CommissionPolicyPort;
import com.danasea.backend.modules.order.domain.services.DiscountAllocationEngine;
import com.danasea.backend.modules.order.domain.services.DiscountAllocationEngine.AllocationResult;
import com.danasea.backend.modules.order.domain.services.DiscountAllocationEngine.CandidateItem;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.mappers.DiscountCodeMapper;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountCodeRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountRedemptionRepository;
import com.danasea.backend.modules.order.presentation.dtos.DiscountPreviewRequest;
import com.danasea.backend.modules.order.presentation.dtos.DiscountPreviewResponse;
import com.danasea.backend.modules.order.presentation.dtos.ItemDiscountPreviewResponse;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.shared.i18n.LocalizedMessageService;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service
public class DiscountPreviewUseCase {
    private FlashSaleBookingPort flashSale;
    @Autowired
    public void setFlashSale(FlashSaleBookingPort flashSale) { this.flashSale=flashSale; }

    private JpaServiceRepository serviceRepository;
    @Autowired(required = false)
    public void setServiceRepository(JpaServiceRepository serviceRepository) {
        this.serviceRepository = serviceRepository;
    }

    private final BookingLookupPort bookingLookupPort;
    private LocalizedMessageService messages = LocalizedMessageService.standalone();

    @Autowired
    void setMessages(LocalizedMessageService messages) {
        this.messages = messages;
    }
    private final JpaDiscountCodeRepository discountCodeRepository;
    private final JpaDiscountRedemptionRepository discountRedemptionRepository;
    private final CommissionPolicyPort commissionPolicyPort;
    private final DiscountAllocationEngine discountAllocationEngine;
    private final DiscountCodeMapper discountCodeMapper;

    public DiscountPreviewUseCase(
            BookingLookupPort bookingLookupPort,
            JpaDiscountCodeRepository discountCodeRepository,
            JpaDiscountRedemptionRepository discountRedemptionRepository,
            CommissionPolicyPort commissionPolicyPort,
            DiscountAllocationEngine discountAllocationEngine,
            DiscountCodeMapper discountCodeMapper
    ) {
        this.bookingLookupPort = bookingLookupPort;
        this.discountCodeRepository = discountCodeRepository;
        this.discountRedemptionRepository = discountRedemptionRepository;
        this.commissionPolicyPort = commissionPolicyPort;
        this.discountAllocationEngine = discountAllocationEngine;
        this.discountCodeMapper = discountCodeMapper;
    }

    @Transactional(readOnly = true)
    public DiscountPreviewResponse execute(UUID customerId, DiscountPreviewRequest request) {
        if (customerId == null) {
            throw new IllegalArgumentException("Customer ID is required.");
        }
        if (request == null || request.bookingId() == null) {
            throw new IllegalArgumentException("Booking ID is required.");
        }
        if (request.code() == null || request.code().isBlank()) {
            return DiscountPreviewResponse.invalid("EMPTY_CODE", messages.get("error.empty_code"), "");
        }

        // 1. Kiểm tra Booking
        BookingOrderView booking = bookingLookupPort.findBookingForOrder(request.bookingId())
                .orElseThrow(() -> new OrderNotFoundException("Booking not found with id: " + request.bookingId()));

        if (!booking.customerId().equals(customerId)) {
            throw new UnauthorizedOrderAccessException(request.bookingId(), customerId);
        }

        if (!"HOLD".equalsIgnoreCase(booking.status())
                || (booking.holdExpiresAt() != null && !booking.holdExpiresAt().isAfter(OffsetDateTime.now()))) {
            return DiscountPreviewResponse.invalid("BOOKING_NOT_ELIGIBLE_FOR_ORDER",
                    messages.get("error.booking_not_eligible_for_order"), request.code());
        }

        if (booking.items() == null || booking.items().isEmpty()) {
            return DiscountPreviewResponse.invalid("EMPTY_ITEMS", messages.get("error.empty_items"), request.code());
        }

        boolean hasFlashSale = flashSale != null && flashSale.hasAllocation(request.bookingId());

        // 2. Tìm Discount Code
        String cleanCode = request.code().trim().toUpperCase(Locale.ROOT);
        Optional<DiscountCodeJpaEntity> codeOpt = discountCodeRepository.findByCodeIgnoreCase(cleanCode);
        if (codeOpt.isEmpty()) {
            return DiscountPreviewResponse.invalid("DISCOUNT_NOT_FOUND", messages.get("error.discount_not_found"), cleanCode);
        }

        DiscountCodeJpaEntity codeEntity = codeOpt.get();
        DiscountCode discountCode = discountCodeMapper.toDomain(codeEntity);

        // 3. Đếm số lần user đã sử dụng mã này
        long userUsageCount = discountRedemptionRepository.countByDiscountCodeIdAndCustomerId(codeEntity.getId(), customerId);

        // 4. Chuẩn bị danh sách CandidateItem
        List<CandidateItem> candidateItems = new ArrayList<>();
        Map<UUID, UUID> serviceCategoryCache = new HashMap<>();
        BigDecimal flashSaleDiscountTotal = BigDecimal.ZERO;
        for (BookingOrderView.BookingItemOrderView item : booking.items()) {
            var promotion = flashSale != null ? flashSale.snapshot(item.bookingItemId()).orElse(null) : null;
            BigDecimal rate = promotion != null
                    ? promotion.commissionRate()
                    : (commissionPolicyPort != null ? commissionPolicyPort.resolveCommissionRate(item.vendorId(), item.serviceId(), null) : null);
            if (rate == null && promotion == null && commissionPolicyPort != null) {
                rate = commissionPolicyPort.getCommissionRate(item.vendorId());
            }
            if (rate == null) {
                throw new FlashSaleException("COMMISSION_POLICY_MISSING");
            }
            UUID categoryId = null;
            if (serviceRepository != null && item.serviceId() != null) {
                if (serviceCategoryCache.containsKey(item.serviceId())) {
                    categoryId = serviceCategoryCache.get(item.serviceId());
                } else {
                    categoryId = serviceRepository.findById(item.serviceId())
                            .map(ServiceJpaEntity::getCategoryId)
                            .orElse(null);
                    serviceCategoryCache.put(item.serviceId(), categoryId);
                }
            }
            BigDecimal subtotal = item.price().multiply(BigDecimal.valueOf(item.quantity()));
            if (promotion != null && promotion.subsidyAmount() != null) {
                flashSaleDiscountTotal = flashSaleDiscountTotal.add(promotion.subsidyAmount());
            }
            candidateItems.add(new CandidateItem(
                    item.bookingItemId(),
                    item.vendorId(),
                    item.serviceId(),
                    subtotal,
                    rate,
                    categoryId,
                    promotion != null,
                    promotion != null ? promotion.originalAmount() : null,
                    promotion != null ? promotion.commissionAmount() : null,
                    promotion != null ? promotion.vendorReceivable() : null
            ));
        }

        // 5. Phân bổ giảm giá qua Allocation Engine
        AllocationResult result = discountAllocationEngine.evaluateAndAllocate(
                discountCode,
                candidateItems,
                OffsetDateTime.now(),
                userUsageCount,
                customerId
        );

        if (!result.valid()) {
            return DiscountPreviewResponse.invalid(result.errorCode(),
                    messages.get("error." + result.errorCode().toLowerCase(Locale.ROOT)), cleanCode);
        }

        if (result.finalPayableAmount().signum() <= 0) {
            return DiscountPreviewResponse.invalid("DISCOUNT_ZERO_PAYABLE_UNSUPPORTED",
                    messages.get("error.discount_zero_payable_unsupported"), cleanCode);
        }

        // 5.1. Rào chắn K2 cho các item đang hưởng Flash Sale: đảm bảo vendorPayout >= 0 và itemFinal > 0
        if (hasFlashSale) {
            for (var alloc : result.itemAllocations()) {
                if (!alloc.eligible()) continue;
                var promotion = flashSale.snapshot(alloc.itemId()).orElse(null);
                if (promotion == null) continue;
                BigDecimal stackedVendorPayout = promotion.vendorReceivable().subtract(alloc.vendorDiscountAmount());
                if (stackedVendorPayout.signum() <= 0) {
                    return DiscountPreviewResponse.invalid(
                            "DISCOUNT_EXCEEDS_VENDOR_RECEIVABLE",
                            messages.get("error.discount_exceeds_vendor_receivable"),
                            cleanCode
                    );
                }
                BigDecimal stackedItemPayable = promotion.customerPayable()
                        .subtract(alloc.vendorDiscountAmount())
                        .subtract(alloc.platformDiscountAmount());
                if (stackedItemPayable.signum() <= 0) {
                    return DiscountPreviewResponse.invalid(
                            "DISCOUNT_ZERO_PAYABLE_UNSUPPORTED",
                            messages.get("error.discount_zero_payable_unsupported"),
                            cleanCode
                    );
                }
            }
        }

        List<ItemDiscountPreviewResponse> itemBreakdown = result.itemAllocations().stream()
                .map(alloc -> new ItemDiscountPreviewResponse(
                        alloc.itemId(),
                        alloc.vendorId(),
                        alloc.serviceId(),
                        alloc.originalSubtotal(),
                        alloc.eligible(),
                        alloc.vendorDiscountAmount(),
                        alloc.platformDiscountAmount(),
                        alloc.totalDiscountAmount(),
                        alloc.finalSubtotal()
                ))
                .toList();

        BigDecimal originalTotal = candidateItems.stream()
                .map(CandidateItem::subtotalAmount)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal preFlashSaleTotal = originalTotal.add(flashSaleDiscountTotal);
        BigDecimal voucherDiscount = result.totalDiscountAmount();
        BigDecimal combinedDiscount = flashSaleDiscountTotal.add(voucherDiscount);

        return new DiscountPreviewResponse(
                true,
                null,
                messages.get("discount.applied"),
                cleanCode,
                discountCode.getScope(),
                discountCode.getSponsorType(),
                originalTotal,
                result.totalDiscountAmount(),
                result.finalPayableAmount(),
                itemBreakdown,
                preFlashSaleTotal,
                flashSaleDiscountTotal,
                voucherDiscount,
                combinedDiscount
        );
    }
}
