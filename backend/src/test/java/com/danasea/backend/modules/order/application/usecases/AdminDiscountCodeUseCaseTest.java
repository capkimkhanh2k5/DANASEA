package com.danasea.backend.modules.order.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Stream;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;

import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import com.danasea.backend.modules.order.domain.exceptions.InvalidDiscountException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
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
import com.danasea.backend.modules.service.infrastructure.persistence.entities.CategoryJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceOptionJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaCategoryRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceOptionRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import org.mockito.ArgumentMatcher;
import org.mockito.ArgumentMatchers;

@ExtendWith(MockitoExtension.class)
class AdminDiscountCodeUseCaseTest {

    @Mock
    private JpaDiscountCodeRepository discountCodeRepository;

    @Mock
    private JpaServiceRepository serviceRepository;

    @Mock
    private JpaCategoryRepository categoryRepository;

    private AdminDiscountCodeUseCase useCase;

    private UUID discountId;
    private UUID vendorId;
    private UUID serviceId;

    @BeforeEach
    void setUp() {
        useCase = new AdminDiscountCodeUseCase(discountCodeRepository, serviceRepository, categoryRepository);
        discountId = UUID.randomUUID();
        vendorId = UUID.randomUUID();
        serviceId = UUID.randomUUID();
    }

