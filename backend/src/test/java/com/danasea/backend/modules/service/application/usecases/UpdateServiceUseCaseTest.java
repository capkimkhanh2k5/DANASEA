package com.danasea.backend.modules.service.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.danasea.backend.modules.service.application.dtos.ServiceResult;
import com.danasea.backend.modules.service.application.dtos.UpdateServiceCommand;
import com.danasea.backend.modules.service.domain.exceptions.ActiveFlashSaleOptionLockedException;
import com.danasea.backend.modules.service.domain.exceptions.UnauthorizedServiceAccessException;
import com.danasea.backend.modules.service.domain.models.Category;
import com.danasea.backend.modules.service.domain.models.Service;
import com.danasea.backend.modules.service.domain.models.ServiceStatus;
import com.danasea.backend.modules.service.domain.ports.ActiveFlashSaleOptionPort;
import com.danasea.backend.modules.service.domain.ports.CategoryRepositoryPort;
import com.danasea.backend.modules.service.domain.ports.ServiceImageRepositoryPort;
import com.danasea.backend.modules.service.domain.ports.ServiceRepositoryPort;
import com.danasea.backend.modules.service.domain.ports.VendorPort;
import com.danasea.backend.modules.vendor.domain.models.Vendor;
import com.danasea.backend.modules.vendor.domain.models.VerificationStatus;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
@DisplayName("UpdateServiceUseCase Tests")
class UpdateServiceUseCaseTest {

    @Mock private ServiceRepositoryPort serviceRepository;
    @Mock private CategoryRepositoryPort categoryRepository;
    @Mock private ServiceImageRepositoryPort serviceImageRepository;
    @Mock private VendorPort vendorPort;
    @Mock private ActiveFlashSaleOptionPort activeFlashSaleOptionPort;

    private UpdateServiceUseCase useCase;

