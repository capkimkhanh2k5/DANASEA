package com.danasea.backend.modules.order.domain.services;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.order.domain.models.DiscountCode;
import com.danasea.backend.modules.order.domain.models.DiscountScope;
import com.danasea.backend.modules.order.domain.models.DiscountSponsorType;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.domain.services.DiscountAllocationEngine.AllocationResult;
import com.danasea.backend.modules.order.domain.services.DiscountAllocationEngine.CandidateItem;
import com.danasea.backend.modules.order.domain.services.DiscountAllocationEngine.ItemAllocation;

@DisplayName("DiscountAllocationEngine Tests")
class DiscountAllocationEngineTest {

    private DiscountAllocationEngine engine;

    @BeforeEach
    void setUp() {
        engine = new DiscountAllocationEngine();
    }

    @Nested
    @DisplayName("Largest Remainder (Hare-Niemeyer) Algorithm Tests")
    class LargestRemainderTests {

        @Test
        @DisplayName("Phân bổ pro-rata chính xác với phần dư lớn nhất (Ví dụ 100k trên 100k + 200k)")
        void testProRataLargestRemainderAllocation() {
            UUID v1 = UUID.randomUUID();
            UUID v2 = UUID.randomUUID();
            UUID v3 = UUID.randomUUID();

            CandidateItem itemA = new CandidateItem(UUID.randomUUID(), v1, UUID.randomUUID(), new BigDecimal("100000.00"), new BigDecimal("0.10"));
            CandidateItem itemB = new CandidateItem(UUID.randomUUID(), v2, UUID.randomUUID(), new BigDecimal("200000.00"), new BigDecimal("0.10"));

            DiscountCode code = new DiscountCode();
            code.setId(UUID.randomUUID());
            code.setCode("DANASEA100K");
            code.setScope(DiscountScope.PLATFORM);
            code.setSponsorType(DiscountSponsorType.PLATFORM);
            code.setDiscountType(DiscountType.FIXED);
            code.setDiscountValue(new BigDecimal("100000.00"));
            code.setIsActive(true);

            AllocationResult result = engine.evaluateAndAllocate(code, List.of(itemA, itemB), OffsetDateTime.now(), 0);

            assertThat(result.valid()).isTrue();
            assertThat(result.totalDiscountAmount()).isEqualByComparingTo("100000.00");
            assertThat(result.finalPayableAmount()).isEqualByComparingTo("200000.00");

            ItemAllocation allocA = result.itemAllocations().stream().filter(a -> a.itemId().equals(itemA.itemId())).findFirst().orElseThrow();
            ItemAllocation allocB = result.itemAllocations().stream().filter(a -> a.itemId().equals(itemB.itemId())).findFirst().orElseThrow();

            // Whole-VND Hare-Niemeyer:
            // 100,000 * 100k/300k = 33,333.333... -> floor 33,333, remainder 0.333...
            // 100,000 * 200k/300k = 66,666.666... -> floor 66,666, remainder 0.666...
            // B has largest remainder, so B gets +1 VND
            assertThat(allocA.totalDiscountAmount()).isEqualByComparingTo("33333.00");
            assertThat(allocB.totalDiscountAmount()).isEqualByComparingTo("66667.00");
            assertThat(allocA.totalDiscountAmount().add(allocB.totalDiscountAmount())).isEqualByComparingTo("100000.00");

            // Sàn tài trợ: cơ sở hoa hồng giữ nguyên giá gốc, vendor nhận đủ payout
            assertThat(allocA.platformDiscountAmount()).isEqualByComparingTo("33333.00");
            assertThat(allocA.vendorDiscountAmount()).isEqualByComparingTo("0.00");
            assertThat(allocA.commissionBasisAmount()).isEqualByComparingTo("100000.00");
            assertThat(allocA.commissionAmount()).isEqualByComparingTo("10000.00");
            assertThat(allocA.vendorPayoutAmount()).isEqualByComparingTo("90000.00");
            assertThat(allocA.finalSubtotal()).isEqualByComparingTo("66667.00");
            assertThat(allocB.finalSubtotal()).isEqualByComparingTo("133333.00");
        }

