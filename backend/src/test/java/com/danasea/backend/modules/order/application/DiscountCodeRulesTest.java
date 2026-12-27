package com.danasea.backend.modules.order.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;
import java.util.stream.Stream;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import com.danasea.backend.modules.order.domain.exceptions.InvalidDiscountException;
import com.danasea.backend.modules.order.domain.models.DiscountScope;
import com.danasea.backend.modules.order.domain.models.DiscountSponsorType;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import com.danasea.backend.modules.order.presentation.dtos.UpdateDiscountCodeRequest;

class DiscountCodeRulesTest {

    @Test
    @DisplayName("applyUpdates leaves fields unchanged when request fields and clear flags are null or false")
    void applyUpdatesLeavesFieldsUnchangedWhenEmpty() {
        OffsetDateTime from = OffsetDateTime.now();
        OffsetDateTime to = from.plusDays(5);
        DiscountCodeJpaEntity entity = validPlatformEntity();
        entity.setMinOrderAmount(new BigDecimal("100000.00"));
        entity.setMaxDiscountAmount(new BigDecimal("50000.00"));
        entity.setMaxUses(20);
        entity.setUsedCount(5);
        entity.setMaxUsesPerUser(2);
        entity.setValidFrom(from);
        entity.setValidTo(to);
        entity.setIsActive(true);

        UpdateDiscountCodeRequest noop = new UpdateDiscountCodeRequest(
                null, null, null, null, null, null, null, null, false, false, false
        );

        DiscountCodeRules.applyUpdates(entity, noop);

        assertThat(entity.getDiscountValue()).isEqualByComparingTo("50000.00");
        assertThat(entity.getMinOrderAmount()).isEqualByComparingTo("100000.00");
        assertThat(entity.getMaxDiscountAmount()).isEqualByComparingTo("50000.00");
        assertThat(entity.getMaxUses()).isEqualTo(20);
        assertThat(entity.getMaxUsesPerUser()).isEqualTo(2);
        assertThat(entity.getValidFrom()).isEqualTo(from);
        assertThat(entity.getValidTo()).isEqualTo(to);
        assertThat(entity.getIsActive()).isTrue();
    }

    @Test
    @DisplayName("applyUpdates clears optional fields only when new values are null and clear flags are true")
    void applyUpdatesClearsOrOverridesOptionalFields() {
        DiscountCodeJpaEntity entity = validPlatformEntity();
        entity.setMinOrderAmount(new BigDecimal("100000.00"));
        entity.setMaxDiscountAmount(new BigDecimal("50000.00"));
        entity.setMaxUsesPerUser(3);

        UpdateDiscountCodeRequest clearReq = new UpdateDiscountCodeRequest(
                null, null, null, null, null, null, null, null, true, true, true
        );
        DiscountCodeRules.applyUpdates(entity, clearReq);

        assertThat(entity.getMinOrderAmount()).isNull();
        assertThat(entity.getMaxDiscountAmount()).isNull();
        assertThat(entity.getMaxUsesPerUser()).isNull();

        UpdateDiscountCodeRequest overrideReq = new UpdateDiscountCodeRequest(
                new BigDecimal("75000.00"),
                new BigDecimal("200000.00"),
                new BigDecimal("80000.00"),
                50,
                4,
                OffsetDateTime.now(),
                OffsetDateTime.now().plusDays(10),
                false,
                true,
                true,
                true
        );
        DiscountCodeRules.applyUpdates(entity, overrideReq);

        assertThat(entity.getDiscountValue()).isEqualByComparingTo("75000.00");
        assertThat(entity.getMinOrderAmount()).isEqualByComparingTo("200000.00");
        assertThat(entity.getMaxDiscountAmount()).isEqualByComparingTo("80000.00");
        assertThat(entity.getMaxUses()).isEqualTo(50);
        assertThat(entity.getMaxUsesPerUser()).isEqualTo(4);
        assertThat(entity.getIsActive()).isFalse();
    }