    private final UUID userId = UUID.randomUUID();
    private final UUID vendorId = UUID.randomUUID();
    private final UUID otherVendorId = UUID.randomUUID();
    private final UUID serviceId = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        useCase = new UpdateServiceUseCase(serviceRepository, categoryRepository, serviceImageRepository, vendorPort);
    }

    private Vendor vendor(UUID id) {
        Vendor v = new Vendor();
        v.setId(id);
        v.setUserId(userId);
        v.setVerificationStatus(VerificationStatus.APPROVED);
        return v;
    }

    private Service serviceWithStatus(UUID ownerId, ServiceStatus status) {
        return Service.builder()
                .id(serviceId)
                .vendorId(ownerId)
                .name("Old Name")
                .status(status)
                .build();
    }

    private UpdateServiceCommand cmd(String name) {
        return new UpdateServiceCommand(
                userId, serviceId, null, name, null, null, null,
                null, null, null, null, null, null, null, null, null, null, null
        );
    }

    @Test
    @DisplayName("✅ Sửa khi DRAFT → thành công, status giữ nguyên DRAFT")
    void update_draft_success() {
        Service draft = serviceWithStatus(vendorId, ServiceStatus.DRAFT);
        Service saved = serviceWithStatus(vendorId, ServiceStatus.DRAFT);
        saved.setName("New Name");

        when(vendorPort.findByUserId(userId)).thenReturn(Optional.of(vendor(vendorId)));
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(draft));
        when(serviceRepository.save(any())).thenReturn(saved);
        when(serviceImageRepository.findByServiceId(any())).thenReturn(List.of());

        ServiceResult result = useCase.execute(cmd("New Name"));

        assertThat(result.status()).isEqualTo(ServiceStatus.DRAFT);
        verify(serviceRepository).save(any());
    }

    @Test
    @DisplayName("✅ Sửa khi PUBLISHED → tự động chuyển về PENDING_REVIEW")
    void update_published_transitionsToPendingReview() {
        Service published = serviceWithStatus(vendorId, ServiceStatus.PUBLISHED);
        Service saved = serviceWithStatus(vendorId, ServiceStatus.PENDING_REVIEW);

        when(vendorPort.findByUserId(userId)).thenReturn(Optional.of(vendor(vendorId)));
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(published));
        when(serviceRepository.save(any())).thenAnswer(inv -> {
            Service s = inv.getArgument(0);
            assertThat(s.getStatus()).isEqualTo(ServiceStatus.PENDING_REVIEW);
            return saved;
        });
        when(serviceImageRepository.findByServiceId(any())).thenReturn(List.of());

        ServiceResult result = useCase.execute(cmd("Updated Name"));

        assertThat(result.status()).isEqualTo(ServiceStatus.PENDING_REVIEW);
    }

    @Test
    @DisplayName("❌ Vendor A sửa dịch vụ của Vendor B → UnauthorizedServiceAccessException (403)")
    void update_wrongVendor_throwsForbidden() {
        // Service belongs to otherVendorId, but user is vendor
        Service serviceOfOther = serviceWithStatus(otherVendorId, ServiceStatus.DRAFT);

        when(vendorPort.findByUserId(userId)).thenReturn(Optional.of(vendor(vendorId)));
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceOfOther));

        assertThatThrownBy(() -> useCase.execute(cmd("Hacked Name")))
                .isInstanceOf(UnauthorizedServiceAccessException.class);
    }

    @Test
    @DisplayName("Active CATEGORY Flash Sale locks changing categoryId while allowing same categoryId or unlocked update")
    void activeCategoryFlashSaleLocksCategoryMutation() {
        UpdateServiceUseCase guardedUseCase = new UpdateServiceUseCase(
                serviceRepository, categoryRepository, serviceImageRepository, vendorPort, activeFlashSaleOptionPort);
        UUID currentCategoryId = UUID.randomUUID();
        UUID nextCategoryId = UUID.randomUUID();

        Service service = Service.builder()
                .id(serviceId)
                .vendorId(vendorId)
                .categoryId(currentCategoryId)
                .name("Parasailing")
                .status(ServiceStatus.PUBLISHED)
                .build();

        when(vendorPort.findByUserId(userId)).thenReturn(Optional.of(vendor(vendorId)));
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(service));

        UpdateServiceCommand changeCategoryCmd = new UpdateServiceCommand(
                userId, serviceId, nextCategoryId, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null, null
        );
        when(activeFlashSaleOptionPort.hasActiveEnabledCategoryFlashSaleForService(serviceId)).thenReturn(true);

        assertThatThrownBy(() -> guardedUseCase.execute(changeCategoryCmd))
                .isInstanceOf(ActiveFlashSaleOptionLockedException.class)
                .hasFieldOrPropertyWithValue("errorCode", "FLASH_SALE_ACTIVE_SERVICE_LOCKED");

        // Keeping same categoryId is allowed even while CATEGORY campaign is active
        Category activeCat = Category.builder().id(currentCategoryId).name("Air").slug("air").isActive(true).build();
        when(categoryRepository.findById(currentCategoryId)).thenReturn(Optional.of(activeCat));
        when(serviceRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(serviceImageRepository.findByServiceId(serviceId)).thenReturn(List.of());

        UpdateServiceCommand sameCategoryCmd = new UpdateServiceCommand(
                userId, serviceId, currentCategoryId, "Renamed", null, null, null,
                null, null, null, null, null, null, null, null, null, null, null
        );
        ServiceResult sameRes = guardedUseCase.execute(sameCategoryCmd);
        assertThat(sameRes.categoryId()).isEqualTo(currentCategoryId);

        // Switching categoryId succeeds once no active CATEGORY Flash Sale covers the service
        Category nextCat = Category.builder().id(nextCategoryId).name("Sea").slug("sea").isActive(true).build();
        when(activeFlashSaleOptionPort.hasActiveEnabledCategoryFlashSaleForService(serviceId)).thenReturn(false);
        when(categoryRepository.findById(nextCategoryId)).thenReturn(Optional.of(nextCat));
        service.setStatus(ServiceStatus.DRAFT);

        ServiceResult changedRes = guardedUseCase.execute(changeCategoryCmd);
        assertThat(changedRes.categoryId()).isEqualTo(nextCategoryId);
    }
}
