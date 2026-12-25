package com.danasea.backend.modules.order.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.security.access.AccessDeniedException;

import com.danasea.backend.modules.order.domain.exceptions.InvalidDiscountException;
import com.danasea.backend.modules.order.domain.models.DiscountScope;
import com.danasea.backend.modules.order.domain.models.DiscountSponsorType;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.domain.ports.CommissionPolicyPort;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountCodeRepository;
import com.danasea.backend.modules.order.presentation.dtos.CreateDiscountCodeRequest;
import com.danasea.backend.modules.order.presentation.dtos.DiscountCodeResponse;
import com.danasea.backend.modules.order.presentation.dtos.UpdateDiscountCodeRequest;
import com.danasea.backend.modules.service.domain.models.OptionStatus;
import com.danasea.backend.modules.service.domain.models.ServiceStatus;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceOptionJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceOptionRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import org.mockito.ArgumentMatcher;
import org.mockito.ArgumentMatchers;

@ExtendWith(MockitoExtension.class)
class VendorDiscountCodeUseCaseTest {

    @Mock
    private JpaDiscountCodeRepository discountCodeRepository;

    @Mock
    private JpaServiceRepository serviceRepository;

    private VendorDiscountCodeUseCase useCase;

    private UUID vendorId;
    private UUID serviceId;
    private UUID discountId;

    @BeforeEach
    void setUp() {
        useCase = new VendorDiscountCodeUseCase(discountCodeRepository, serviceRepository);
        vendorId = UUID.randomUUID();
        serviceId = UUID.randomUUID();
        discountId = UUID.randomUUID();
    }

    @Test
    @DisplayName("getVendorDiscountCodes returns page of responses and handles empty page")
    void getVendorDiscountCodesReturnsPageAndHandlesEmpty() {
        Pageable pageable = PageRequest.of(0, 10);
        DiscountCodeJpaEntity entity = createValidVendorEntity();

        when(discountCodeRepository.findByVendorId(vendorId, pageable))
                .thenReturn(new PageImpl<>(List.of(entity), pageable, 1));

        Page<DiscountCodeResponse> page = useCase.getVendorDiscountCodes(vendorId, pageable);
        assertThat(page.getTotalElements()).isEqualTo(1);
        assertThat(page.getContent().get(0).code()).isEqualTo("KAYAK10");

        // Empty page
        when(discountCodeRepository.findByVendorId(vendorId, pageable))
                .thenReturn(Page.empty(pageable));
        Page<DiscountCodeResponse> emptyPage = useCase.getVendorDiscountCodes(vendorId, pageable);
        assertThat(emptyPage.isEmpty()).isTrue();
    }