    @Test
    @DisplayName("applyUpdates checks maxUses against usedCount when usedCount is present or null")
    void applyUpdatesValidatesMaxUsesAgainstUsedCount() {
        DiscountCodeJpaEntity withNullUsed = validPlatformEntity();
        withNullUsed.setUsedCount(null);
        DiscountCodeRules.applyUpdates(withNullUsed,
                new UpdateDiscountCodeRequest(null, null, null, 1, null, null, null, null));
        assertThat(withNullUsed.getMaxUses()).isEqualTo(1);

        DiscountCodeJpaEntity withUsed = validPlatformEntity();
        withUsed.setUsedCount(4);
        UpdateDiscountCodeRequest lowerReq = new UpdateDiscountCodeRequest(
                null, null, null, 3, null, null, null, null);
        assertThatThrownBy(() -> DiscountCodeRules.applyUpdates(withUsed, lowerReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "MAX_USES_LESS_THAN_USED");

        DiscountCodeRules.applyUpdates(withUsed,
                new UpdateDiscountCodeRequest(null, null, null, 4, null, null, null, null));
        assertThat(withUsed.getMaxUses()).isEqualTo(4);
    }

    @Test
    @DisplayName("validate accepts valid platform, category, service, vendor, date boundary, and replacement configurations")
    void validateAcceptsValidConfigurations() {
        OffsetDateTime now = OffsetDateTime.now();

        DiscountCodeJpaEntity platformWithCategory = validPlatformEntity();
        platformWithCategory.setCategoryId(UUID.randomUUID());
        platformWithCategory.setDiscountType(DiscountType.PERCENTAGE);
        platformWithCategory.setDiscountValue(new BigDecimal("15.00"));
        platformWithCategory.setMinOrderAmount(BigDecimal.ZERO);
        platformWithCategory.setMaxDiscountAmount(new BigDecimal("100000.00"));
        platformWithCategory.setValidFrom(now);
        DiscountCodeRules.validate(platformWithCategory);

        DiscountCodeJpaEntity platformWithServiceAndEndOnly = validPlatformEntity();
        platformWithServiceAndEndOnly.setServiceId(UUID.randomUUID());
        platformWithServiceAndEndOnly.setValidTo(now.plusDays(3));
        DiscountCodeRules.validate(platformWithServiceAndEndOnly);

        DiscountCodeJpaEntity percentage90 = validPlatformEntity();
        percentage90.setDiscountType(DiscountType.PERCENTAGE);
        percentage90.setDiscountValue(new BigDecimal("90.00"));
        percentage90.setMaxDiscountAmount(new BigDecimal("50000.00"));
        percentage90.setValidFrom(now);
        percentage90.setValidTo(now.plusDays(1));
        DiscountCodeRules.validate(percentage90);

        DiscountCodeJpaEntity vendorScoped = new DiscountCodeJpaEntity();
        vendorScoped.setScope(DiscountScope.VENDOR);
        vendorScoped.setSponsorType(DiscountSponsorType.VENDOR);
        vendorScoped.setVendorId(UUID.randomUUID());
        vendorScoped.setServiceId(UUID.randomUUID());
        vendorScoped.setDiscountType(DiscountType.FIXED);
        vendorScoped.setDiscountValue(new BigDecimal("25000.00"));
        vendorScoped.setMinOrderAmount(new BigDecimal("100000.00"));
        DiscountCodeRules.validate(vendorScoped);

        DiscountCodeJpaEntity validReplacement = validReplacementEntity();
        DiscountCodeRules.validate(validReplacement);
    }

    @Test
    @DisplayName("validate enforces commission-aware caps, receivable headroom, and active expiration via ValidationContext")
    void validateEnforcesValidationContextRules() {
        OffsetDateTime now = OffsetDateTime.now();

        DiscountCodeJpaEntity vendorPct = new DiscountCodeJpaEntity();
        vendorPct.setCode("VPCT");
        vendorPct.setScope(DiscountScope.VENDOR);
        vendorPct.setSponsorType(DiscountSponsorType.VENDOR);
        vendorPct.setVendorId(UUID.randomUUID());
        vendorPct.setDiscountType(DiscountType.PERCENTAGE);
        vendorPct.setDiscountValue(new BigDecimal("74"));

        DiscountCodeRules.ValidationContext ctx25 = new DiscountCodeRules.ValidationContext(
                now, false, new BigDecimal("0.25"), null);
        assertThatCode(() -> DiscountCodeRules.validate(vendorPct, ctx25)).doesNotThrowAnyException();

        vendorPct.setDiscountValue(new BigDecimal("75"));
        assertThatThrownBy(() -> DiscountCodeRules.validate(vendorPct, ctx25))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_PERCENTAGE_EXCEEDS_VENDOR_PAYOUT");

        DiscountCodeJpaEntity vendorFixed = new DiscountCodeJpaEntity();
        vendorFixed.setCode("VFIX");
        vendorFixed.setScope(DiscountScope.VENDOR);
        vendorFixed.setSponsorType(DiscountSponsorType.VENDOR);
        vendorFixed.setVendorId(UUID.randomUUID());
        vendorFixed.setDiscountType(DiscountType.FIXED);
        vendorFixed.setDiscountValue(new BigDecimal("80000"));
        vendorFixed.setMinOrderAmount(new BigDecimal("90000"));

        DiscountCodeRules.ValidationContext ctx10 = new DiscountCodeRules.ValidationContext(
                now, false, new BigDecimal("0.10"), new BigDecimal("90000"));
        assertThatCode(() -> DiscountCodeRules.validate(vendorFixed, ctx10)).doesNotThrowAnyException();

        vendorFixed.setMinOrderAmount(new BigDecimal("85000"));
        assertThatThrownBy(() -> DiscountCodeRules.validate(vendorFixed, ctx10))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_FIXED_EXCEEDS_MIN_ORDER");

        vendorFixed.setMinOrderAmount(new BigDecimal("200000"));
        vendorFixed.setDiscountValue(new BigDecimal("81000"));
        assertThatThrownBy(() -> DiscountCodeRules.validate(vendorFixed, ctx10))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_EXCEEDS_VENDOR_RECEIVABLE");

        DiscountCodeJpaEntity pastEnd = validPlatformEntity();
        pastEnd.setValidFrom(now.minusDays(5));
        pastEnd.setValidTo(now.minusMinutes(1));
        assertThatCode(() -> DiscountCodeRules.validate(
                pastEnd, new DiscountCodeRules.ValidationContext(now, false, null, null)))
                .doesNotThrowAnyException();
        assertThatThrownBy(() -> DiscountCodeRules.validate(
                pastEnd, new DiscountCodeRules.ValidationContext(now, true, null, null)))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_EXPIRED_END_DATE");
    }

    @Test
    @DisplayName("applyUpdates and validate enforce totalBudget constraints against spentBudget, fixed value, cap, and precision")
    void budgetRulesEnforceConstraintsAndClearFlag() {
        DiscountCodeJpaEntity entity = validPlatformEntity();
        entity.setTotalBudget(new BigDecimal("500000"));
        entity.setSpentBudget(new BigDecimal("120000"));
        DiscountCodeRules.validate(entity);

        UpdateDiscountCodeRequest belowSpent = new UpdateDiscountCodeRequest(
                null, null, null, null, null, null, null, null, null, null, null,
                new BigDecimal("100000"), null);
        assertThatThrownBy(() -> DiscountCodeRules.applyUpdates(entity, belowSpent))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "TOTAL_BUDGET_LESS_THAN_SPENT");

        UpdateDiscountCodeRequest clearBudget = new UpdateDiscountCodeRequest(
                null, null, null, null, null, null, null, null, null, null, null,
                null, true);
        DiscountCodeRules.applyUpdates(entity, clearBudget);
        assertThat(entity.getTotalBudget()).isNull();

        DiscountCodeJpaEntity zeroBudget = validPlatformEntity();
        zeroBudget.setTotalBudget(BigDecimal.ZERO);
        assertThatThrownBy(() -> DiscountCodeRules.validate(zeroBudget))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");

        DiscountCodeJpaEntity fractionalBudget = validPlatformEntity();
        fractionalBudget.setTotalBudget(new BigDecimal("500000.50"));
        assertThatThrownBy(() -> DiscountCodeRules.validate(fractionalBudget))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_MONEY_PRECISION");

        DiscountCodeJpaEntity belowMinFixed = validPlatformEntity();
        belowMinFixed.setTotalBudget(new BigDecimal("49999"));
        assertThatThrownBy(() -> DiscountCodeRules.validate(belowMinFixed))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_BUDGET_BELOW_MIN_DISCOUNT");

        DiscountCodeJpaEntity pctBelowCap = validPlatformEntity();
        pctBelowCap.setDiscountType(DiscountType.PERCENTAGE);
        pctBelowCap.setDiscountValue(new BigDecimal("20"));
        pctBelowCap.setMinOrderAmount(BigDecimal.ZERO);
        pctBelowCap.setMaxDiscountAmount(new BigDecimal("100000"));
        pctBelowCap.setTotalBudget(new BigDecimal("99000"));
        assertThatThrownBy(() -> DiscountCodeRules.validate(pctBelowCap))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_BUDGET_BELOW_MAX_CAP");
    }