        @Test
        @DisplayName("Voucher do Vendor tài trợ: cơ sở hoa hồng giảm tương ứng với giảm giá")
        void testVendorSponsoredVoucher() {
            UUID v1 = UUID.randomUUID();

            CandidateItem item = new CandidateItem(UUID.randomUUID(), v1, UUID.randomUUID(), new BigDecimal("1000000.00"), new BigDecimal("0.10"));

            DiscountCode code = new DiscountCode();
            code.setId(UUID.randomUUID());
            code.setCode("VENDOR100");
            code.setScope(DiscountScope.VENDOR);
            code.setVendorId(v1);
            code.setSponsorType(DiscountSponsorType.VENDOR);
            code.setDiscountType(DiscountType.FIXED);
            code.setDiscountValue(new BigDecimal("100000.00"));
            code.setIsActive(true);

            AllocationResult result = engine.evaluateAndAllocate(code, List.of(item), OffsetDateTime.now(), 0);

            assertThat(result.valid()).isTrue();
            assertThat(result.totalDiscountAmount()).isEqualByComparingTo("100000.00");
            assertThat(result.finalPayableAmount()).isEqualByComparingTo("900000.00");

            ItemAllocation alloc = result.itemAllocations().get(0);
            assertThat(alloc.vendorDiscountAmount()).isEqualByComparingTo("100000.00");
            assertThat(alloc.platformDiscountAmount()).isEqualByComparingTo("0.00");
            // Cơ sở hoa hồng = 1,000,000 - 100,000 = 900,000
            assertThat(alloc.commissionBasisAmount()).isEqualByComparingTo("900000.00");
            // Hoa hồng = 900,000 * 10% = 90,000
            assertThat(alloc.commissionAmount()).isEqualByComparingTo("90000.00");
            // Vendor nhận = 900,000 - 90,000 = 810,000
            assertThat(alloc.vendorPayoutAmount()).isEqualByComparingTo("810000.00");
        }

        @Test
        @DisplayName("Voucher phần trăm có Max Discount Cap")
        void testPercentageVoucherWithMaxCap() {
            UUID v1 = UUID.randomUUID();
            CandidateItem item = new CandidateItem(UUID.randomUUID(), v1, UUID.randomUUID(), new BigDecimal("1000000.00"), new BigDecimal("0.10"));

            DiscountCode code = new DiscountCode();
            code.setId(UUID.randomUUID());
            code.setCode("SALE20");
            code.setScope(DiscountScope.PLATFORM);
            code.setSponsorType(DiscountSponsorType.PLATFORM);
            code.setDiscountType(DiscountType.PERCENTAGE);
            code.setDiscountValue(new BigDecimal("20.00")); // 20% của 1,000,000 = 200,000
            code.setMaxDiscountAmount(new BigDecimal("50000.00")); // Nhưng cap tối đa 50,000
            code.setIsActive(true);

            AllocationResult result = engine.evaluateAndAllocate(code, List.of(item), OffsetDateTime.now(), 0);

            assertThat(result.valid()).isTrue();
            assertThat(result.totalDiscountAmount()).isEqualByComparingTo("50000.00");
            assertThat(result.finalPayableAmount()).isEqualByComparingTo("950000.00");
        }

        @Test
        @DisplayName("Đồng bộ công thức K2 (5A) ngay trong engine cho item đang hưởng Flash Sale")
        void testFlashSaleK2CommissionSyncInEngine() {
            UUID v1 = UUID.randomUUID();
            CandidateItem flashItem = new CandidateItem(
                    UUID.randomUUID(),
                    v1,
                    UUID.randomUUID(),
                    new BigDecimal("600000.00"),
                    new BigDecimal("0.10"),
                    null,
                    true,
                    new BigDecimal("650000.00"),
                    new BigDecimal("65000.00"),
                    new BigDecimal("585000.00")
            );

            DiscountCode vendorVoucher = new DiscountCode();
            vendorVoucher.setId(UUID.randomUUID());
            vendorVoucher.setCode("SHOP150K");
            vendorVoucher.setScope(DiscountScope.VENDOR);
            vendorVoucher.setSponsorType(DiscountSponsorType.VENDOR);
            vendorVoucher.setVendorId(v1);
            vendorVoucher.setDiscountType(DiscountType.FIXED);
            vendorVoucher.setDiscountValue(new BigDecimal("150000.00"));
            vendorVoucher.setIsActive(true);

            AllocationResult result = engine.evaluateAndAllocate(vendorVoucher, List.of(flashItem), OffsetDateTime.now(), 0);
            assertThat(result.valid()).isTrue();
            ItemAllocation alloc = result.itemAllocations().get(0);
            assertThat(alloc.vendorDiscountAmount()).isEqualByComparingTo("150000.00");
            assertThat(alloc.commissionBasisAmount()).isEqualByComparingTo("650000.00");
            assertThat(alloc.commissionAmount()).isEqualByComparingTo("65000.00");
            assertThat(alloc.vendorPayoutAmount()).isEqualByComparingTo("435000.00");
            assertThat(alloc.finalSubtotal()).isEqualByComparingTo("450000.00");
        }