    @Test
    @DisplayName("getDiscountCodes applies Specification, Pageable and returns Page of DiscountCodeResponse")
    @SuppressWarnings("unchecked")
    void getDiscountCodesReturnsPageAndHandlesEmpty() {
        Pageable pageable = PageRequest.of(0, 10);
        DiscountCodeJpaEntity entity = createValidPlatformEntity();

        when(discountCodeRepository.findAll(any(Specification.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(entity), pageable, 1));

        Page<DiscountCodeResponse> page = useCase.getDiscountCodes("danasea", DiscountScope.PLATFORM, null, true, pageable);
        assertThat(page.getTotalElements()).isEqualTo(1);
        assertThat(page.getContent().get(0).code()).isEqualTo("DANASEA2026");

        // Empty page
        when(discountCodeRepository.findAll(any(Specification.class), any(Pageable.class)))
                .thenReturn(Page.empty(pageable));
        Page<DiscountCodeResponse> emptyPage = useCase.getDiscountCodes(null, null, null, null, pageable);
        assertThat(emptyPage.isEmpty()).isTrue();
    }

    @Test
    @DisplayName("getDiscountCodeById returns full response when found")
    void getDiscountCodeByIdReturnsFullResponseWhenFound() {
        DiscountCodeJpaEntity entity = createValidPlatformEntity();
        when(discountCodeRepository.findById(discountId)).thenReturn(Optional.of(entity));

        DiscountCodeResponse response = useCase.getDiscountCodeById(discountId);
        assertThat(response.id()).isEqualTo(discountId);
        assertThat(response.code()).isEqualTo("DANASEA2026");
        assertThat(response.scope()).isEqualTo(DiscountScope.PLATFORM);
        assertThat(response.sponsorType()).isEqualTo(DiscountSponsorType.PLATFORM);
    }

    @Test
    @DisplayName("getDiscountCodeById throws DISCOUNT_NOT_FOUND when not found")
    void getDiscountCodeByIdThrowsDiscountNotFoundWhenMissing() {
        when(discountCodeRepository.findById(discountId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> useCase.getDiscountCodeById(discountId))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_NOT_FOUND");
    }

    @Test
    @DisplayName("createDiscountCode normalizes code, defaults sponsorType based on scope, and saves")
    void createDiscountCodeNormalizesCodeAndDefaultsSponsor() {
        when(discountCodeRepository.existsByCodeIgnoreCase("SUMMER50")).thenReturn(false);
        when(discountCodeRepository.save(any(DiscountCodeJpaEntity.class))).thenAnswer(inv -> {
            DiscountCodeJpaEntity e = inv.getArgument(0);
            e.setId(discountId);
            return e;
        });

        // Platform scope without explicit sponsorType defaults to PLATFORM sponsor
        CreateDiscountCodeRequest request = new CreateDiscountCodeRequest(
                "  summer50  ",
                DiscountScope.PLATFORM,
                null,
                null,
                null,
                DiscountType.FIXED,
                new BigDecimal("50000.00"),
                new BigDecimal("100000.00"),
                null,
                500,
                1,
                OffsetDateTime.now().minusHours(1),
                OffsetDateTime.now().plusDays(30),
                true
        );

        DiscountCodeResponse response = useCase.createDiscountCode(request);

        ArgumentCaptor<DiscountCodeJpaEntity> captor = ArgumentCaptor.forClass(DiscountCodeJpaEntity.class);
        verify(discountCodeRepository).save(captor.capture());
        DiscountCodeJpaEntity saved = captor.getValue();

        assertThat(saved.getCode()).isEqualTo("SUMMER50");
        assertThat(saved.getScope()).isEqualTo(DiscountScope.PLATFORM);
        assertThat(saved.getSponsorType()).isEqualTo(DiscountSponsorType.PLATFORM);
        assertThat(saved.getUsedCount()).isEqualTo(0);
        assertThat(saved.getIsActive()).isTrue();
        assertThat(response.code()).isEqualTo("SUMMER50");
    }

    @Test
    @DisplayName("createDiscountCode throws CODE_ALREADY_EXISTS when duplicate")
    void createDiscountCodeThrowsWhenCodeExists() {
        when(discountCodeRepository.existsByCodeIgnoreCase("DUPCODE")).thenReturn(true);

        CreateDiscountCodeRequest request = validCreateRequest("DUPCODE", DiscountScope.PLATFORM, null, null, DiscountType.FIXED, new BigDecimal("10000"));

        assertThatThrownBy(() -> useCase.createDiscountCode(request))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "CODE_ALREADY_EXISTS");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("createDiscountCode requires vendorId for VENDOR scope")
    void createDiscountCodeRequiresVendorIdForVendorScope() {
        when(discountCodeRepository.existsByCodeIgnoreCase("VENDORSCOPE")).thenReturn(false);

        CreateDiscountCodeRequest request = new CreateDiscountCodeRequest(
                "VENDORSCOPE", DiscountScope.VENDOR, null, null, null,
                DiscountType.PERCENTAGE, new BigDecimal("10.00"), BigDecimal.ZERO, null, 100, 1, null, null, true
        );

        assertThatThrownBy(() -> useCase.createDiscountCode(request))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "VENDOR_ID_REQUIRED");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("createDiscountCode rejects PLATFORM scope with vendorId")
    void createDiscountCodeRejectsPlatformScopeWithVendorId() {
        when(discountCodeRepository.existsByCodeIgnoreCase("PLATMISM")).thenReturn(false);

        CreateDiscountCodeRequest request = new CreateDiscountCodeRequest(
                "PLATMISM", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, vendorId, null,
                DiscountType.FIXED, new BigDecimal("10000"), new BigDecimal("100000.00"), null, 100, 1, null, null, true
        );

        assertThatThrownBy(() -> useCase.createDiscountCode(request))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_SPONSOR_SCOPE_INVALID");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("createDiscountCode rejects VENDOR sponsor with PLATFORM scope")
    void createDiscountCodeRejectsVendorSponsorWithPlatformScope() {
        when(discountCodeRepository.existsByCodeIgnoreCase("SPONMISM")).thenReturn(false);

        CreateDiscountCodeRequest request = new CreateDiscountCodeRequest(
                "SPONMISM", DiscountScope.PLATFORM, DiscountSponsorType.VENDOR, null, null,
                DiscountType.FIXED, new BigDecimal("10000"), new BigDecimal("100000.00"), null, 100, 1, null, null, true
        );

        assertThatThrownBy(() -> useCase.createDiscountCode(request))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_SPONSOR_SCOPE_INVALID");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("createDiscountCode enforces Phuong an A 90% max platform percentage")
    void createDiscountCodePercentageBoundary() {
        when(discountCodeRepository.existsByCodeIgnoreCase("PCT90")).thenReturn(false);
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        CreateDiscountCodeRequest req90 = new CreateDiscountCodeRequest(
                "PCT90", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, null,
                DiscountType.PERCENTAGE, new BigDecimal("90.00"), BigDecimal.ZERO, new BigDecimal("50000.00"),
                100, 2, null, null, true);
        DiscountCodeResponse res90 = useCase.createDiscountCode(req90);
        assertThat(res90.discountValue()).isEqualByComparingTo("90.00");
        assertThat(res90.maxDiscountAmount()).isEqualByComparingTo("50000.00");

        when(discountCodeRepository.existsByCodeIgnoreCase("PCT91")).thenReturn(false);
        CreateDiscountCodeRequest req91 = validCreateRequest("PCT91", DiscountScope.PLATFORM, null, null, DiscountType.PERCENTAGE, new BigDecimal("90.01"));
        assertThatThrownBy(() -> useCase.createDiscountCode(req91))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_PERCENTAGE_INVALID");

        when(discountCodeRepository.existsByCodeIgnoreCase("PCT100")).thenReturn(false);
        CreateDiscountCodeRequest req100 = new CreateDiscountCodeRequest(
                "PCT100", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, null,
                DiscountType.PERCENTAGE, new BigDecimal("100.00"), BigDecimal.ZERO, new BigDecimal("50000.00"),
                100, 2, null, null, true);
        assertThatThrownBy(() -> useCase.createDiscountCode(req100))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_PERCENTAGE_INVALID");

        verify(discountCodeRepository, never()).save(argThat(e -> "PCT91".equals(e.getCode()) || "PCT100".equals(e.getCode())));
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "-1", "-0.01"})
    @DisplayName("createDiscountCode rejects non-positive discount value")
    void createDiscountCodeRejectsNonPositiveValue(String invalidValue) {
        when(discountCodeRepository.existsByCodeIgnoreCase("VALTEST")).thenReturn(false);
        CreateDiscountCodeRequest req = validCreateRequest("VALTEST", DiscountScope.PLATFORM, null, null, DiscountType.FIXED, new BigDecimal(invalidValue));

        assertThatThrownBy(() -> useCase.createDiscountCode(req))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("createDiscountCode rejects validTo before or equal validFrom")
    void createDiscountCodeRejectsInvalidDateRange() {
        when(discountCodeRepository.existsByCodeIgnoreCase("DATERANGE")).thenReturn(false);
        OffsetDateTime now = OffsetDateTime.now();

        CreateDiscountCodeRequest reqEqual = new CreateDiscountCodeRequest(
                "DATERANGE", DiscountScope.PLATFORM, null, null, null, DiscountType.FIXED, new BigDecimal("50000"),
                new BigDecimal("100000"), null, 10, 1, now, now, true
        );
        assertThatThrownBy(() -> useCase.createDiscountCode(reqEqual))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_DATE_RANGE_INVALID");

        CreateDiscountCodeRequest reqBefore = new CreateDiscountCodeRequest(
                "DATERANGE", DiscountScope.PLATFORM, null, null, null, DiscountType.FIXED, new BigDecimal("50000"),
                new BigDecimal("100000"), null, 10, 1, now, now.minusHours(1), true
        );
        assertThatThrownBy(() -> useCase.createDiscountCode(reqBefore))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_DATE_RANGE_INVALID");

        verify(discountCodeRepository, never()).save(any());
    }

    @ParameterizedTest
    @ValueSource(ints = {0, -1})
    @DisplayName("createDiscountCode rejects maxUses and maxUsesPerUser non-positive")
    void createDiscountCodeRejectsNonPositiveUsageCaps(int invalidCap) {
        when(discountCodeRepository.existsByCodeIgnoreCase("CAPTEST")).thenReturn(false);

        CreateDiscountCodeRequest reqUses = new CreateDiscountCodeRequest(
                "CAPTEST", DiscountScope.PLATFORM, null, null, null, DiscountType.FIXED, new BigDecimal("50000"),
                new BigDecimal("100000"), null, invalidCap, 1, null, null, true
        );
        assertThatThrownBy(() -> useCase.createDiscountCode(reqUses))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");

        CreateDiscountCodeRequest reqUser = new CreateDiscountCodeRequest(
                "CAPTEST", DiscountScope.PLATFORM, null, null, null, DiscountType.FIXED, new BigDecimal("50000"),
                new BigDecimal("100000"), null, 10, invalidCap, null, null, true
        );
        assertThatThrownBy(() -> useCase.createDiscountCode(reqUser))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("createDiscountCode rejects negative minOrderAmount")
    void createDiscountCodeRejectsNegativeMinOrderAmount() {
        when(discountCodeRepository.existsByCodeIgnoreCase("MINORDER")).thenReturn(false);
        CreateDiscountCodeRequest req = new CreateDiscountCodeRequest(
                "MINORDER", DiscountScope.PLATFORM, null, null, null, DiscountType.FIXED, new BigDecimal("50000"),
                new BigDecimal("-1.00"), null, 10, 1, null, null, true
        );
        assertThatThrownBy(() -> useCase.createDiscountCode(req))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("createDiscountCode with serviceId validates service existence and vendor ownership for VENDOR scope")
    void createDiscountCodeValidatesServiceOwnership() {
        when(discountCodeRepository.existsByCodeIgnoreCase("SERVICECODE")).thenReturn(false);

        // Service not found
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.empty());
        CreateDiscountCodeRequest req = new CreateDiscountCodeRequest(
                "SERVICECODE", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, vendorId, serviceId,
                DiscountType.FIXED, new BigDecimal("50000"),
                new BigDecimal("100000"), null, 10, 1, null, null, true
        );
        assertThatThrownBy(() -> useCase.createDiscountCode(req))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_SERVICE_INVALID")
                .hasMessageContaining("Discount service was not found");

        // Service belongs to another vendor
        UUID otherVendorId = UUID.randomUUID();
        ServiceJpaEntity serviceEntity = new ServiceJpaEntity();
        serviceEntity.setId(serviceId);
        serviceEntity.setVendorId(otherVendorId);
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));

        assertThatThrownBy(() -> useCase.createDiscountCode(req))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_SERVICE_INVALID")
                .hasMessageContaining("Discount service does not belong to the vendor");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("createDiscountCode defaults isActive to true when request.isActive() is null and supports vendor scope sponsor")
    void createDiscountCodeDefaultsIsActiveAndVendorSponsor() {
        when(discountCodeRepository.existsByCodeIgnoreCase("VENDORSPEC")).thenReturn(false);
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        // VENDOR scope without sponsorType defaults to VENDOR sponsor
        CreateDiscountCodeRequest reqVendor = new CreateDiscountCodeRequest(
                "VENDORSPEC", DiscountScope.VENDOR, null, vendorId, null,
                DiscountType.FIXED, new BigDecimal("10000"), new BigDecimal("100000"), null, 10, 1, null, null, null
        );
        DiscountCodeResponse res = useCase.createDiscountCode(reqVendor);
        assertThat(res.isActive()).isTrue();
        assertThat(res.sponsorType()).isEqualTo(DiscountSponsorType.VENDOR);
    }

    @Test
    @DisplayName("updateDiscountCode updates all optional fields when provided")
    void updateDiscountCodeUpdatesAllOptionalFields() {
        DiscountCodeJpaEntity entity = createValidPlatformEntity();
        entity.setDiscountType(DiscountType.PERCENTAGE);
        entity.setDiscountValue(new BigDecimal("10.00"));
        entity.setUsedCount(null); // tests entity.getUsedCount() == null branch

        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(entity));
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        OffsetDateTime start = OffsetDateTime.now().plusDays(1);
        OffsetDateTime end = start.plusDays(15);

        UpdateDiscountCodeRequest req = new UpdateDiscountCodeRequest(
                new BigDecimal("20.00"),
                new BigDecimal("200000.00"),
                new BigDecimal("500000.00"),
                1000,
                3,
                start,
                end,
                false
        );

        DiscountCodeResponse res = useCase.updateDiscountCode(discountId, req);

        assertThat(res.discountValue()).isEqualByComparingTo("20.00");
        assertThat(res.minOrderAmount()).isEqualByComparingTo("200000.00");
        assertThat(res.maxDiscountAmount()).isEqualByComparingTo("500000.00");
        assertThat(res.maxUses()).isEqualTo(1000);
        assertThat(res.maxUsesPerUser()).isEqualTo(3);
        assertThat(res.validFrom()).isEqualTo(start);
        assertThat(res.validTo()).isEqualTo(end);
        assertThat(res.isActive()).isFalse();
    }

    @Test
    @DisplayName("single argument constructor throws IllegalStateException when service lookup needed")
    void singleArgConstructorThrowsWhenServiceLookupNeeded() {
        AdminDiscountCodeUseCase singleArgUseCase = new AdminDiscountCodeUseCase(discountCodeRepository);
        CreateDiscountCodeRequest req = new CreateDiscountCodeRequest(
                "NOSERVICEADMIN", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, serviceId,
                DiscountType.FIXED, new BigDecimal("10000"), new BigDecimal("100000"), null, 10, 1, null, null, true
        );

        assertThatThrownBy(() -> singleArgUseCase.createDiscountCode(req))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("Service ownership lookup is not configured.");
    }
    @Test
    void updateDiscountCodeValidatesInvariants() {
        // Not found
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.empty());
        UpdateDiscountCodeRequest req = new UpdateDiscountCodeRequest(new BigDecimal("60000"), null, null, null, null, null, null, null);
        assertThatThrownBy(() -> useCase.updateDiscountCode(discountId, req))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_NOT_FOUND");

        // maxUses < usedCount
        DiscountCodeJpaEntity entity = createValidPlatformEntity();
        entity.setUsedCount(3);
        entity.setMaxUses(5);
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(entity));

        UpdateDiscountCodeRequest reqLess = new UpdateDiscountCodeRequest(null, null, null, 2, null, null, null, null);
        assertThatThrownBy(() -> useCase.updateDiscountCode(discountId, reqLess))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "MAX_USES_LESS_THAN_USED");

        // maxUses == usedCount (3) -> accepted
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        UpdateDiscountCodeRequest reqEqual = new UpdateDiscountCodeRequest(null, null, null, 3, null, null, null, null);
        DiscountCodeResponse res = useCase.updateDiscountCode(discountId, reqEqual);
        assertThat(res.maxUses()).isEqualTo(3);
        assertThat(res.usedCount()).isEqualTo(3);
        verify(discountCodeRepository).save(entity);
    }