    @ParameterizedTest(name = "validate rejects invalid replacement voucher: {0}")
    @MethodSource("invalidReplacementVouchers")
    @DisplayName("validate enforces all invariants for replacement vouchers")
    void validateRejectsBrokenReplacementVouchers(String caseName, DiscountCodeJpaEntity voucher) {
        assertThatThrownBy(() -> DiscountCodeRules.validate(voucher))
                .as("Replacement invariant should fail for %s", caseName)
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");
    }

    @ParameterizedTest(name = "validate rejects invalid rule: {0} -> {1}")
    @MethodSource("invalidDiscountConfigurations")
    @DisplayName("validate rejects invalid discount configurations with expected error codes")
    void validateRejectsInvalidConfigurations(String caseName, String expectedCode, DiscountCodeJpaEntity entity) {
        assertThatThrownBy(() -> DiscountCodeRules.validate(entity))
                .as("Case %s should fail with %s", caseName, expectedCode)
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", expectedCode);
    }

    private static Stream<Arguments> invalidReplacementVouchers() {
        DiscountCodeJpaEntity noRecipient = validReplacementEntity();
        noRecipient.setRecipientCustomerId(null);

        DiscountCodeJpaEntity nullMaxUses = validReplacementEntity();
        nullMaxUses.setMaxUses(null);

        DiscountCodeJpaEntity wrongMaxUses = validReplacementEntity();
        wrongMaxUses.setMaxUses(2);

        DiscountCodeJpaEntity wrongPerUser = validReplacementEntity();
        wrongPerUser.setMaxUsesPerUser(2);

        DiscountCodeJpaEntity wrongType = validReplacementEntity();
        wrongType.setDiscountType(DiscountType.PERCENTAGE);
        wrongType.setDiscountValue(new BigDecimal("10.00"));

        DiscountCodeJpaEntity wrongScope = validReplacementEntity();
        wrongScope.setScope(DiscountScope.VENDOR);
        wrongScope.setVendorId(UUID.randomUUID());

        DiscountCodeJpaEntity wrongSponsor = validReplacementEntity();
        wrongSponsor.setSponsorType(DiscountSponsorType.VENDOR);

        return Stream.of(
                Arguments.of("missing recipientCustomerId", noRecipient),
                Arguments.of("null maxUses", nullMaxUses),
                Arguments.of("maxUses != 1", wrongMaxUses),
                Arguments.of("maxUsesPerUser != 1", wrongPerUser),
                Arguments.of("discountType != FIXED", wrongType),
                Arguments.of("scope != PLATFORM", wrongScope),
                Arguments.of("sponsorType != PLATFORM", wrongSponsor)
        );
    }