    @Test
    @DisplayName("getVendorDiscountCodes requires vendorId")
    void getVendorDiscountCodesRequiresVendorId() {
        assertThatThrownBy(() -> useCase.getVendorDiscountCodes(null, PageRequest.of(0, 10)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Vendor ID is required.");
        verifyNoInteractions(discountCodeRepository);
    }

    @Test
    @DisplayName("getVendorDiscountCodeById returns full response when owner matches")
    void getVendorDiscountCodeByIdReturnsFullResponseWhenOwnerMatches() {
        DiscountCodeJpaEntity entity = createValidVendorEntity();
        when(discountCodeRepository.findById(discountId)).thenReturn(Optional.of(entity));

        DiscountCodeResponse response = useCase.getVendorDiscountCodeById(vendorId, discountId);
        assertThat(response.id()).isEqualTo(discountId);
        assertThat(response.code()).isEqualTo("KAYAK10");
        assertThat(response.scope()).isEqualTo(DiscountScope.VENDOR);
        assertThat(response.sponsorType()).isEqualTo(DiscountSponsorType.VENDOR);
        assertThat(response.vendorId()).isEqualTo(vendorId);
    }

    @Test
    @DisplayName("getVendorDiscountCodeById throws DISCOUNT_NOT_FOUND when ID missing")
    void getVendorDiscountCodeByIdThrowsDiscountNotFoundWhenMissing() {
        when(discountCodeRepository.findById(discountId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> useCase.getVendorDiscountCodeById(vendorId, discountId))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_NOT_FOUND");
    }

    @Test
    @DisplayName("getVendorDiscountCodeById throws AccessDeniedException when vendor is not owner")
    void getVendorDiscountCodeByIdThrowsAccessDeniedWhenVendorMismatch() {
        DiscountCodeJpaEntity entity = createValidVendorEntity();
        entity.setVendorId(UUID.randomUUID()); // other vendor
        when(discountCodeRepository.findById(discountId)).thenReturn(Optional.of(entity));

        assertThatThrownBy(() -> useCase.getVendorDiscountCodeById(vendorId, discountId))
                .isInstanceOf(AccessDeniedException.class)
                .hasMessage("Vendor does not own this discount code.");
    }

    @Test
    @DisplayName("createVendorDiscountCode normalizes code, defaults usedCount=0, and saves full payload")
    void createVendorDiscountCodeNormalizesCodeAndSaves() {
        when(discountCodeRepository.existsByCodeIgnoreCase("KAYAK10")).thenReturn(false);
        when(discountCodeRepository.save(any(DiscountCodeJpaEntity.class))).thenAnswer(inv -> {
            DiscountCodeJpaEntity e = inv.getArgument(0);
            e.setId(discountId);
            return e;
        });

        CreateDiscountCodeRequest request = new CreateDiscountCodeRequest(
                "  kayak10  ",
                DiscountScope.VENDOR,
                DiscountSponsorType.VENDOR,
                null,
                null,
                DiscountType.PERCENTAGE,
                new BigDecimal("10.00"),
                BigDecimal.ZERO,
                new BigDecimal("50000.00"),
                100,
                2,
                OffsetDateTime.now().minusHours(1),
                OffsetDateTime.now().plusDays(7),
                true
        );

        DiscountCodeResponse response = useCase.createVendorDiscountCode(vendorId, request);

        ArgumentCaptor<DiscountCodeJpaEntity> captor = ArgumentCaptor.forClass(DiscountCodeJpaEntity.class);
        verify(discountCodeRepository).save(captor.capture());
        DiscountCodeJpaEntity saved = captor.getValue();

        assertThat(saved.getCode()).isEqualTo("KAYAK10");
        assertThat(saved.getScope()).isEqualTo(DiscountScope.VENDOR);
        assertThat(saved.getSponsorType()).isEqualTo(DiscountSponsorType.VENDOR);
        assertThat(saved.getVendorId()).isEqualTo(vendorId);
        assertThat(saved.getUsedCount()).isEqualTo(0);
        assertThat(saved.getIsActive()).isTrue();
        assertThat(saved.getMinOrderAmount()).isEqualByComparingTo(BigDecimal.ZERO);
        assertThat(response.code()).isEqualTo("KAYAK10");
    }

    @Test
    @DisplayName("createVendorDiscountCode throws CODE_ALREADY_EXISTS when code exists")
    void createVendorDiscountCodeThrowsWhenCodeExists() {
        when(discountCodeRepository.existsByCodeIgnoreCase("KAYAK10")).thenReturn(true);

        CreateDiscountCodeRequest request = validCreateRequest("  kayak10  ", DiscountType.FIXED, new BigDecimal("50000"));

        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, request))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "CODE_ALREADY_EXISTS");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("createVendorDiscountCode enforces Phuong an A 80% max vendor percentage")
    void createVendorDiscountCodePercentageBoundary() {
        when(discountCodeRepository.existsByCodeIgnoreCase("PCT80")).thenReturn(false);
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        CreateDiscountCodeRequest req80 = new CreateDiscountCodeRequest(
                "PCT80", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, null,
                DiscountType.PERCENTAGE, new BigDecimal("80.00"), BigDecimal.ZERO, new BigDecimal("50000.00"),
                100, 2, null, null, true);
        DiscountCodeResponse res80 = useCase.createVendorDiscountCode(vendorId, req80);
        assertThat(res80.discountValue()).isEqualByComparingTo("80.00");
        assertThat(res80.maxDiscountAmount()).isEqualByComparingTo("50000.00");

        when(discountCodeRepository.existsByCodeIgnoreCase("PCT81")).thenReturn(false);
        CreateDiscountCodeRequest req81 = validCreateRequest("PCT81", DiscountType.PERCENTAGE, new BigDecimal("80.01"));
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, req81))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_PERCENTAGE_INVALID");

