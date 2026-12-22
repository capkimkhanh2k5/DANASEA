package com.danasea.backend.modules.service.application.usecases;

import java.nio.file.Path;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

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

    private final TransactionTemplate transactionTemplate = new TransactionTemplate() {
        @Override
        public <T> T execute(TransactionCallback<T> action) {
            return action.doInTransaction(null);
        }
    };

    private UploadServiceVideoUseCase useCase;
    private UUID serviceId;
    private UUID vendorId;
    private ServiceJpaEntity serviceEntity;

    @BeforeEach
    void setUp() {
        useCase = new UploadServiceVideoUseCase(serviceRepository, fileStoragePort, transactionTemplate);
        serviceId = UUID.randomUUID();
        vendorId = UUID.randomUUID();

        serviceEntity = new ServiceJpaEntity();
        serviceEntity.setId(serviceId);
        serviceEntity.setVendorId(vendorId);
        serviceEntity.setName("Lặn Ngắm San Hô Sơn Trà");
    }

    @Test
    void uploadsValidMp4ViaStreamAndSavesServiceVideoUrl() {
        byte[] bytes = mp4Bytes();
        MockMultipartFile file = new MockMultipartFile("file", "promo.mp4", "video/mp4", bytes);
        String uploadedUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/promo.mp4";

        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(fileStoragePort.uploadVideo(any(Path.class), eq("promo.mp4"), eq("services/" + serviceId + "/videos")))
                .thenReturn(uploadedUrl);

        String result = useCase.execute(serviceId, vendorId, file);

        assertEquals(uploadedUrl, result);
        assertEquals(uploadedUrl, serviceEntity.getVideoUrl());
        verify(serviceRepository).save(serviceEntity);
        verify(fileStoragePort, never()).deleteFile(anyString());
        verify(fileStoragePort, never()).uploadFile(any(), any(), any());
    }

    @Test
    void doesNotMaterializeFullByteArrayIntoHeapDuringVideoValidation() throws Exception {
        MultipartFile file = mock(MultipartFile.class);
        when(file.isEmpty()).thenReturn(false);
        when(file.getContentType()).thenReturn("video/mp4");
        when(file.getSize()).thenReturn((long) mp4Bytes().length);
        when(file.getInputStream()).thenReturn(new java.io.ByteArrayInputStream(mp4Bytes()));
        when(file.getOriginalFilename()).thenReturn("clip.mp4");

        String uploadedUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/clip.mp4";
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(fileStoragePort.uploadVideo(any(Path.class), eq("clip.mp4"), eq("services/" + serviceId + "/videos")))
                .thenReturn(uploadedUrl);

        String result = useCase.execute(serviceId, vendorId, file);

        assertEquals(uploadedUrl, result);
        verify(file, never()).getBytes();
    }

    @Test
    void uploadsValidWebmAndDeletesPreviousVideo() {
        String previousUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/old.mp4";
        String newUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v2/services/new.webm";
        serviceEntity.setVideoUrl(previousUrl);

        MockMultipartFile file = new MockMultipartFile("file", "new.webm", "video/webm", webmBytes());
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(fileStoragePort.uploadVideo(any(Path.class), eq("new.webm"), eq("services/" + serviceId + "/videos")))
                .thenReturn(newUrl);

        String result = useCase.execute(serviceId, vendorId, file);

        assertEquals(newUrl, result);
        verify(serviceRepository).save(serviceEntity);
        verify(fileStoragePort).deleteFile(previousUrl);
    }

    @Test
    void acceptsLegacyQuicktimeAtomsWideAndMoovWithoutFtyp() {
        byte[] wideMov = new byte[] {0, 0, 0, 8, 'w', 'i', 'd', 'e', 0, 0, 0, 24};
        MockMultipartFile file = new MockMultipartFile("file", "legacy.mov", "video/quicktime", wideMov);
        String uploadedUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/legacy.mov";

        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(fileStoragePort.uploadVideo(any(Path.class), eq("legacy.mov"), anyString()))
                .thenReturn(uploadedUrl);

        assertEquals(uploadedUrl, useCase.execute(serviceId, vendorId, file));
    }

    @Test
    void rejectsAudioOnlyM4aDisguisedAsMp4OrQuicktime() {
        byte[] m4a = new byte[] {0, 0, 0, 24, 'f', 't', 'y', 'p', 'M', '4', 'A', ' '};
        MockMultipartFile mp4Attempt = new MockMultipartFile("file", "audio.mp4", "video/mp4", m4a);
        MockMultipartFile movAttempt = new MockMultipartFile("file", "audio.mov", "video/quicktime", m4a);

        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));

        assertThrows(InvalidFileTypeException.class, () -> useCase.execute(serviceId, vendorId, mp4Attempt));
        assertThrows(InvalidFileTypeException.class, () -> useCase.execute(serviceId, vendorId, movAttempt));
        verifyNoInteractions(fileStoragePort);
    }

    @Test
    void cleansUpNewlyUploadedVideoIfDatabasePersistFails() {
        String uploadedUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v2/services/new.mp4";
        MockMultipartFile file = new MockMultipartFile("file", "new.mp4", "video/mp4", mp4Bytes());

        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(fileStoragePort.uploadVideo(any(Path.class), eq("new.mp4"), anyString())).thenReturn(uploadedUrl);
        when(serviceRepository.save(serviceEntity)).thenThrow(new RuntimeException("DB commit failed"));

        assertThrows(RuntimeException.class, () -> useCase.execute(serviceId, vendorId, file));
        verify(fileStoragePort).deleteFile(uploadedUrl);
    }

    @Test
    void toleratesDeleteFailureForPreviousVideoAfterSavingNewOne() {
        String previousUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/old.mp4";
        String newUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v2/services/new.mp4";
        serviceEntity.setVideoUrl(previousUrl);

        MockMultipartFile file = new MockMultipartFile("file", "new.mp4", "video/mp4", mp4Bytes());
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(fileStoragePort.uploadVideo(any(Path.class), eq("new.mp4"), anyString())).thenReturn(newUrl);
        doThrow(new RuntimeException("transient failure")).when(fileStoragePort).deleteFile(previousUrl);

        String result = useCase.execute(serviceId, vendorId, file);

        assertEquals(newUrl, result);
        verify(serviceRepository).save(serviceEntity);
    }

    @Test
    void preparesSignedDirectUploadForServiceOwner() {
        var sig = new FileStoragePort.VideoUploadSignature(
                "xmxguqpi",
                "api-key",
                1790000000L,
                "services/" + serviceId + "/videos",
                "ac_none,c_limit,fps_30,q_auto:good,vc_auto,w_720/mp4",
                true,
                "mp4,webm,mov",
                "signed-hash",
                "https://api.cloudinary.com/v1_1/xmxguqpi/video/upload"
        );
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(fileStoragePort.createSignedVideoUpload("services/" + serviceId + "/videos")).thenReturn(sig);

        var result = useCase.prepareDirectUpload(serviceId, vendorId);

        assertEquals(sig, result);
    }

    @Test
    void confirmsVerifiedDirectUploadSavesDbAndDeletesOldVideo() {
        String previousUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/old.mp4";
        String secureUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v99/services/" + serviceId + "/videos/clip.mp4";
        String publicId = "services/" + serviceId + "/videos/clip";
        serviceEntity.setVideoUrl(previousUrl);

        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(serviceRepository.findByIdForUpdate(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(fileStoragePort.verifyUploadedVideo(
                publicId, "99", "valid-sig", secureUrl, "services/" + serviceId + "/videos"))
                .thenReturn(true);

        String result = useCase.confirmDirectUpload(
                serviceId, vendorId, secureUrl, publicId, "99", "valid-sig", 5_000_000L);

        assertEquals(secureUrl, result);
        assertEquals(secureUrl, serviceEntity.getVideoUrl());
        verify(serviceRepository).save(serviceEntity);
        verify(fileStoragePort).deleteFile(previousUrl);
    }

    @Test
    void rejectsDirectUploadWithInvalidSignatureOrOversizedBytes() {
        String secureUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v99/services/" + serviceId + "/videos/clip.mp4";
        String publicId = "services/" + serviceId + "/videos/clip";

        assertThrows(InvalidFileTypeException.class, () -> useCase.confirmDirectUpload(
                serviceId, vendorId, secureUrl, publicId, "99", "sig", 31L * 1024 * 1024));

        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));
        when(fileStoragePort.verifyUploadedVideo(any(), any(), any(), any(), any())).thenReturn(false);

        assertThrows(InvalidFileTypeException.class, () -> useCase.confirmDirectUpload(
                serviceId, vendorId, secureUrl, publicId, "99", "tampered", 2_000_000L));
        verify(serviceRepository, never()).save(any());
    }

    @Test
    void rejectsSpoofedContentSignatureOrDisallowedMime() {
        MockMultipartFile spoofed = new MockMultipartFile(
                "file", "fake.mp4", "video/mp4", "<html>not-a-video</html>".getBytes()
        );
        MockMultipartFile imageFile = new MockMultipartFile(
                "file", "photo.jpg", "image/jpeg", new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF}
        );

        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));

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

        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));

        assertThrows(InvalidFileTypeException.class, () -> useCase.execute(serviceId, vendorId, hugeFile));
        verifyNoInteractions(fileStoragePort);
        verify(serviceRepository, never()).save(any());
    }

    @Test
    void throwsNotFoundWhenServiceMissing() {
        MockMultipartFile file = new MockMultipartFile("file", "promo.mp4", "video/mp4", mp4Bytes());
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.empty());

        assertThrows(ServiceNotFoundException.class, () -> useCase.execute(serviceId, vendorId, file));
        verifyNoInteractions(fileStoragePort);
    }

    @Test
    void throwsUnauthorizedWhenVendorDoesNotOwnService() {
        MockMultipartFile file = new MockMultipartFile("file", "promo.mp4", "video/mp4", mp4Bytes());
        when(serviceRepository.findById(serviceId)).thenReturn(Optional.of(serviceEntity));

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