    private static Stream<Arguments> invalidDiscountConfigurations() {
        OffsetDateTime now = OffsetDateTime.now();

        DiscountCodeJpaEntity nullScope = validPlatformEntity();
        nullScope.setScope(null);

        DiscountCodeJpaEntity nullType = validPlatformEntity();
        nullType.setDiscountType(null);

        DiscountCodeJpaEntity nullValue = validPlatformEntity();
        nullValue.setDiscountValue(null);

        DiscountCodeJpaEntity zeroValue = validPlatformEntity();
        zeroValue.setDiscountValue(BigDecimal.ZERO);

        DiscountCodeJpaEntity negativeValue = validPlatformEntity();
        negativeValue.setDiscountValue(new BigDecimal("-5.00"));

        DiscountCodeJpaEntity platformOver90Pct = validPlatformEntity();
        platformOver90Pct.setDiscountType(DiscountType.PERCENTAGE);
        platformOver90Pct.setDiscountValue(new BigDecimal("91.00"));

        DiscountCodeJpaEntity vendorOver80Pct = validPlatformEntity();
        vendorOver80Pct.setScope(DiscountScope.VENDOR);
        vendorOver80Pct.setSponsorType(DiscountSponsorType.VENDOR);
        vendorOver80Pct.setVendorId(UUID.randomUUID());
        vendorOver80Pct.setDiscountType(DiscountType.PERCENTAGE);
        vendorOver80Pct.setDiscountValue(new BigDecimal("81.00"));

        DiscountCodeJpaEntity equalDates = validPlatformEntity();
        equalDates.setValidFrom(now);
        equalDates.setValidTo(now);

        DiscountCodeJpaEntity reversedDates = validPlatformEntity();
        reversedDates.setValidFrom(now);
        reversedDates.setValidTo(now.minusMinutes(1));

        DiscountCodeJpaEntity vendorWithoutId = validPlatformEntity();
        vendorWithoutId.setScope(DiscountScope.VENDOR);
        vendorWithoutId.setSponsorType(DiscountSponsorType.VENDOR);
        vendorWithoutId.setVendorId(null);

        DiscountCodeJpaEntity categoryAndService = validPlatformEntity();
        categoryAndService.setCategoryId(UUID.randomUUID());
        categoryAndService.setServiceId(UUID.randomUUID());

        DiscountCodeJpaEntity vendorWithCategory = validPlatformEntity();
        vendorWithCategory.setScope(DiscountScope.VENDOR);
        vendorWithCategory.setSponsorType(DiscountSponsorType.VENDOR);
        vendorWithCategory.setVendorId(UUID.randomUUID());
        vendorWithCategory.setCategoryId(UUID.randomUUID());

        DiscountCodeJpaEntity platformWithVendorId = validPlatformEntity();
        platformWithVendorId.setVendorId(UUID.randomUUID());

        DiscountCodeJpaEntity vendorSponsorPlatformScope = validPlatformEntity();
        vendorSponsorPlatformScope.setSponsorType(DiscountSponsorType.VENDOR);

        DiscountCodeJpaEntity negativeMinOrder = validPlatformEntity();
        negativeMinOrder.setMinOrderAmount(new BigDecimal("-0.01"));

        DiscountCodeJpaEntity zeroMaxDiscount = validPlatformEntity();
        zeroMaxDiscount.setDiscountType(DiscountType.PERCENTAGE);
        zeroMaxDiscount.setDiscountValue(new BigDecimal("10"));
        zeroMaxDiscount.setMaxDiscountAmount(BigDecimal.ZERO);

        DiscountCodeJpaEntity zeroMaxUses = validPlatformEntity();
        zeroMaxUses.setMaxUses(0);

        DiscountCodeJpaEntity zeroMaxUsesPerUser = validPlatformEntity();
        zeroMaxUsesPerUser.setMaxUsesPerUser(0);

        DiscountCodeJpaEntity userLimitExceedsMax = validPlatformEntity();
        userLimitExceedsMax.setMaxUses(5);
        userLimitExceedsMax.setMaxUsesPerUser(6);

        DiscountCodeJpaEntity fixedWithMaxCap = validPlatformEntity();
        fixedWithMaxCap.setMaxDiscountAmount(new BigDecimal("50000"));

        DiscountCodeJpaEntity fixedMissingMinOrder = validPlatformEntity();
        fixedMissingMinOrder.setMinOrderAmount(null);

        DiscountCodeJpaEntity fixedEqualMinOrder = validPlatformEntity();
        fixedEqualMinOrder.setMinOrderAmount(new BigDecimal("50000"));

        DiscountCodeJpaEntity fractionalFixed = validPlatformEntity();
        fractionalFixed.setDiscountValue(new BigDecimal("50000.50"));

        DiscountCodeJpaEntity fractionalMinOrder = validPlatformEntity();
        fractionalMinOrder.setMinOrderAmount(new BigDecimal("100000.50"));

        return Stream.of(
                Arguments.of("null scope", "INVALID_DISCOUNT", nullScope),
                Arguments.of("null discountType", "INVALID_DISCOUNT", nullType),
                Arguments.of("null discountValue", "INVALID_DISCOUNT", nullValue),
                Arguments.of("zero discountValue", "INVALID_DISCOUNT", zeroValue),
                Arguments.of("negative discountValue", "INVALID_DISCOUNT", negativeValue),
                Arguments.of("platform percentage > 90", "DISCOUNT_PERCENTAGE_INVALID", platformOver90Pct),
                Arguments.of("vendor percentage > 80", "DISCOUNT_PERCENTAGE_INVALID", vendorOver80Pct),
                Arguments.of("validTo == validFrom", "DISCOUNT_DATE_RANGE_INVALID", equalDates),
                Arguments.of("validTo < validFrom", "DISCOUNT_DATE_RANGE_INVALID", reversedDates),
                Arguments.of("vendor scope without vendorId", "VENDOR_ID_REQUIRED", vendorWithoutId),
                Arguments.of("categoryId and serviceId together", "DISCOUNT_SCOPE_CONFLICT", categoryAndService),
                Arguments.of("vendor scope with categoryId", "DISCOUNT_CATEGORY_SCOPE_INVALID", vendorWithCategory),
                Arguments.of("platform scope with vendorId", "DISCOUNT_SPONSOR_SCOPE_INVALID", platformWithVendorId),
                Arguments.of("vendor sponsor with platform scope", "DISCOUNT_SPONSOR_SCOPE_INVALID", vendorSponsorPlatformScope),
                Arguments.of("negative minOrderAmount", "INVALID_DISCOUNT", negativeMinOrder),
                Arguments.of("zero maxDiscountAmount", "INVALID_DISCOUNT", zeroMaxDiscount),
                Arguments.of("zero maxUses", "INVALID_DISCOUNT", zeroMaxUses),
                Arguments.of("zero maxUsesPerUser", "INVALID_DISCOUNT", zeroMaxUsesPerUser),
                Arguments.of("maxUsesPerUser > maxUses", "DISCOUNT_USER_LIMIT_EXCEEDS_MAX_USES", userLimitExceedsMax),
                Arguments.of("fixed with maxDiscountAmount", "DISCOUNT_MAX_CAP_NOT_ALLOWED_FOR_FIXED", fixedWithMaxCap),
                Arguments.of("fixed without minOrderAmount", "DISCOUNT_FIXED_EXCEEDS_MIN_ORDER", fixedMissingMinOrder),
                Arguments.of("fixed equal to minOrderAmount", "DISCOUNT_FIXED_EXCEEDS_MIN_ORDER", fixedEqualMinOrder),
                Arguments.of("fractional fixed discount", "INVALID_MONEY_PRECISION", fractionalFixed),
                Arguments.of("fractional minOrderAmount", "INVALID_MONEY_PRECISION", fractionalMinOrder)
        );
    }

    private static DiscountCodeJpaEntity validPlatformEntity() {
        DiscountCodeJpaEntity entity = new DiscountCodeJpaEntity();
        entity.setCode("TESTCODE");
        entity.setScope(DiscountScope.PLATFORM);
        entity.setSponsorType(DiscountSponsorType.PLATFORM);
        entity.setDiscountType(DiscountType.FIXED);
        entity.setDiscountValue(new BigDecimal("50000.00"));
        entity.setMinOrderAmount(new BigDecimal("100000.00"));
        return entity;
    }

    private static DiscountCodeJpaEntity validReplacementEntity() {
        DiscountCodeJpaEntity entity = validPlatformEntity();
        entity.setReplacementSubOrderId(UUID.randomUUID());
        entity.setRecipientCustomerId(UUID.randomUUID());
        entity.setMaxUses(1);
        entity.setMaxUsesPerUser(1);
        return entity;
    }
}