        when(discountCodeRepository.existsByCodeIgnoreCase("PCT100")).thenReturn(false);
        CreateDiscountCodeRequest req100 = new CreateDiscountCodeRequest(
                "PCT100", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, null,
                DiscountType.PERCENTAGE, new BigDecimal("100.00"), BigDecimal.ZERO, new BigDecimal("50000.00"),
                100, 2, null, null, true);
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, req100))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_PERCENTAGE_INVALID");

        verify(discountCodeRepository, never()).save(argThat(e -> "PCT81".equals(e.getCode()) || "PCT100".equals(e.getCode())));
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "-1", "-0.01"})
    @DisplayName("createVendorDiscountCode rejects non-positive discount value")
    void createVendorDiscountCodeRejectsNonPositiveValue(String invalidValue) {
        when(discountCodeRepository.existsByCodeIgnoreCase("VALTEST")).thenReturn(false);
        CreateDiscountCodeRequest req = validCreateRequest("VALTEST", DiscountType.FIXED, new BigDecimal(invalidValue));

        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, req))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("createVendorDiscountCode rejects validTo before or equal validFrom")
    void createVendorDiscountCodeRejectsInvalidDateRange() {
        when(discountCodeRepository.existsByCodeIgnoreCase("DATERANGE")).thenReturn(false);
        OffsetDateTime now = OffsetDateTime.now();

        // validTo equal validFrom
        CreateDiscountCodeRequest reqEqual = new CreateDiscountCodeRequest(
                "DATERANGE", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, null,
                DiscountType.FIXED, new BigDecimal("50000"),
                new BigDecimal("100000"), null, 10, 1, now, now, true
        );
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, reqEqual))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_DATE_RANGE_INVALID");

        // validTo before validFrom
        CreateDiscountCodeRequest reqBefore = new CreateDiscountCodeRequest(
                "DATERANGE", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, null,
                DiscountType.FIXED, new BigDecimal("50000"),
                new BigDecimal("100000"), null, 10, 1, now, now.minusHours(1), true
        );
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, reqBefore))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_DATE_RANGE_INVALID");

        verify(discountCodeRepository, never()).save(any());
    }

    @ParameterizedTest
    @ValueSource(ints = {0, -1})
    @DisplayName("createVendorDiscountCode rejects maxUses and maxUsesPerUser non-positive")
    void createVendorDiscountCodeRejectsNonPositiveUsageCaps(int invalidCap) {
        when(discountCodeRepository.existsByCodeIgnoreCase("CAPTEST")).thenReturn(false);

        CreateDiscountCodeRequest reqUses = new CreateDiscountCodeRequest(
                "CAPTEST", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, null,
                DiscountType.FIXED, new BigDecimal("50000"),
                new BigDecimal("100000"), null, invalidCap, 1, null, null, true
        );
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, reqUses))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");

        CreateDiscountCodeRequest reqUser = new CreateDiscountCodeRequest(
                "CAPTEST", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, null,
                DiscountType.FIXED, new BigDecimal("50000"),
                new BigDecimal("100000"), null, 10, invalidCap, null, null, true
        );
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, reqUser))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("createVendorDiscountCode rejects negative minOrderAmount")
    void createVendorDiscountCodeRejectsNegativeMinOrderAmount() {
        when(discountCodeRepository.existsByCodeIgnoreCase("MINORDER")).thenReturn(false);
        CreateDiscountCodeRequest req = new CreateDiscountCodeRequest(
                "MINORDER", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, null,
                DiscountType.FIXED, new BigDecimal("50000"),
                new BigDecimal("-1.00"), null, 10, 1, null, null, true
        );
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, req))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("createVendorDiscountCode with serviceId validates service existence and vendor ownership")
    void createVendorDiscountCodeValidatesServiceOwnership() {
        when(discountCodeRepository.existsByCodeIgnoreCase("SERVICECODE")).thenReturn(false);

        // Service not found
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.empty());
        CreateDiscountCodeRequest req = new CreateDiscountCodeRequest(
                "SERVICECODE", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, serviceId,
                DiscountType.FIXED, new BigDecimal("50000"),
                new BigDecimal("100000"), null, 10, 1, null, null, true
        );
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, req))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_SERVICE_INVALID")
                .hasMessageContaining("Discount service was not found");

        // Service belongs to other vendor
        UUID otherVendorId = UUID.randomUUID();
        ServiceJpaEntity otherServiceEntity = new ServiceJpaEntity();
        otherServiceEntity.setId(serviceId);
        otherServiceEntity.setVendorId(otherVendorId);
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(otherServiceEntity));
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, req))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_SERVICE_INVALID")
                .hasMessageContaining("Discount service does not belong to the vendor");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("updateVendorDiscountCode uses findByIdForUpdate, checks owner, scope, and sponsorType")
    void updateVendorDiscountCodeValidatesPermissions() {
        // Not found
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.empty());
        UpdateDiscountCodeRequest req = new UpdateDiscountCodeRequest(new BigDecimal("60000"), null, null, null, null, null, null, null);
        assertThatThrownBy(() -> useCase.updateVendorDiscountCode(vendorId, discountId, req))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_NOT_FOUND");

        // Wrong vendor
        DiscountCodeJpaEntity entityOtherVendor = createValidVendorEntity();
        entityOtherVendor.setVendorId(UUID.randomUUID());
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(entityOtherVendor));
        assertThatThrownBy(() -> useCase.updateVendorDiscountCode(vendorId, discountId, req))
                .isInstanceOf(AccessDeniedException.class)
                .hasMessage("Vendor cannot edit this discount code.");

        // Wrong scope
        DiscountCodeJpaEntity entityPlatformScope = createValidVendorEntity();
        entityPlatformScope.setScope(DiscountScope.PLATFORM);
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(entityPlatformScope));
        assertThatThrownBy(() -> useCase.updateVendorDiscountCode(vendorId, discountId, req))
                .isInstanceOf(AccessDeniedException.class);

        // Wrong sponsor
        DiscountCodeJpaEntity entityPlatformSponsor = createValidVendorEntity();
        entityPlatformSponsor.setSponsorType(DiscountSponsorType.PLATFORM);
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(entityPlatformSponsor));
        assertThatThrownBy(() -> useCase.updateVendorDiscountCode(vendorId, discountId, req))
                .isInstanceOf(AccessDeniedException.class);

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("getVendorDiscountCodeById requires vendorId")
    void getVendorDiscountCodeByIdRequiresVendorId() {
        assertThatThrownBy(() -> useCase.getVendorDiscountCodeById(null, discountId))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Vendor ID is required.");
        verifyNoInteractions(discountCodeRepository);
    }

    @Test
    @DisplayName("updateVendorDiscountCode requires vendorId")
    void updateVendorDiscountCodeRequiresVendorId() {
        UpdateDiscountCodeRequest req = new UpdateDiscountCodeRequest(null, null, null, null, null, null, null, null);
        assertThatThrownBy(() -> useCase.updateVendorDiscountCode(null, discountId, req))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Vendor ID is required.");
        verifyNoInteractions(discountCodeRepository);
    }

    @Test
    @DisplayName("createVendorDiscountCode defaults isActive to true when request.isActive() is null and requires vendorId")
    void createVendorDiscountCodeDefaultsIsActiveAndRequiresVendorId() {
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(null, validCreateRequest("CODE", DiscountType.FIXED, BigDecimal.ONE)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Vendor ID is required.");

        when(discountCodeRepository.existsByCodeIgnoreCase("NULLACTIVE")).thenReturn(false);
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        CreateDiscountCodeRequest reqNullActive = new CreateDiscountCodeRequest(
                "NULLACTIVE", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, null,
                DiscountType.FIXED, new BigDecimal("10000"), new BigDecimal("100000"), null, 10, 1, null, null, null
        );
        DiscountCodeResponse res = useCase.createVendorDiscountCode(vendorId, reqNullActive);
        assertThat(res.isActive()).isTrue();
    }

    @Test
    @DisplayName("updateVendorDiscountCode updates all optional fields when provided")
    void updateVendorDiscountCodeUpdatesAllOptionalFields() {
        DiscountCodeJpaEntity entity = createValidVendorEntity();
        entity.setUsedCount(null); // tests entity.getUsedCount() == null branch

        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(entity));
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        OffsetDateTime start = OffsetDateTime.now().plusDays(1);
        OffsetDateTime end = start.plusDays(10);

        UpdateDiscountCodeRequest req = new UpdateDiscountCodeRequest(
                new BigDecimal("20.00"),
                new BigDecimal("50000.00"),
                new BigDecimal("100000.00"),
                200,
                5,
                start,
                end,
                false
        );

        DiscountCodeResponse res = useCase.updateVendorDiscountCode(vendorId, discountId, req);

        assertThat(res.discountValue()).isEqualByComparingTo("20.00");
        assertThat(res.minOrderAmount()).isEqualByComparingTo("50000.00");
        assertThat(res.maxDiscountAmount()).isEqualByComparingTo("100000.00");
        assertThat(res.maxUses()).isEqualTo(200);
        assertThat(res.maxUsesPerUser()).isEqualTo(5);
        assertThat(res.validFrom()).isEqualTo(start);
        assertThat(res.validTo()).isEqualTo(end);
        assertThat(res.isActive()).isFalse();
    }

    @Test
    @DisplayName("single argument constructor throws IllegalStateException when service lookup needed")
    void singleArgConstructorThrowsWhenServiceLookupNeeded() {
        VendorDiscountCodeUseCase singleArgUseCase = new VendorDiscountCodeUseCase(discountCodeRepository);
        CreateDiscountCodeRequest req = new CreateDiscountCodeRequest(
                "NOSERVICEREPO", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, serviceId,
                DiscountType.FIXED, new BigDecimal("10000"), new BigDecimal("100000"), null, 10, 1, null, null, true
        );

        assertThatThrownBy(() -> singleArgUseCase.createVendorDiscountCode(vendorId, req))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("Service ownership lookup is not configured.");
    }

    @Test
    @DisplayName("updateVendorDiscountCode enforces 80% max, FIXED cap rules, and active expiration")
    void updateVendorDiscountCodeEnforcesPhuongAnAAndActiveExpiry() {
        DiscountCodeJpaEntity pctEntity = createValidVendorEntity();
        pctEntity.setDiscountType(DiscountType.PERCENTAGE);
        pctEntity.setDiscountValue(new BigDecimal("15.00"));
        pctEntity.setMaxDiscountAmount(null);
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(pctEntity));

        UpdateDiscountCodeRequest to81 = new UpdateDiscountCodeRequest(
                new BigDecimal("81.00"), null, null, null, null, null, null, null);
        assertThatThrownBy(() -> useCase.updateVendorDiscountCode(vendorId, discountId, to81))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_PERCENTAGE_INVALID");

        DiscountCodeJpaEntity legacyFixed = createValidVendorEntity();
        legacyFixed.setDiscountType(DiscountType.FIXED);
        legacyFixed.setDiscountValue(new BigDecimal("25000.00"));
        legacyFixed.setMinOrderAmount(new BigDecimal("100000.00"));
        legacyFixed.setMaxDiscountAmount(new BigDecimal("25000.00"));
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(legacyFixed));

        UpdateDiscountCodeRequest fixedWithCap = new UpdateDiscountCodeRequest(
                null, null, new BigDecimal("20000.00"), null, null, null, null, null);
        assertThatThrownBy(() -> useCase.updateVendorDiscountCode(vendorId, discountId, fixedWithCap))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_MAX_CAP_NOT_ALLOWED_FOR_FIXED");

        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        UpdateDiscountCodeRequest fixedNoCap = new UpdateDiscountCodeRequest(
                new BigDecimal("30000.00"), null, null, null, null, null, null, null);
        DiscountCodeResponse clearedCapRes = useCase.updateVendorDiscountCode(vendorId, discountId, fixedNoCap);
        assertThat(clearedCapRes.maxDiscountAmount()).isNull();
        assertThat(clearedCapRes.discountValue()).isEqualByComparingTo("30000.00");

        OffsetDateTime pastFrom = OffsetDateTime.now().minusDays(5);
        OffsetDateTime pastTo = OffsetDateTime.now().minusMinutes(5);
        DiscountCodeJpaEntity activePct = createValidVendorEntity();
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(activePct));
        UpdateDiscountCodeRequest activePast = new UpdateDiscountCodeRequest(
                null, null, null, null, null, pastFrom, pastTo, true);
        assertThatThrownBy(() -> useCase.updateVendorDiscountCode(vendorId, discountId, activePast))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_EXPIRED_END_DATE");

        UpdateDiscountCodeRequest inactivePast = new UpdateDiscountCodeRequest(
                null, null, null, null, null, pastFrom, pastTo, false);
        DiscountCodeResponse inactiveSaved = useCase.updateVendorDiscountCode(vendorId, discountId, inactivePast);
        assertThat(inactiveSaved.isActive()).isFalse();
    }

    @Test
    void updateVendorDiscountCodeMaxUsesBoundary() {
        DiscountCodeJpaEntity entity = createValidVendorEntity();
        entity.setUsedCount(3);
        entity.setMaxUses(5);

        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(entity));

        // maxUses = 2 < usedCount (3) -> MAX_USES_LESS_THAN_USED
        UpdateDiscountCodeRequest reqLess = new UpdateDiscountCodeRequest(null, null, null, 2, null, null, null, null);
        assertThatThrownBy(() -> useCase.updateVendorDiscountCode(vendorId, discountId, reqLess))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "MAX_USES_LESS_THAN_USED");

        // maxUses = 3 == usedCount (3) -> accepted
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        UpdateDiscountCodeRequest reqEqual = new UpdateDiscountCodeRequest(null, null, null, 3, null, null, null, null);
        DiscountCodeResponse res = useCase.updateVendorDiscountCode(vendorId, discountId, reqEqual);
        assertThat(res.maxUses()).isEqualTo(3);
        assertThat(res.usedCount()).isEqualTo(3);
        verify(discountCodeRepository).save(entity);
    }

    @Test
    @DisplayName("updateVendorDiscountCode clears optional limits when clear flags are true")
    void updateVendorDiscountCodeClearsOptionalLimits() {
        DiscountCodeJpaEntity entity = createValidVendorEntity();
        entity.setMinOrderAmount(new BigDecimal("100000.00"));
        entity.setMaxDiscountAmount(new BigDecimal("50000.00"));
        entity.setMaxUsesPerUser(2);

        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(entity));
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        UpdateDiscountCodeRequest clearReq = new UpdateDiscountCodeRequest(
                null, null, null, null, null, null, null, null, true, true, true);
        DiscountCodeResponse res = useCase.updateVendorDiscountCode(vendorId, discountId, clearReq);

        assertThat(res.minOrderAmount()).isNull();
        assertThat(res.maxDiscountAmount()).isNull();
        assertThat(res.maxUsesPerUser()).isNull();
    }

    @Test
    @DisplayName("createVendorDiscountCode succeeds when PUBLISHED serviceId belongs to vendor, and rejects PAUSED service")
    void createVendorDiscountCodeAllowsOwnedServiceAndInactiveFlag() {
        ServiceJpaEntity ownedService = new ServiceJpaEntity();
        ownedService.setId(serviceId);
        ownedService.setVendorId(vendorId);
        ownedService.setStatus(ServiceStatus.PUBLISHED);

        when(discountCodeRepository.existsByCodeIgnoreCase("OWNEDSVC")).thenReturn(false);
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(ownedService));
        when(discountCodeRepository.save(any(DiscountCodeJpaEntity.class))).thenAnswer(inv -> {
            DiscountCodeJpaEntity e = inv.getArgument(0);
            e.setId(discountId);
            return e;
        });

        CreateDiscountCodeRequest req = new CreateDiscountCodeRequest(
                "OWNEDSVC", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, serviceId,
                DiscountType.FIXED, new BigDecimal("25000.00"), new BigDecimal("100000.00"), null, 20, 1, null, null, false
        );

        DiscountCodeResponse res = useCase.createVendorDiscountCode(vendorId, req);
        assertThat(res.serviceId()).isEqualTo(serviceId);
        assertThat(res.vendorId()).isEqualTo(vendorId);
        assertThat(res.isActive()).isFalse();

        ownedService.setStatus(ServiceStatus.PAUSED);
        when(discountCodeRepository.existsByCodeIgnoreCase("PAUSEDSVC")).thenReturn(false);
        CreateDiscountCodeRequest pausedReq = new CreateDiscountCodeRequest(
                "PAUSEDSVC", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, serviceId,
                DiscountType.FIXED, new BigDecimal("25000.00"), new BigDecimal("100000.00"), null, 20, 1, null, null, true
        );
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, pausedReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_SERVICE_NOT_PUBLISHED");
    }

    @Test
    @DisplayName("updateVendorDiscountCode revalidates serviceId on existing vendor discount code")
    void updateVendorDiscountCodeRevalidatesServiceId() {
        DiscountCodeJpaEntity entity = createValidVendorEntity();
        entity.setServiceId(serviceId);

        ServiceJpaEntity ownedService = new ServiceJpaEntity();
        ownedService.setId(serviceId);
        ownedService.setVendorId(vendorId);
        ownedService.setStatus(ServiceStatus.PUBLISHED);

        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(entity));
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(ownedService));
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        UpdateDiscountCodeRequest updateReq = new UpdateDiscountCodeRequest(
                new BigDecimal("15.00"), null, null, null, null, null, null, true
        );
        DiscountCodeResponse updated = useCase.updateVendorDiscountCode(vendorId, discountId, updateReq);
        assertThat(updated.discountValue()).isEqualByComparingTo("15.00");

        when(serviceRepository.findById(serviceId)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> useCase.updateVendorDiscountCode(vendorId, discountId, updateReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_SERVICE_INVALID");
    }

    @Test
    @DisplayName("vendor discount enforces commission-aware percentage cap and active option receivable headroom when wired")
    void createVendorDiscountEnforcesCommissionAndOptionHeadroomWhenWired() {
        CommissionPolicyPort commissionPolicyPort = mock(CommissionPolicyPort.class);
        JpaServiceOptionRepository serviceOptionRepository = mock(JpaServiceOptionRepository.class);
        useCase.setCommissionPolicyPort(commissionPolicyPort);
        useCase.setServiceOptionRepository(serviceOptionRepository);

        when(commissionPolicyPort.resolveCommissionRate(vendorId, null, null)).thenReturn(new BigDecimal("0.25"));
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        when(discountCodeRepository.existsByCodeIgnoreCase("SAFE74")).thenReturn(false);
        CreateDiscountCodeRequest safe74 = validCreateRequest("SAFE74", DiscountType.PERCENTAGE, new BigDecimal("74"));
        assertThat(useCase.createVendorDiscountCode(vendorId, safe74).discountValue()).isEqualByComparingTo("74");

        when(discountCodeRepository.existsByCodeIgnoreCase("UNSAFE75")).thenReturn(false);
        CreateDiscountCodeRequest unsafe75 = validCreateRequest("UNSAFE75", DiscountType.PERCENTAGE, new BigDecimal("75"));
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, unsafe75))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_PERCENTAGE_EXCEEDS_VENDOR_PAYOUT");

        ServiceJpaEntity ownedSvc = new ServiceJpaEntity();
        ownedSvc.setId(serviceId);
        ownedSvc.setVendorId(vendorId);
        ownedSvc.setStatus(ServiceStatus.PUBLISHED);
        ServiceOptionJpaEntity opt = new ServiceOptionJpaEntity();
        opt.setPrice(new BigDecimal("100000"));
        opt.setStatus(OptionStatus.ACTIVE);

        when(commissionPolicyPort.resolveCommissionRate(vendorId, serviceId, null)).thenReturn(new BigDecimal("0.25"));
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(ownedSvc));
        when(serviceOptionRepository.findByServiceIdAndStatusOrderByCreatedAtAsc(serviceId, OptionStatus.ACTIVE))
                .thenReturn(List.of(opt));

        // 100000 * 0.75 = 75000 net receivable; fixed 70000 with minOrder 100000 (75000 net > 70000) succeeds
        when(discountCodeRepository.existsByCodeIgnoreCase("SAFE70K")).thenReturn(false);
        CreateDiscountCodeRequest safeFixedReq = new CreateDiscountCodeRequest(
                "SAFE70K", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, serviceId,
                DiscountType.FIXED, new BigDecimal("70000"), new BigDecimal("100000"), null, 10, 1, null, null, true);
        assertThat(useCase.createVendorDiscountCode(vendorId, safeFixedReq).discountValue())
                .isEqualByComparingTo("70000");

        // 100000 * 0.75 = 75000 net receivable; minOrder 110000 * 0.75 = 82500 > 75000, but maxActiveOptionPrice * 0.75 == 75000
        when(discountCodeRepository.existsByCodeIgnoreCase("OPT75K")).thenReturn(false);
        CreateDiscountCodeRequest exceedOptReq = new CreateDiscountCodeRequest(
                "OPT75K", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, serviceId,
                DiscountType.FIXED, new BigDecimal("75000"), new BigDecimal("110000"), null, 10, 1, null, null, true);
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, exceedOptReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_EXCEEDS_VENDOR_RECEIVABLE");

        // 90000 * 0.75 = 67500 <= 70000 -> DISCOUNT_FIXED_EXCEEDS_MIN_ORDER
        when(discountCodeRepository.existsByCodeIgnoreCase("MIN90K")).thenReturn(false);
        CreateDiscountCodeRequest badNetMinReq = new CreateDiscountCodeRequest(
                "MIN90K", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, serviceId,
                DiscountType.FIXED, new BigDecimal("70000"), new BigDecimal("90000"), null, 10, 1, null, null, true);
        assertThatThrownBy(() -> useCase.createVendorDiscountCode(vendorId, badNetMinReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_FIXED_EXCEEDS_MIN_ORDER");
    }

    private DiscountCodeJpaEntity createValidVendorEntity() {
        DiscountCodeJpaEntity entity = new DiscountCodeJpaEntity();
        entity.setId(discountId);
        entity.setCode("KAYAK10");
        entity.setScope(DiscountScope.VENDOR);
        entity.setSponsorType(DiscountSponsorType.VENDOR);
        entity.setVendorId(vendorId);
        entity.setDiscountType(DiscountType.PERCENTAGE);
        entity.setDiscountValue(new BigDecimal("10.00"));
        entity.setMinOrderAmount(BigDecimal.ZERO);
        entity.setMaxUses(100);
        entity.setUsedCount(0);
        entity.setMaxUsesPerUser(2);
        entity.setIsActive(true);
        return entity;
    }

    private CreateDiscountCodeRequest validCreateRequest(String code, DiscountType type, BigDecimal value) {
        BigDecimal minOrder = type == DiscountType.FIXED ? new BigDecimal("100000.00") : BigDecimal.ZERO;
        return new CreateDiscountCodeRequest(
                code, DiscountScope.VENDOR, DiscountSponsorType.VENDOR, null, null, type, value,
                minOrder, null, 100, 2, null, null, true
        );
    }

    private static <T> T argThat(ArgumentMatcher<T> matcher) {
        return ArgumentMatchers.argThat(matcher);
    }
}