        @Test
        @DisplayName("Phân bổ Hare-Niemeyer bước 1 VNĐ nguyên (3 item đều nhau chia 100đ) và làm tròn % sang 1 VNĐ nguyên")
        void testWholeVndRoundingAcrossSplitAndPercentage() {
            UUID v = UUID.randomUUID();
            UUID svc = UUID.randomUUID();
            List<CandidateItem> threeEqual = List.of(
                    new CandidateItem(UUID.randomUUID(), v, svc, new BigDecimal("100000.00"), new BigDecimal("0.10"), null),
                    new CandidateItem(UUID.randomUUID(), v, svc, new BigDecimal("100000.00"), new BigDecimal("0.10"), null),
                    new CandidateItem(UUID.randomUUID(), v, svc, new BigDecimal("100000.00"), new BigDecimal("0.10"), null)
            );
            DiscountCode hundredFixed = new DiscountCode();
            hundredFixed.setId(UUID.randomUUID());
            hundredFixed.setCode("SPLIT100");
            hundredFixed.setScope(DiscountScope.PLATFORM);
            hundredFixed.setSponsorType(DiscountSponsorType.PLATFORM);
            hundredFixed.setDiscountType(DiscountType.FIXED);
            hundredFixed.setDiscountValue(new BigDecimal("100.00"));
            hundredFixed.setIsActive(true);

            AllocationResult splitResult = engine.evaluateAndAllocate(hundredFixed, threeEqual, OffsetDateTime.now(), 0);
            assertThat(splitResult.valid()).isTrue();
            assertThat(splitResult.totalDiscountAmount()).isEqualByComparingTo("100.00");
            assertThat(splitResult.itemAllocations())
                    .extracting(a -> a.totalDiscountAmount().toPlainString())
                    .containsExactly("34.00", "33.00", "33.00");

            CandidateItem oddPrice = new CandidateItem(
                    UUID.randomUUID(), v, svc, new BigDecimal("123450.00"), new BigDecimal("0.10"), null);
            DiscountCode pct7 = new DiscountCode();
            pct7.setId(UUID.randomUUID());
            pct7.setCode("PCT7");
            pct7.setScope(DiscountScope.PLATFORM);
            pct7.setSponsorType(DiscountSponsorType.PLATFORM);
            pct7.setDiscountType(DiscountType.PERCENTAGE);
            pct7.setDiscountValue(new BigDecimal("7"));
            pct7.setIsActive(true);

            AllocationResult pctResult = engine.evaluateAndAllocate(pct7, List.of(oddPrice), OffsetDateTime.now(), 0);
            assertThat(pctResult.valid()).isTrue();
            // 7% of 123,450 = 8,641.50 -> payable = 114,808.50 rounded CEILING to 114,809.00 so discount never exceeds cap -> 8,641.00
            assertThat(pctResult.totalDiscountAmount()).isEqualByComparingTo("8641.00");
            assertThat(pctResult.finalPayableAmount()).isEqualByComparingTo("114809.00");
        }
    }

    @Nested
    @DisplayName("Validation & Ineligibility Tests")
    class ValidationTests {

        @Test
        @DisplayName("Mã chưa đến ngày hoặc đã hết hạn")
        void testValidityDates() {
            DiscountCode code = new DiscountCode();
            code.setCode("EXPIRED");
            code.setValidTo(OffsetDateTime.now().minusDays(1));
            code.setIsActive(true);

            AllocationResult result = engine.evaluateAndAllocate(code, List.of(), OffsetDateTime.now(), 0);
            assertThat(result.valid()).isFalse();
            assertThat(result.errorCode()).isEqualTo("DISCOUNT_EXPIRED");
        }

        @Test
        @DisplayName("Vượt quá lượt dùng toàn hệ thống (Quota Exceeded)")
        void testMaxUsesExceeded() {
            DiscountCode code = new DiscountCode();
            code.setCode("QUOTAFULL");
            code.setMaxUses(10);
            code.setUsedCount(10);
            code.setIsActive(true);

            AllocationResult result = engine.evaluateAndAllocate(code, List.of(), OffsetDateTime.now(), 0);
            assertThat(result.valid()).isFalse();
            assertThat(result.errorCode()).isEqualTo("DISCOUNT_QUOTA_EXCEEDED");
        }

        @Test
        @DisplayName("Vượt quá giới hạn của người dùng (Per User Limit)")
        void testUserLimitExceeded() {
            DiscountCode code = new DiscountCode();
            code.setCode("USERLIMIT");
            code.setMaxUsesPerUser(1);
            code.setIsActive(true);

            AllocationResult result = engine.evaluateAndAllocate(code, List.of(), OffsetDateTime.now(), 1);
            assertThat(result.valid()).isFalse();
            assertThat(result.errorCode()).isEqualTo("DISCOUNT_USER_LIMIT_EXCEEDED");
        }