    @Test
    void cannotChangeVendorFundedCompensationAfterItIsIssued() {
        DiscountCodeJpaEntity voucher = createValidPlatformEntity();
        voucher.setCompensationDisruptionId(UUID.randomUUID());
        BigDecimal issuedAmount = voucher.getDiscountValue();
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(voucher));

        var update = new UpdateDiscountCodeRequest(issuedAmount.add(BigDecimal.ONE),
                null, null, null, null, null, null, null);

        assertThatThrownBy(() -> useCase.updateDiscountCode(discountId, update))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");
        assertThat(voucher.getDiscountValue()).isEqualByComparingTo(issuedAmount);
        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("updateDiscountCode blocks editing replacement and personal recipient vouchers completely")
    void updateDiscountCodePreservesReplacementVoucherInvariants() {
        DiscountCodeJpaEntity replacementVoucher = createValidPlatformEntity();
        replacementVoucher.setReplacementSubOrderId(UUID.randomUUID());
        replacementVoucher.setRecipientCustomerId(UUID.randomUUID());
        replacementVoucher.setMaxUses(1);
        replacementVoucher.setMaxUsesPerUser(1);
        replacementVoucher.setDiscountType(DiscountType.FIXED);
        replacementVoucher.setScope(DiscountScope.PLATFORM);
        replacementVoucher.setSponsorType(DiscountSponsorType.PLATFORM);

        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(replacementVoucher));

        UpdateDiscountCodeRequest reqIncreaseUses = new UpdateDiscountCodeRequest(null, null, null, 2, null, null, null, null);
        assertThatThrownBy(() -> useCase.updateDiscountCode(discountId, reqIncreaseUses))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT")
                .hasMessageContaining("Personal and compensation vouchers cannot be edited.");

