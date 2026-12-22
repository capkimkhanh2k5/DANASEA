package com.danasea.backend.modules.service.application.usecases;

import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockMultipartFile;

import com.danasea.backend.modules.service.application.ports.FileStoragePort;
import com.danasea.backend.modules.service.domain.exceptions.InvalidFileTypeException;
import com.danasea.backend.modules.service.domain.exceptions.ServiceNotFoundException;
import com.danasea.backend.modules.service.domain.exceptions.UnauthorizedServiceAccessException;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class UploadServiceVideoUseCaseTest {

    @Mock
    private JpaServiceRepository serviceRepository;

    @Mock
    private FileStoragePort fileStoragePort;

    private UploadServiceVideoUseCase useCase;
    private UUID serviceId;
    private UUID vendorId;
    private ServiceJpaEntity serviceEntity;

    @BeforeEach
    void setUp() {
        useCase = new UploadServiceVideoUseCase(serviceRepository, fileStoragePort);
        serviceId = UUID.randomUUID();
        vendorId = UUID.randomUUID();

        serviceEntity = new ServiceJpaEntity();
        serviceEntity.setId(serviceId);
        serviceEntity.setVendorId(vendorId);
        serviceEntity.setName("Lặn Ngắm San Hô Sơn Trà");
    }

    @Test
    void uploadsValidMp4AndSavesServiceVideoUrl() throws Exception {
        byte[] bytes = mp4Bytes();
        MockMultipartFile file = new MockMultipartFile("file", "promo.mp4", "video/mp4", bytes);
        String uploadedUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/promo.mp4";

        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(fileStoragePort.uploadFile(any(), eq("promo.mp4"), eq("services/" + serviceId + "/videos")))
                .thenReturn(uploadedUrl);

        String result = useCase.execute(serviceId, vendorId, file);

        assertEquals(uploadedUrl, result);
        assertEquals(uploadedUrl, serviceEntity.getVideoUrl());
        verify(serviceRepository).save(serviceEntity);
        verify(fileStoragePort, never()).deleteFile(anyString());
    }

    @Test
    void uploadsValidWebmAndDeletesPreviousVideo() {
        String previousUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/old.mp4";
        String newUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v2/services/new.webm";
        serviceEntity.setVideoUrl(previousUrl);

        MockMultipartFile file = new MockMultipartFile("file", "new.webm", "video/webm", webmBytes());
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(fileStoragePort.uploadFile(any(), eq("new.webm"), eq("services/" + serviceId + "/videos")))
                .thenReturn(newUrl);

        String result = useCase.execute(serviceId, vendorId, file);

        assertEquals(newUrl, result);
        verify(serviceRepository).save(serviceEntity);
        verify(fileStoragePort).deleteFile(previousUrl);
    }

    @Test
    void toleratesDeleteFailureForPreviousVideoAfterSavingNewOne() {
        String previousUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/old.mp4";
        String newUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v2/services/new.mp4";
        serviceEntity.setVideoUrl(previousUrl);

        MockMultipartFile file = new MockMultipartFile("file", "new.mp4", "video/mp4", mp4Bytes());
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(fileStoragePort.uploadFile(any(), eq("new.mp4"), anyString())).thenReturn(newUrl);
        doThrow(new RuntimeException("transient failure")).when(fileStoragePort).deleteFile(previousUrl);

        String result = useCase.execute(serviceId, vendorId, file);

        assertEquals(newUrl, result);
        verify(serviceRepository).save(serviceEntity);
    }

    @Test
    void rejectsSpoofedContentSignatureOrDisallowedMime() {
        MockMultipartFile spoofed = new MockMultipartFile(
                "file", "fake.mp4", "video/mp4", "<html>not-a-video</html>".getBytes()
        );
        MockMultipartFile imageFile = new MockMultipartFile(
                "file", "photo.jpg", "image/jpeg", new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF}
        );

        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));

        assertThrows(InvalidFileTypeException.class, () -> useCase.execute(serviceId, vendorId, spoofed));
        assertThrows(InvalidFileTypeException.class, () -> useCase.execute(serviceId, vendorId, imageFile));
        verifyNoInteractions(fileStoragePort);
        verify(serviceRepository, never()).save(any());
    }

    @Test
    void rejectsOversizedVideoOver30Mb() {
        MockMultipartFile hugeFile = mock(MockMultipartFile.class);
        when(hugeFile.isEmpty()).thenReturn(false);
        when(hugeFile.getContentType()).thenReturn("video/mp4");
        when(hugeFile.getSize()).thenReturn(31L * 1024 * 1024);

        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));

        assertThrows(InvalidFileTypeException.class, () -> useCase.execute(serviceId, vendorId, hugeFile));
        verifyNoInteractions(fileStoragePort);
        verify(serviceRepository, never()).save(any());
    }

    @Test
    void throwsNotFoundWhenServiceMissing() {
        MockMultipartFile file = new MockMultipartFile("file", "promo.mp4", "video/mp4", mp4Bytes());
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.empty());

        assertThrows(ServiceNotFoundException.class, () -> useCase.execute(serviceId, vendorId, file));
        verifyNoInteractions(fileStoragePort);
    }

    @Test
    void throwsUnauthorizedWhenVendorDoesNotOwnService() {
        MockMultipartFile file = new MockMultipartFile("file", "promo.mp4", "video/mp4", mp4Bytes());
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));

        assertThrows(UnauthorizedServiceAccessException.class,
                () -> useCase.execute(serviceId, UUID.randomUUID(), file));
        verifyNoInteractions(fileStoragePort);
        verify(serviceRepository, never()).save(any());
    }

    private byte[] mp4Bytes() {
        return new byte[] {0, 0, 0, 24, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm'};
    }

    private byte[] webmBytes() {
        return new byte[] {0x1A, 0x45, (byte) 0xDF, (byte) 0xA3, 0x01, 0x00, 0x00, 0x00};
    }
}