        @Test
        @DisplayName("Đơn hàng chưa đạt giá trị tối thiểu (Min Order Amount)")
        void testMinOrderAmount() {
            UUID v1 = UUID.randomUUID();
            CandidateItem item = new CandidateItem(UUID.randomUUID(), v1, UUID.randomUUID(), new BigDecimal("150000.00"), new BigDecimal("0.10"));

            DiscountCode code = new DiscountCode();
            code.setCode("MIN300K");
            code.setMinOrderAmount(new BigDecimal("300000.00"));
            code.setDiscountType(DiscountType.FIXED);
            code.setDiscountValue(new BigDecimal("50000.00"));
            code.setIsActive(true);

            AllocationResult result = engine.evaluateAndAllocate(code, List.of(item), OffsetDateTime.now(), 0);
            assertThat(result.valid()).isFalse();
            assertThat(result.errorCode()).isEqualTo("DISCOUNT_MIN_AMOUNT_NOT_MET");
        }

        @Test
        @DisplayName("Phạm vi Vendor khác với vendor trong đơn hàng")
        void testVendorScopeMismatch() {
            UUID v1 = UUID.randomUUID();
            UUID v2 = UUID.randomUUID();
            CandidateItem item = new CandidateItem(UUID.randomUUID(), v1, UUID.randomUUID(), new BigDecimal("200000.00"), new BigDecimal("0.10"));

            DiscountCode code = new DiscountCode();
            code.setCode("VENDOR2ONLY");
            code.setScope(DiscountScope.VENDOR);
            code.setVendorId(v2); // Vendor khác
            code.setDiscountType(DiscountType.FIXED);
            code.setDiscountValue(new BigDecimal("50000.00"));
            code.setIsActive(true);

            AllocationResult result = engine.evaluateAndAllocate(code, List.of(item), OffsetDateTime.now(), 0);
            assertThat(result.valid()).isFalse();
            assertThat(result.errorCode()).isEqualTo("DISCOUNT_SCOPE_MISMATCH");
        }

        @Test
        @DisplayName("Mã toàn sàn theo Danh mục chỉ giảm các dịch vụ thuộc đúng danh mục và tính minOrderAmount trên phần hợp lệ")
        void testPlatformCategoryScopeMixedCartAndMinAmount() {
            UUID v1 = UUID.randomUUID();
            UUID v2 = UUID.randomUUID();
            UUID catAir = UUID.randomUUID();
            UUID catSea = UUID.randomUUID();

            CandidateItem airItem = new CandidateItem(UUID.randomUUID(), v1, UUID.randomUUID(), new BigDecimal("500000.00"), new BigDecimal("0.15"), catAir);
            CandidateItem seaItem = new CandidateItem(UUID.randomUUID(), v2, UUID.randomUUID(), new BigDecimal("400000.00"), new BigDecimal("0.15"), catSea);

            DiscountCode catPromo = new DiscountCode();
            catPromo.setCode("BAYHE20");
            catPromo.setScope(DiscountScope.PLATFORM);
            catPromo.setSponsorType(DiscountSponsorType.PLATFORM);
            catPromo.setCategoryId(catAir);
            catPromo.setDiscountType(DiscountType.PERCENTAGE);
            catPromo.setDiscountValue(new BigDecimal("20.00"));
            catPromo.setMaxDiscountAmount(new BigDecimal("150000.00"));
            catPromo.setMinOrderAmount(new BigDecimal("300000.00"));
            catPromo.setIsActive(true);

            AllocationResult mixedResult = engine.evaluateAndAllocate(catPromo, List.of(airItem, seaItem), OffsetDateTime.now(), 0);
            assertThat(mixedResult.valid()).isTrue();
            assertThat(mixedResult.totalEligibleAmount()).isEqualByComparingTo("500000.00");
            assertThat(mixedResult.totalDiscountAmount()).isEqualByComparingTo("100000.00");
            assertThat(mixedResult.finalPayableAmount()).isEqualByComparingTo("800000.00");

            ItemAllocation airAlloc = mixedResult.itemAllocations().stream().filter(a -> a.itemId().equals(airItem.itemId())).findFirst().orElseThrow();
            ItemAllocation seaAlloc = mixedResult.itemAllocations().stream().filter(a -> a.itemId().equals(seaItem.itemId())).findFirst().orElseThrow();
            assertThat(airAlloc.eligible()).isTrue();
            assertThat(airAlloc.platformDiscountAmount()).isEqualByComparingTo("100000.00");
            assertThat(seaAlloc.eligible()).isFalse();
            assertThat(seaAlloc.totalDiscountAmount()).isEqualByComparingTo("0.00");

            // Giỏ chỉ có dịch vụ khác danh mục -> DISCOUNT_SCOPE_MISMATCH
            AllocationResult mismatch = engine.evaluateAndAllocate(catPromo, List.of(seaItem), OffsetDateTime.now(), 0);
            assertThat(mismatch.valid()).isFalse();
            assertThat(mismatch.errorCode()).isEqualTo("DISCOUNT_SCOPE_MISMATCH");

            // Đạt tổng giỏ hàng 700k nhưng phần hợp lệ theo danh mục (200k) < minOrderAmount (300k) -> DISCOUNT_MIN_AMOUNT_NOT_MET
            CandidateItem smallAirItem = new CandidateItem(UUID.randomUUID(), v1, UUID.randomUUID(), new BigDecimal("200000.00"), new BigDecimal("0.15"), catAir);
            AllocationResult minAmountBlocked = engine.evaluateAndAllocate(catPromo, List.of(smallAirItem, seaItem), OffsetDateTime.now(), 0);
            assertThat(minAmountBlocked.valid()).isFalse();
            assertThat(minAmountBlocked.errorCode()).isEqualTo("DISCOUNT_MIN_AMOUNT_NOT_MET");
        }

