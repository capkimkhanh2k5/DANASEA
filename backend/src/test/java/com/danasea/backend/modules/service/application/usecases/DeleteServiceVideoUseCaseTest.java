package com.danasea.backend.modules.service.application.usecases;

import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

import com.danasea.backend.modules.service.application.ports.FileStoragePort;
import com.danasea.backend.modules.service.domain.exceptions.ServiceNotFoundException;
import com.danasea.backend.modules.service.domain.exceptions.UnauthorizedServiceAccessException;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class DeleteServiceVideoUseCaseTest {

    private final JpaServiceRepository services = mock(JpaServiceRepository.class);
    private final FileStoragePort storage = mock(FileStoragePort.class);
    private final DeleteServiceVideoUseCase useCase = new DeleteServiceVideoUseCase(services, storage);
    private final UUID serviceId = UUID.randomUUID();
    private final UUID ownerId = UUID.randomUUID();
    private ServiceJpaEntity service;

    @BeforeEach
    void setUp() {
        service = new ServiceJpaEntity();
        service.setId(serviceId);
        service.setVendorId(ownerId);
        service.setVideoUrl("https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/promo.mp4");
        when(services.findByIdForUpdate(serviceId)).thenReturn(Optional.of(service));
    }

    @Test
    void deletesDbReferenceBeforeRemovingCloudinaryVideo() {
        useCase.execute(serviceId, ownerId);

        assertThat(service.getVideoUrl()).isNull();
        InOrder order = inOrder(services, storage);
        order.verify(services).save(service);
        order.verify(storage).deleteFile("https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/promo.mp4");
    }

    @Test
    void returnsSilentlyWhenServiceHasNoVideo() {
        service.setVideoUrl(null);
        useCase.execute(serviceId, ownerId);

        verify(services, never()).save(any());
        verifyNoInteractions(storage);
    }

    @Test
    void rejectsMissingService() {
        when(services.findByIdForUpdate(serviceId)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> useCase.execute(serviceId, ownerId))
                .isInstanceOf(ServiceNotFoundException.class);
        verifyNoInteractions(storage);
    }

    @Test
    void rejectsNonOwnerVendor() {
        assertThatThrownBy(() -> useCase.execute(serviceId, UUID.randomUUID()))
                .isInstanceOf(UnauthorizedServiceAccessException.class);
        verify(services, never()).save(any());
        verifyNoInteractions(storage);
    }
}
