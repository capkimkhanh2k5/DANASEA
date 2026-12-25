package com.danasea.backend.modules.service.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.danasea.backend.modules.service.application.dtos.ServiceResult;
import com.danasea.backend.modules.service.domain.exceptions.ActiveFlashSaleOptionLockedException;
import com.danasea.backend.modules.service.domain.exceptions.ServiceNotFoundException;
import com.danasea.backend.modules.service.domain.exceptions.UnauthorizedServiceAccessException;
import com.danasea.backend.modules.service.domain.exceptions.VendorNotApprovedException;
import com.danasea.backend.modules.service.domain.models.Service;
import com.danasea.backend.modules.service.domain.models.ServiceStatus;
import com.danasea.backend.modules.service.domain.ports.ActiveFlashSaleOptionPort;
import com.danasea.backend.modules.service.domain.ports.ServiceImageRepositoryPort;
import com.danasea.backend.modules.service.domain.ports.ServiceRepositoryPort;
import com.danasea.backend.modules.service.domain.ports.VendorPort;
import com.danasea.backend.modules.vendor.domain.models.Vendor;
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
@DisplayName("PauseServiceUseCase Tests")
class PauseServiceUseCaseTest {

    @Mock private ServiceRepositoryPort serviceRepository;
    @Mock private ServiceImageRepositoryPort serviceImageRepository;
    @Mock private VendorPort vendorPort;
    @Mock private ActiveFlashSaleOptionPort activeFlashSaleOptionPort;

    private PauseServiceUseCase useCase;
    private UUID userId;
    private UUID vendorId;
    private UUID serviceId;

    @BeforeEach
    void setUp() {
        useCase = new PauseServiceUseCase(serviceRepository, serviceImageRepository, vendorPort, activeFlashSaleOptionPort);
        userId = UUID.randomUUID();
        vendorId = UUID.randomUUID();
        serviceId = UUID.randomUUID();
    }

    @Test
    @DisplayName("Missing vendor throws VendorNotApprovedException")
    void pauseMissingVendorThrows() {
        when(vendorPort.findByUserId(userId)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> useCase.execute(userId, serviceId))
                .isInstanceOf(VendorNotApprovedException.class);
        verifyNoInteractions(serviceRepository, serviceImageRepository, activeFlashSaleOptionPort);
    }

    @Test
    @DisplayName("Missing service throws ServiceNotFoundException")
    void pauseMissingServiceThrows() {
        Vendor vendor = new Vendor();
        vendor.setId(vendorId);
        when(vendorPort.findByUserId(userId)).thenReturn(Optional.of(vendor));
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> useCase.execute(userId, serviceId))
                .isInstanceOf(ServiceNotFoundException.class);
        verifyNoInteractions(serviceImageRepository, activeFlashSaleOptionPort);
    }

    @Test
    @DisplayName("Non-owner throws UnauthorizedServiceAccessException")
    void pauseOtherVendorServiceThrows() {
        Vendor vendor = new Vendor();
        vendor.setId(vendorId);
        Service other = Service.builder()
                .id(serviceId)
                .vendorId(UUID.randomUUID())
                .status(ServiceStatus.PUBLISHED)
                .build();
        when(vendorPort.findByUserId(userId)).thenReturn(Optional.of(vendor));
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(other));

        assertThatThrownBy(() -> useCase.execute(userId, serviceId))
                .isInstanceOf(UnauthorizedServiceAccessException.class);
        verify(serviceRepository, never()).save(any());
    }

    @Test
    @DisplayName("Active ENABLED Flash Sale blocks pausing service with FLASH_SALE_ACTIVE_SERVICE_LOCKED")
    void pauseBlockedDuringActiveEnabledFlashSale() {
        Vendor vendor = new Vendor();
        vendor.setId(vendorId);
        Service published = Service.builder()
                .id(serviceId)
                .vendorId(vendorId)
                .status(ServiceStatus.PUBLISHED)
                .build();
        when(vendorPort.findByUserId(userId)).thenReturn(Optional.of(vendor));
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(published));
        when(activeFlashSaleOptionPort.hasActiveEnabledFlashSaleForService(serviceId)).thenReturn(true);

        assertThatThrownBy(() -> useCase.execute(userId, serviceId))
                .isInstanceOf(ActiveFlashSaleOptionLockedException.class)
                .hasFieldOrPropertyWithValue("errorCode", "FLASH_SALE_ACTIVE_SERVICE_LOCKED");
        verify(serviceRepository, never()).save(any());
    }

    @Test
    @DisplayName("No active Flash Sale allows pausing PUBLISHED service")
    void pauseSucceedsWhenNoActiveFlashSale() {
        Vendor vendor = new Vendor();
        vendor.setId(vendorId);
        Service published = Service.builder()
                .id(serviceId)
                .vendorId(vendorId)
                .name("Snorkeling")
                .status(ServiceStatus.PUBLISHED)
                .build();
        when(vendorPort.findByUserId(userId)).thenReturn(Optional.of(vendor));
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(published));
        when(activeFlashSaleOptionPort.hasActiveEnabledFlashSaleForService(serviceId)).thenReturn(false);
        when(serviceRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(serviceImageRepository.findByServiceId(serviceId)).thenReturn(List.of());

        ServiceResult res = useCase.execute(userId, serviceId);
        assertThat(res.status()).isEqualTo(ServiceStatus.PAUSED);
    }

    @Test
    @DisplayName("3-arg constructor skips Flash Sale guard cleanly when port is null")
    void threeArgConstructorPausesWithoutGuard() {
        PauseServiceUseCase unguardedUseCase = new PauseServiceUseCase(serviceRepository, serviceImageRepository, vendorPort);
        Vendor vendor = new Vendor();
        vendor.setId(vendorId);
        Service published = Service.builder()
                .id(serviceId)
                .vendorId(vendorId)
                .name("Kayak")
                .status(ServiceStatus.PUBLISHED)
                .build();
        when(vendorPort.findByUserId(userId)).thenReturn(Optional.of(vendor));
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(published));
        when(serviceRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(serviceImageRepository.findByServiceId(serviceId)).thenReturn(List.of());

        ServiceResult res = unguardedUseCase.execute(userId, serviceId);
        assertThat(res.status()).isEqualTo(ServiceStatus.PAUSED);
    }
}