        // Also blocks toggling isActive on a personal recipient voucher
        DiscountCodeJpaEntity personalVoucher = createValidPlatformEntity();
        personalVoucher.setRecipientCustomerId(UUID.randomUUID());
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(personalVoucher));
        UpdateDiscountCodeRequest reqToggle = new UpdateDiscountCodeRequest(null, null, null, null, null, null, null, false);
        assertThatThrownBy(() -> useCase.updateDiscountCode(discountId, reqToggle))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");

        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("updateDiscountCode blocks Admin from editing VENDOR voucher fields, while allowing isActive toggle")
    void updateDiscountCodeGuardsVendorVoucherEditsAndAllowsToggle() {
        DiscountCodeJpaEntity vendorVoucher = createValidPlatformEntity();
        vendorVoucher.setScope(DiscountScope.VENDOR);
        vendorVoucher.setSponsorType(DiscountSponsorType.VENDOR);
        vendorVoucher.setVendorId(vendorId);

        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(vendorVoucher));

        UpdateDiscountCodeRequest editValue = new UpdateDiscountCodeRequest(
                new BigDecimal("99000.00"), null, null, null, null, null, null, false);
        assertThatThrownBy(() -> useCase.updateDiscountCode(discountId, editValue))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "VENDOR_DISCOUNT_MODIFICATION_FORBIDDEN");
        verify(discountCodeRepository, never()).save(any());

        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        UpdateDiscountCodeRequest toggleOnly = new UpdateDiscountCodeRequest(
                null, null, null, null, null, null, null, false);
        DiscountCodeResponse toggled = useCase.updateDiscountCode(discountId, toggleOnly);
        assertThat(toggled.isActive()).isFalse();
        verify(discountCodeRepository).save(vendorVoucher);
    }

    @Test
    @DisplayName("updateDiscountCode clears optional limits when clear flags are true")
    void updateDiscountCodeClearsOptionalLimits() {
        DiscountCodeJpaEntity entity = createValidPlatformEntity();
        entity.setDiscountType(DiscountType.PERCENTAGE);
        entity.setDiscountValue(new BigDecimal("20.00"));
        entity.setMinOrderAmount(new BigDecimal("200000.00"));
        entity.setMaxDiscountAmount(new BigDecimal("100000.00"));
        entity.setMaxUsesPerUser(2);

        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(entity));
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        UpdateDiscountCodeRequest clearReq = new UpdateDiscountCodeRequest(
                null, null, null, null, null, null, null, null, true, true, true);
        DiscountCodeResponse res = useCase.updateDiscountCode(discountId, clearReq);

        assertThat(res.minOrderAmount()).isNull();
        assertThat(res.maxDiscountAmount()).isNull();
        assertThat(res.maxUsesPerUser()).isNull();
    }

    @Test
    @DisplayName("updateDiscountCode enforces 90% max, FIXED maxCap disallow/clear, and active end date expiry")
    void updateDiscountCodeEnforcesPhuongAnAAndActiveExpiryRules() {
        DiscountCodeJpaEntity pctEntity = createValidPlatformEntity();
        pctEntity.setDiscountType(DiscountType.PERCENTAGE);
        pctEntity.setDiscountValue(new BigDecimal("20.00"));
        pctEntity.setMaxDiscountAmount(null);
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(pctEntity));

        UpdateDiscountCodeRequest to91 = new UpdateDiscountCodeRequest(
                new BigDecimal("91.00"), null, null, null, null, null, null, null);
        assertThatThrownBy(() -> useCase.updateDiscountCode(discountId, to91))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_PERCENTAGE_INVALID");

        // FIXED update with explicit maxDiscountAmount fails
        DiscountCodeJpaEntity legacyFixed = createValidPlatformEntity();
        legacyFixed.setMaxDiscountAmount(new BigDecimal("50000.00"));
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(legacyFixed));

        UpdateDiscountCodeRequest fixedWithCap = new UpdateDiscountCodeRequest(
                null, null, new BigDecimal("40000.00"), null, null, null, null, null);
        assertThatThrownBy(() -> useCase.updateDiscountCode(discountId, fixedWithCap))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_MAX_CAP_NOT_ALLOWED_FOR_FIXED");

        // Legacy FIXED entity updated without maxDiscountAmount clears legacy cap cleanly
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        UpdateDiscountCodeRequest fixedNoCap = new UpdateDiscountCodeRequest(
                new BigDecimal("60000.00"), null, null, null, null, null, null, null);
        DiscountCodeResponse clearedLegacyCap = useCase.updateDiscountCode(discountId, fixedNoCap);
        assertThat(clearedLegacyCap.maxDiscountAmount()).isNull();
        assertThat(clearedLegacyCap.discountValue()).isEqualByComparingTo("60000.00");

        // Active past validTo throws DISCOUNT_EXPIRED_END_DATE; inactive past validTo is allowed
        OffsetDateTime pastFrom = OffsetDateTime.now().minusDays(10);
        OffsetDateTime pastTo = OffsetDateTime.now().minusHours(1);
        DiscountCodeJpaEntity activeFixed = createValidPlatformEntity();
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(activeFixed));
        UpdateDiscountCodeRequest activePastReq = new UpdateDiscountCodeRequest(
                null, null, null, null, null, pastFrom, pastTo, true);
        assertThatThrownBy(() -> useCase.updateDiscountCode(discountId, activePastReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_EXPIRED_END_DATE");

        UpdateDiscountCodeRequest inactivePastReq = new UpdateDiscountCodeRequest(
                null, null, null, null, null, pastFrom, pastTo, false);
        DiscountCodeResponse inactiveSaved = useCase.updateDiscountCode(discountId, inactivePastReq);
        assertThat(inactiveSaved.isActive()).isFalse();
    }

    @Test
    @DisplayName("createDiscountCode supports active PLATFORM categoryId and rejects missing/inactive category, conflict, or VENDOR+category")
    void createDiscountCodeValidatesCategoryScopeRules() {
        UUID categoryId = UUID.randomUUID();
        CategoryJpaEntity activeCategory = CategoryJpaEntity.builder()
                .name("Biển")
                .slug("bien")
                .isActive(true)
                .build();

        when(discountCodeRepository.existsByCodeIgnoreCase("CATBIEN10")).thenReturn(false);
        when(categoryRepository.findById(categoryId)).thenReturn(Optional.of(activeCategory));
        when(discountCodeRepository.save(any(DiscountCodeJpaEntity.class))).thenAnswer(inv -> {
            DiscountCodeJpaEntity e = inv.getArgument(0);
            e.setId(discountId);
            return e;
        });

        CreateDiscountCodeRequest validCatReq = new CreateDiscountCodeRequest(
                "CATBIEN10",
                DiscountScope.PLATFORM,
                DiscountSponsorType.PLATFORM,
                null,
                null,
                DiscountType.PERCENTAGE,
                new BigDecimal("10.00"),
                new BigDecimal("300000.00"),
                new BigDecimal("100000.00"),
                200,
                1,
                null,
                null,
                true,
                categoryId
        );
        DiscountCodeResponse created = useCase.createDiscountCode(validCatReq);
        assertThat(created.categoryId()).isEqualTo(categoryId);
        assertThat(created.scope()).isEqualTo(DiscountScope.PLATFORM);

        // Inactive category in DB -> DISCOUNT_CATEGORY_INACTIVE
        UUID inactiveCatId = UUID.randomUUID();
        CategoryJpaEntity inactiveCategory = CategoryJpaEntity.builder()
                .name("Ẩn")
                .slug("an")
                .isActive(false)
                .build();
        when(discountCodeRepository.existsByCodeIgnoreCase("CATINACTIVE")).thenReturn(false);
        when(categoryRepository.findById(inactiveCatId)).thenReturn(Optional.of(inactiveCategory));
        CreateDiscountCodeRequest inactiveCatReq = new CreateDiscountCodeRequest(
                "CATINACTIVE", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, null,
                DiscountType.FIXED, new BigDecimal("50000.00"), new BigDecimal("100000.00"), null, 50, 1, null, null, true, inactiveCatId
        );
        assertThatThrownBy(() -> useCase.createDiscountCode(inactiveCatReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_CATEGORY_INACTIVE");

        // Missing category in DB -> DISCOUNT_CATEGORY_INVALID
        UUID missingCatId = UUID.randomUUID();
        when(discountCodeRepository.existsByCodeIgnoreCase("CATMISSING")).thenReturn(false);
        when(categoryRepository.findById(missingCatId)).thenReturn(Optional.empty());
        CreateDiscountCodeRequest missingCatReq = new CreateDiscountCodeRequest(
                "CATMISSING", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, null,
                DiscountType.FIXED, new BigDecimal("50000.00"), new BigDecimal("100000.00"), null, 50, 1, null, null, true, missingCatId
        );
        assertThatThrownBy(() -> useCase.createDiscountCode(missingCatReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_CATEGORY_INVALID");

        // Both categoryId and serviceId -> DISCOUNT_SCOPE_CONFLICT
        when(discountCodeRepository.existsByCodeIgnoreCase("CONFLICT1")).thenReturn(false);
        CreateDiscountCodeRequest conflictReq = new CreateDiscountCodeRequest(
                "CONFLICT1", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, serviceId,
                DiscountType.FIXED, new BigDecimal("50000.00"), new BigDecimal("100000.00"), null, 50, 1, null, null, true, categoryId
        );
        assertThatThrownBy(() -> useCase.createDiscountCode(conflictReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_SCOPE_CONFLICT");

        // VENDOR scope with categoryId -> DISCOUNT_CATEGORY_SCOPE_INVALID
        when(discountCodeRepository.existsByCodeIgnoreCase("VENDORCAT")).thenReturn(false);
        CreateDiscountCodeRequest vendorCatReq = new CreateDiscountCodeRequest(
                "VENDORCAT", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, vendorId, null,
                DiscountType.FIXED, new BigDecimal("50000.00"), new BigDecimal("100000.00"), null, 50, 1, null, null, true, categoryId
        );
        assertThatThrownBy(() -> useCase.createDiscountCode(vendorCatReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_CATEGORY_SCOPE_INVALID");
    }

    @Test
    @DisplayName("two-argument constructor succeeds with categoryId when categoryRepository is null and validates serviceId")
    void twoArgConstructorSkipsCategoryLookupAndValidatesService() {
        AdminDiscountCodeUseCase twoArgUseCase = new AdminDiscountCodeUseCase(discountCodeRepository, serviceRepository);
        UUID categoryId = UUID.randomUUID();

        when(discountCodeRepository.existsByCodeIgnoreCase("TWOARG_CAT")).thenReturn(false);
        when(discountCodeRepository.save(any(DiscountCodeJpaEntity.class))).thenAnswer(inv -> {
            DiscountCodeJpaEntity e = inv.getArgument(0);
            e.setId(discountId);
            return e;
        });

        CreateDiscountCodeRequest catReq = new CreateDiscountCodeRequest(
                "TWOARG_CAT", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, null,
                DiscountType.FIXED, new BigDecimal("25000.00"), new BigDecimal("100000.00"), null, 100, 1, null, null, false, categoryId
        );
        DiscountCodeResponse catRes = twoArgUseCase.createDiscountCode(catReq);
        assertThat(catRes.categoryId()).isEqualTo(categoryId);
        assertThat(catRes.isActive()).isFalse();

        ServiceJpaEntity serviceEntity = new ServiceJpaEntity();
        serviceEntity.setId(serviceId);
        serviceEntity.setVendorId(vendorId);
        serviceEntity.setStatus(ServiceStatus.PUBLISHED);
        when(discountCodeRepository.existsByCodeIgnoreCase("TWOARG_SVC")).thenReturn(false);
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));

        CreateDiscountCodeRequest svcReq = new CreateDiscountCodeRequest(
                "TWOARG_SVC", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, vendorId, serviceId,
                DiscountType.FIXED, new BigDecimal("25000.00"), new BigDecimal("100000.00"), null, 100, 1, null, null, true
        );
        DiscountCodeResponse svcRes = twoArgUseCase.createDiscountCode(svcReq);
        assertThat(svcRes.serviceId()).isEqualTo(serviceId);
    }

    @Test
    @DisplayName("createDiscountCode succeeds for PUBLISHED serviceId and rejects unpublished serviceId")
    void createDiscountCodeAllowsValidServiceForPlatformAndMatchingVendor() {
        UUID anotherVendorId = UUID.randomUUID();
        ServiceJpaEntity serviceEntity = new ServiceJpaEntity();
        serviceEntity.setId(serviceId);
        serviceEntity.setVendorId(anotherVendorId);
        serviceEntity.setStatus(ServiceStatus.PUBLISHED);

        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(discountCodeRepository.save(any(DiscountCodeJpaEntity.class))).thenAnswer(inv -> {
            DiscountCodeJpaEntity e = inv.getArgument(0);
            e.setId(discountId);
            return e;
        });

        when(discountCodeRepository.existsByCodeIgnoreCase("PLAT_SVC")).thenReturn(false);
        CreateDiscountCodeRequest platformReq = new CreateDiscountCodeRequest(
                "PLAT_SVC", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, serviceId,
                DiscountType.FIXED, new BigDecimal("30000.00"), new BigDecimal("100000.00"), null, 50, 1, null, null, true
        );
        DiscountCodeResponse platformRes = useCase.createDiscountCode(platformReq);
        assertThat(platformRes.serviceId()).isEqualTo(serviceId);
        assertThat(platformRes.scope()).isEqualTo(DiscountScope.PLATFORM);

        when(discountCodeRepository.existsByCodeIgnoreCase("VEND_SVC")).thenReturn(false);
        CreateDiscountCodeRequest vendorReq = new CreateDiscountCodeRequest(
                "VEND_SVC", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, anotherVendorId, serviceId,
                DiscountType.FIXED, new BigDecimal("30000.00"), new BigDecimal("100000.00"), null, 50, 1, null, null, true
        );
        DiscountCodeResponse vendorRes = useCase.createDiscountCode(vendorReq);
        assertThat(vendorRes.serviceId()).isEqualTo(serviceId);
        assertThat(vendorRes.vendorId()).isEqualTo(anotherVendorId);

        serviceEntity.setStatus(ServiceStatus.DRAFT);
        when(discountCodeRepository.existsByCodeIgnoreCase("DRAFT_SVC")).thenReturn(false);
        CreateDiscountCodeRequest draftReq = new CreateDiscountCodeRequest(
                "DRAFT_SVC", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, serviceId,
                DiscountType.FIXED, new BigDecimal("30000.00"), new BigDecimal("100000.00"), null, 50, 1, null, null, true
        );
        assertThatThrownBy(() -> useCase.createDiscountCode(draftReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_SERVICE_NOT_PUBLISHED");
    }

    @Test
    @DisplayName("admin creating VENDOR code enforces commission-aware percentage cap and active option receivable headroom")
    void createDiscountCodeEnforcesVendorCommissionAndOptionHeadroomWhenWired() {
        CommissionPolicyPort commissionPolicyPort = mock(CommissionPolicyPort.class);
        JpaServiceOptionRepository serviceOptionRepository = mock(JpaServiceOptionRepository.class);
        useCase.setCommissionPolicyPort(commissionPolicyPort);
        useCase.setServiceOptionRepository(serviceOptionRepository);

        when(commissionPolicyPort.resolveCommissionRate(vendorId, null, null)).thenReturn(new BigDecimal("0.25"));
        when(discountCodeRepository.existsByCodeIgnoreCase("VEND75")).thenReturn(false);
        CreateDiscountCodeRequest over74Req = validCreateRequest(
                "VEND75", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, vendorId, DiscountType.PERCENTAGE, new BigDecimal("75"));
        assertThatThrownBy(() -> useCase.createDiscountCode(over74Req))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_PERCENTAGE_EXCEEDS_VENDOR_PAYOUT");

        ServiceJpaEntity publishedSvc = new ServiceJpaEntity();
        publishedSvc.setId(serviceId);
        publishedSvc.setVendorId(vendorId);
        publishedSvc.setStatus(ServiceStatus.PUBLISHED);
        ServiceOptionJpaEntity opt = new ServiceOptionJpaEntity();
        opt.setPrice(new BigDecimal("100000"));
        opt.setStatus(OptionStatus.ACTIVE);

        when(serviceRepository.findByVendorId(vendorId)).thenReturn(List.of(publishedSvc));
        when(serviceOptionRepository.findByServiceIdAndStatusOrderByCreatedAtAsc(serviceId, OptionStatus.ACTIVE))
                .thenReturn(List.of(opt));
        when(discountCodeRepository.existsByCodeIgnoreCase("VENDFIX75K")).thenReturn(false);

        // Net option receivable = 100000 * 0.75 = 75000 -> fixed 75000 rejected
        CreateDiscountCodeRequest overReceivableReq = new CreateDiscountCodeRequest(
                "VENDFIX75K", DiscountScope.VENDOR, DiscountSponsorType.VENDOR, vendorId, null,
                DiscountType.FIXED, new BigDecimal("75000"), new BigDecimal("200000"), null, 10, 1, null, null, true);
        assertThatThrownBy(() -> useCase.createDiscountCode(overReceivableReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_EXCEEDS_VENDOR_RECEIVABLE");
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "-5000"})
    @DisplayName("createDiscountCode rejects non-positive maxDiscountAmount")
    void createDiscountCodeRejectsNonPositiveMaxDiscountAmount(String invalidCap) {
        when(discountCodeRepository.existsByCodeIgnoreCase("BADCAP")).thenReturn(false);
        CreateDiscountCodeRequest req = new CreateDiscountCodeRequest(
                "BADCAP", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, null,
                DiscountType.PERCENTAGE, new BigDecimal("10.00"), BigDecimal.ZERO, new BigDecimal(invalidCap),
                100, 1, null, null, true
        );

        assertThatThrownBy(() -> useCase.createDiscountCode(req))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT");
        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("getDiscountCodes specification builds predicates for all filters and ignores blank or null code")
    @SuppressWarnings("unchecked")
    void getDiscountCodesSpecificationBuildsAndOmitsPredicates() {
        Pageable pageable = PageRequest.of(0, 10);
        UUID categoryId = UUID.randomUUID();
        when(discountCodeRepository.findAll(any(Specification.class), any(Pageable.class)))
                .thenReturn(Page.empty(pageable));

        useCase.getDiscountCodes("  danasea  ", DiscountScope.PLATFORM, vendorId, categoryId, true, pageable);
        useCase.getDiscountCodes("   ", null, null, null, null, pageable);
        useCase.getDiscountCodes(null, null, null, null, null, pageable);

        ArgumentCaptor<Specification<DiscountCodeJpaEntity>> specCaptor = ArgumentCaptor.forClass(Specification.class);
        verify(discountCodeRepository, org.mockito.Mockito.times(3)).findAll(specCaptor.capture(), any(Pageable.class));

        List<Specification<DiscountCodeJpaEntity>> specs = specCaptor.getAllValues();

        // Case 1: all 5 filters present
        Root<DiscountCodeJpaEntity> rootAll = mock(Root.class);
        CriteriaQuery<?> queryAll = mock(CriteriaQuery.class);
        CriteriaBuilder cbAll = mock(CriteriaBuilder.class);
        Path<String> codePath = mock(Path.class);
        Path<Object> scopePath = mock(Path.class);
        Path<Object> vendorPath = mock(Path.class);
        Path<Object> categoryPath = mock(Path.class);
        Path<Object> activePath = mock(Path.class);
        Expression<String> upperExpr = mock(Expression.class);
        Predicate pLike = mock(Predicate.class);
        Predicate pScope = mock(Predicate.class);
        Predicate pVendor = mock(Predicate.class);
        Predicate pCategory = mock(Predicate.class);
        Predicate pActive = mock(Predicate.class);
        Predicate pCombined = mock(Predicate.class);

        doReturn(codePath).when(rootAll).get("code");
        doReturn(scopePath).when(rootAll).get("scope");
        doReturn(vendorPath).when(rootAll).get("vendorId");
        doReturn(categoryPath).when(rootAll).get("categoryId");
        doReturn(activePath).when(rootAll).get("isActive");
        when(cbAll.upper(codePath)).thenReturn(upperExpr);
        when(cbAll.like(upperExpr, "%DANASEA%")).thenReturn(pLike);
        when(cbAll.equal(scopePath, DiscountScope.PLATFORM)).thenReturn(pScope);
        when(cbAll.equal(vendorPath, vendorId)).thenReturn(pVendor);
        when(cbAll.equal(categoryPath, categoryId)).thenReturn(pCategory);
        when(cbAll.equal(activePath, true)).thenReturn(pActive);
        when(cbAll.and(any(Predicate[].class))).thenReturn(pCombined);

        Predicate resultAll = specs.get(0).toPredicate(rootAll, queryAll, cbAll);
        assertThat(resultAll).isSameAs(pCombined);
        verify(cbAll).and(new Predicate[]{pLike, pScope, pVendor, pCategory, pActive});

        // Case 2: blank code ("   ") and null filters -> 0 predicates
        Root<DiscountCodeJpaEntity> rootBlank = mock(Root.class);
        CriteriaQuery<?> queryBlank = mock(CriteriaQuery.class);
        CriteriaBuilder cbBlank = mock(CriteriaBuilder.class);
        Predicate pEmptyBlank = mock(Predicate.class);
        when(cbBlank.and(any(Predicate[].class))).thenReturn(pEmptyBlank);

        Predicate resultBlank = specs.get(1).toPredicate(rootBlank, queryBlank, cbBlank);
        assertThat(resultBlank).isSameAs(pEmptyBlank);
        verify(cbBlank).and(new Predicate[0]);
        verify(cbBlank, never()).like(any(), any(String.class));

        // Case 3: null code and null filters -> 0 predicates
        Root<DiscountCodeJpaEntity> rootNull = mock(Root.class);
        CriteriaQuery<?> queryNull = mock(CriteriaQuery.class);
        CriteriaBuilder cbNull = mock(CriteriaBuilder.class);
        Predicate pEmptyNull = mock(Predicate.class);
        when(cbNull.and(any(Predicate[].class))).thenReturn(pEmptyNull);

        Predicate resultNull = specs.get(2).toPredicate(rootNull, queryNull, cbNull);
        assertThat(resultNull).isSameAs(pEmptyNull);
        verify(cbNull).and(new Predicate[0]);
    }

    @ParameterizedTest(name = "updateDiscountCode forbids admin editing {0} on VENDOR voucher")
    @MethodSource("vendorForbiddenFieldEdits")
    @DisplayName("updateDiscountCode blocks Admin from editing any forbidden field on VENDOR voucher")
    void updateDiscountCodeBlocksAllForbiddenVendorFieldEdits(String fieldName, UpdateDiscountCodeRequest forbiddenReq) {
        DiscountCodeJpaEntity vendorVoucher = createValidPlatformEntity();
        vendorVoucher.setScope(DiscountScope.VENDOR);
        vendorVoucher.setSponsorType(DiscountSponsorType.VENDOR);
        vendorVoucher.setVendorId(vendorId);

        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(vendorVoucher));

        assertThatThrownBy(() -> useCase.updateDiscountCode(discountId, forbiddenReq))
                .as("Editing %s on VENDOR voucher should be forbidden", fieldName)
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "VENDOR_DISCOUNT_MODIFICATION_FORBIDDEN");
        verify(discountCodeRepository, never()).save(any());
    }

    @Test
    @DisplayName("updateDiscountCode allows VENDOR toggle when clear flags are explicitly false and blocks standalone replacement voucher")
    void updateDiscountCodeAllowsVendorToggleWithFalseClearFlagsAndBlocksReplacementAlone() {
        DiscountCodeJpaEntity vendorVoucher = createValidPlatformEntity();
        vendorVoucher.setScope(DiscountScope.VENDOR);
        vendorVoucher.setSponsorType(DiscountSponsorType.VENDOR);
        vendorVoucher.setVendorId(vendorId);

        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(vendorVoucher));
        when(discountCodeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        UpdateDiscountCodeRequest toggleWithFalseFlags = new UpdateDiscountCodeRequest(
                null, null, null, null, null, null, null, false, false, false, false
        );
        DiscountCodeResponse res = useCase.updateDiscountCode(discountId, toggleWithFalseFlags);
        assertThat(res.isActive()).isFalse();

        DiscountCodeJpaEntity replacementOnly = createValidPlatformEntity();
        replacementOnly.setCompensationDisruptionId(null);
        replacementOnly.setRecipientCustomerId(null);
        replacementOnly.setReplacementSubOrderId(UUID.randomUUID());
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(replacementOnly));

        assertThatThrownBy(() -> useCase.updateDiscountCode(discountId, toggleWithFalseFlags))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "INVALID_DISCOUNT")
                .hasMessageContaining("Personal and compensation vouchers cannot be edited.");
    }

    @Test
    @DisplayName("createDiscountCode and updateDiscountCode manage totalBudget, spentBudget, remainingBudget and enforce budget rules")
    void createAndUpdateDiscountCodeBudgetRules() {
        when(discountCodeRepository.existsByCodeIgnoreCase("BUDGET10M")).thenReturn(false);
        when(discountCodeRepository.save(any())).thenAnswer(inv -> {
            DiscountCodeJpaEntity e = inv.getArgument(0);
            if (e.getId() == null) {
                e.setId(discountId);
            }
            return e;
        });

        CreateDiscountCodeRequest createReq = new CreateDiscountCodeRequest(
                "BUDGET10M", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, null,
                DiscountType.FIXED, new BigDecimal("50000"), new BigDecimal("100000"), null,
                500, 1, null, null, true, null, new BigDecimal("10000000"));
        DiscountCodeResponse created = useCase.createDiscountCode(createReq);
        assertThat(created.totalBudget()).isEqualByComparingTo("10000000");
        assertThat(created.spentBudget()).isEqualByComparingTo("0");
        assertThat(created.remainingBudget()).isEqualByComparingTo("10000000");

        when(discountCodeRepository.existsByCodeIgnoreCase("BUDGET_SMALL")).thenReturn(false);
        CreateDiscountCodeRequest fixedBudgetTooSmall = new CreateDiscountCodeRequest(
                "BUDGET_SMALL", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, null,
                DiscountType.FIXED, new BigDecimal("50000"), new BigDecimal("100000"), null,
                10, 1, null, null, true, null, new BigDecimal("40000"));
        assertThatThrownBy(() -> useCase.createDiscountCode(fixedBudgetTooSmall))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_BUDGET_BELOW_MIN_DISCOUNT");

        when(discountCodeRepository.existsByCodeIgnoreCase("BUDGET_CAP_SMALL")).thenReturn(false);
        CreateDiscountCodeRequest pctBudgetTooSmall = new CreateDiscountCodeRequest(
                "BUDGET_CAP_SMALL", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, null,
                DiscountType.PERCENTAGE, new BigDecimal("20"), BigDecimal.ZERO, new BigDecimal("100000"),
                10, 1, null, null, true, null, new BigDecimal("90000"));
        assertThatThrownBy(() -> useCase.createDiscountCode(pctBudgetTooSmall))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "DISCOUNT_BUDGET_BELOW_MAX_CAP");

        DiscountCodeJpaEntity existing = createValidPlatformEntity();
        existing.setTotalBudget(new BigDecimal("500000"));
        existing.setSpentBudget(new BigDecimal("200000"));
        when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(existing));

        UpdateDiscountCodeRequest belowSpentReq = new UpdateDiscountCodeRequest(
                null, null, null, null, null, null, null, null, null, null, null,
                new BigDecimal("150000"), null);
        assertThatThrownBy(() -> useCase.updateDiscountCode(discountId, belowSpentReq))
                .isInstanceOf(InvalidDiscountException.class)
                .hasFieldOrPropertyWithValue("errorCode", "TOTAL_BUDGET_LESS_THAN_SPENT");

        UpdateDiscountCodeRequest raiseBudgetReq = new UpdateDiscountCodeRequest(
                null, null, null, null, null, null, null, null, null, null, null,
                new BigDecimal("800000"), null);
        DiscountCodeResponse raised = useCase.updateDiscountCode(discountId, raiseBudgetReq);
        assertThat(raised.totalBudget()).isEqualByComparingTo("800000");
        assertThat(raised.remainingBudget()).isEqualByComparingTo("600000");

        UpdateDiscountCodeRequest clearBudgetReq = new UpdateDiscountCodeRequest(
                null, null, null, null, null, null, null, null, null, null, null,
                null, true);
        DiscountCodeResponse cleared = useCase.updateDiscountCode(discountId, clearBudgetReq);
        assertThat(cleared.totalBudget()).isNull();
        assertThat(cleared.remainingBudget()).isNull();
    }

    @Test
    @DisplayName("createDiscountCode and updateDiscountCode record structured JSON audit log metadata")
    void discountLifecycleRecordsStructuredJsonAuditLog() {
        AuditLogInternalApi auditApi = mock(AuditLogInternalApi.class);
        useCase.setAuditLogInternalApi(auditApi);

        UUID actorId = UUID.randomUUID();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(actorId.toString(), null, List.of()));

        try {
            when(discountCodeRepository.existsByCodeIgnoreCase("BUDGETLOG")).thenReturn(false);
            when(discountCodeRepository.save(any())).thenAnswer(inv -> {
                DiscountCodeJpaEntity e = inv.getArgument(0);
                if (e.getId() == null) e.setId(discountId);
                return e;
            });

            CreateDiscountCodeRequest createReq = new CreateDiscountCodeRequest(
                    "BUDGETLOG", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, null,
                    DiscountType.FIXED, new BigDecimal("50000"), new BigDecimal("200000"), null,
                    100, 1, null, OffsetDateTime.now().plusDays(14), true, null, new BigDecimal("5000000"));
            useCase.createDiscountCode(createReq);

            ArgumentCaptor<String> metaCaptor = ArgumentCaptor.forClass(String.class);
            verify(auditApi).recordAuditLog(
                    ArgumentMatchers.eq(actorId),
                    ArgumentMatchers.eq("DISCOUNT_CODE_CREATED"),
                    ArgumentMatchers.eq("DISCOUNT_CODE"),
                    ArgumentMatchers.eq(discountId),
                    metaCaptor.capture());

            String createMeta = metaCaptor.getValue();
            assertThat(createMeta).startsWith("{")
                    .contains("\"code\":\"BUDGETLOG\"")
                    .contains("\"scope\":\"PLATFORM\"")
                    .contains("\"totalBudget\":5000000")
                    .contains("\"spentBudget\":0");

            // Update branch: unlimited budget + null spentBudget falls back to 0
            DiscountCodeJpaEntity existing = createValidPlatformEntity();
            existing.setTotalBudget(null);
            existing.setSpentBudget(null);
            existing.setValidTo(OffsetDateTime.now().plusDays(14));
            when(discountCodeRepository.findByIdForUpdate(discountId)).thenReturn(Optional.of(existing));
            useCase.updateDiscountCode(discountId, new UpdateDiscountCodeRequest(
                    null, null, null, null, null, null, null, false, null, null, null));

            ArgumentCaptor<String> updateMetaCaptor = ArgumentCaptor.forClass(String.class);
            verify(auditApi).recordAuditLog(
                    ArgumentMatchers.eq(actorId),
                    ArgumentMatchers.eq("DISCOUNT_CODE_UPDATED"),
                    ArgumentMatchers.eq("DISCOUNT_CODE"),
                    ArgumentMatchers.eq(discountId),
                    updateMetaCaptor.capture());
            assertThat(updateMetaCaptor.getValue())
                    .contains("\"totalBudget\":\"UNLIMITED\"")
                    .contains("\"spentBudget\":0")
                    .contains("\"isActive\":false");

            // Entity with null ID must skip audit recording
            when(discountCodeRepository.existsByCodeIgnoreCase("NOIDLOG")).thenReturn(false);
            org.mockito.Mockito.doAnswer(inv -> inv.getArgument(0)).when(discountCodeRepository).save(any());
            CreateDiscountCodeRequest noIdReq = new CreateDiscountCodeRequest(
                    "NOIDLOG", DiscountScope.PLATFORM, DiscountSponsorType.PLATFORM, null, null,
                    DiscountType.FIXED, new BigDecimal("50000"), new BigDecimal("200000"), null,
                    100, 1, null, OffsetDateTime.now().plusDays(14), true, null, null);
            useCase.createDiscountCode(noIdReq);
            verify(auditApi, org.mockito.Mockito.times(1)).recordAuditLog(
                    ArgumentMatchers.eq(actorId),
                    ArgumentMatchers.eq("DISCOUNT_CODE_CREATED"),
                    ArgumentMatchers.eq("DISCOUNT_CODE"),
                    any(),
                    any());
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    private static Stream<Arguments> vendorForbiddenFieldEdits() {
        OffsetDateTime now = OffsetDateTime.now();
        return Stream.of(
                Arguments.of("discountValue", new UpdateDiscountCodeRequest(
                        new BigDecimal("99000.00"), null, null, null, null, null, null, null, null, null, null)),
                Arguments.of("minOrderAmount", new UpdateDiscountCodeRequest(
                        null, new BigDecimal("100000.00"), null, null, null, null, null, null, null, null, null)),
                Arguments.of("maxDiscountAmount", new UpdateDiscountCodeRequest(
                        null, null, new BigDecimal("50000.00"), null, null, null, null, null, null, null, null)),
                Arguments.of("maxUses", new UpdateDiscountCodeRequest(
                        null, null, null, 200, null, null, null, null, null, null, null)),
                Arguments.of("maxUsesPerUser", new UpdateDiscountCodeRequest(
                        null, null, null, null, 3, null, null, null, null, null, null)),
                Arguments.of("validFrom", new UpdateDiscountCodeRequest(
                        null, null, null, null, null, now.plusDays(1), null, null, null, null, null)),
                Arguments.of("validTo", new UpdateDiscountCodeRequest(
                        null, null, null, null, null, null, now.plusDays(10), null, null, null, null)),
                Arguments.of("clearMinOrderAmount", new UpdateDiscountCodeRequest(
                        null, null, null, null, null, null, null, null, true, false, false)),
                Arguments.of("clearMaxDiscountAmount", new UpdateDiscountCodeRequest(
                        null, null, null, null, null, null, null, null, false, true, false)),
                Arguments.of("clearMaxUsesPerUser", new UpdateDiscountCodeRequest(
                        null, null, null, null, null, null, null, null, false, false, true)),
                Arguments.of("totalBudget", new UpdateDiscountCodeRequest(
                        null, null, null, null, null, null, null, null, null, null, null,
                        new BigDecimal("1000000.00"), false)),
                Arguments.of("clearTotalBudget", new UpdateDiscountCodeRequest(
                        null, null, null, null, null, null, null, null, null, null, null,
                        null, true))
        );
    }

    private DiscountCodeJpaEntity createValidPlatformEntity() {
        DiscountCodeJpaEntity entity = new DiscountCodeJpaEntity();
        entity.setId(discountId);
        entity.setCode("DANASEA2026");
        entity.setScope(DiscountScope.PLATFORM);
        entity.setSponsorType(DiscountSponsorType.PLATFORM);
        entity.setDiscountType(DiscountType.FIXED);
        entity.setDiscountValue(new BigDecimal("50000.00"));
        entity.setMinOrderAmount(new BigDecimal("100000.00"));
        entity.setMaxUses(500);
        entity.setUsedCount(0);
        entity.setMaxUsesPerUser(1);
        entity.setIsActive(true);
        return entity;
    }

    private CreateDiscountCodeRequest validCreateRequest(String code, DiscountScope scope, DiscountSponsorType sponsor, UUID vId, DiscountType type, BigDecimal value) {
        BigDecimal minOrder = type == DiscountType.FIXED ? new BigDecimal("100000.00") : BigDecimal.ZERO;
        return new CreateDiscountCodeRequest(
                code, scope, sponsor, vId, null, type, value,
                minOrder, null, 100, 2, null, null, true
        );
    }

    private static <T> T argThat(ArgumentMatcher<T> matcher) {
        return ArgumentMatchers.argThat(matcher);
    }
}