        @Test
        @DisplayName("Ngân sách voucher: từ chối khi hết hoặc không đủ cho đơn, chấp nhận khi vừa khít trần")
        void testBudgetCapBoundaryAndExhaustion() {
            UUID v1 = UUID.randomUUID();
            CandidateItem item = new CandidateItem(
                    UUID.randomUUID(), v1, UUID.randomUUID(), new BigDecimal("500000.00"), new BigDecimal("0.10"));

            // 1. Đã hết sạch ngân sách trước khi đánh giá -> DISCOUNT_BUDGET_EXHAUSTED
            DiscountCode depleted = new DiscountCode();
            depleted.setCode("DEPLETED");
            depleted.setScope(DiscountScope.PLATFORM);
            depleted.setSponsorType(DiscountSponsorType.PLATFORM);
            depleted.setDiscountType(DiscountType.FIXED);
            depleted.setDiscountValue(new BigDecimal("50000.00"));
            depleted.setTotalBudget(new BigDecimal("100000.00"));
            depleted.setSpentBudget(new BigDecimal("60000.00")); // còn 40k < 50k
            depleted.setIsActive(true);

            AllocationResult depletedResult = engine.evaluateAndAllocate(depleted, List.of(item), OffsetDateTime.now(), 0);
            assertThat(depletedResult.valid()).isFalse();
            assertThat(depletedResult.errorCode()).isEqualTo("DISCOUNT_BUDGET_EXHAUSTED");

            // 2. Mã phần trăm còn 40k nhưng đơn tính ra 50k -> DISCOUNT_BUDGET_EXHAUSTED
            DiscountCode pctInsufficient = new DiscountCode();
            pctInsufficient.setCode("PCT10");
            pctInsufficient.setScope(DiscountScope.PLATFORM);
            pctInsufficient.setSponsorType(DiscountSponsorType.PLATFORM);
            pctInsufficient.setDiscountType(DiscountType.PERCENTAGE);
            pctInsufficient.setDiscountValue(new BigDecimal("10.00"));
            pctInsufficient.setTotalBudget(new BigDecimal("100000.00"));
            pctInsufficient.setSpentBudget(new BigDecimal("60000.00")); // còn 40k, đơn giảm 50k
            pctInsufficient.setIsActive(true);

            AllocationResult insufficientResult = engine.evaluateAndAllocate(pctInsufficient, List.of(item), OffsetDateTime.now(), 0);
            assertThat(insufficientResult.valid()).isFalse();
            assertThat(insufficientResult.errorCode()).isEqualTo("DISCOUNT_BUDGET_EXHAUSTED");

            // 3. Biên vừa khít: còn đúng 50k và đơn giảm 50k -> thành công
            pctInsufficient.setSpentBudget(new BigDecimal("50000.00"));
            AllocationResult exactFit = engine.evaluateAndAllocate(pctInsufficient, List.of(item), OffsetDateTime.now(), 0);
            assertThat(exactFit.valid()).isTrue();
            assertThat(exactFit.totalDiscountAmount()).isEqualByComparingTo("50000.00");
            assertThat(exactFit.finalPayableAmount()).isEqualByComparingTo("450000.00");
        }
    }
}
