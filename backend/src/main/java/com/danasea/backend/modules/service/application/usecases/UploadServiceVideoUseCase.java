package com.danasea.backend.modules.service.application.usecases;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Set;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

import com.danasea.backend.modules.service.application.ports.FileStoragePort;
import com.danasea.backend.modules.service.application.usecases.helpers.FileSignatureValidator;
import com.danasea.backend.modules.service.domain.exceptions.InvalidFileTypeException;
import com.danasea.backend.modules.service.domain.exceptions.ServiceNotFoundException;
import com.danasea.backend.modules.service.domain.exceptions.UnauthorizedServiceAccessException;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import lombok.RequiredArgsConstructor;

/**
 * Uploads or confirms the promotional preview video of a vendor-owned service without holding
 * database row locks across remote Cloudinary HTTP transfers.
 */
@Service
@RequiredArgsConstructor
public class UploadServiceVideoUseCase {

    private static final Logger log = LoggerFactory.getLogger(UploadServiceVideoUseCase.class);
    private static final long MAX_VIDEO_BYTES = 30L * 1024 * 1024;
    private static final Set<String> ALLOWED_CONTENT_TYPES = Set.of(
            "video/mp4",
            "video/webm",
            "video/quicktime"
    );

    private final JpaServiceRepository serviceRepository;
    private final FileStoragePort fileStoragePort;
    private final TransactionTemplate transactionTemplate;

    public String execute(UUID serviceId, UUID vendorId, MultipartFile file) {
        verifyServiceOwnership(serviceId, vendorId);
        FileSignatureValidator.validateVideoStream(file, ALLOWED_CONTENT_TYPES, MAX_VIDEO_BYTES);

        Path tempFile = null;
        try {
            String suffix = resolveTempFileSuffix(file.getContentType());
            tempFile = Files.createTempFile("danasea-video-", suffix);
            file.transferTo(tempFile);

            String uploadedUrl = fileStoragePort.uploadVideo(
                    tempFile, file.getOriginalFilename(), videoFolder(serviceId));
            return persistUploadedVideo(serviceId, vendorId, uploadedUrl);
        } catch (IOException ex) {
            throw new IllegalArgumentException("Failed to buffer uploaded video stream", ex);
        } finally {
            deleteTempFileQuietly(tempFile);
        }
    }

    public FileStoragePort.VideoUploadSignature prepareDirectUpload(UUID serviceId, UUID vendorId) {
        verifyServiceOwnership(serviceId, vendorId);
        return fileStoragePort.createSignedVideoUpload(videoFolder(serviceId));
    }

    public String confirmDirectUpload(
            UUID serviceId,
            UUID vendorId,
            String secureUrl,
            String publicId,
            String version,
            String signature,
            long bytes) {
        if (bytes <= 0 || bytes > MAX_VIDEO_BYTES) {
            throw new InvalidFileTypeException("Uploaded video size is outside allowed bounds");
        }
        verifyServiceOwnership(serviceId, vendorId);

        if (!fileStoragePort.verifyUploadedVideo(
                publicId, version, signature, secureUrl, videoFolder(serviceId))) {
            throw new InvalidFileTypeException("Invalid or unverified video upload metadata");
        }

        return persistUploadedVideo(serviceId, vendorId, secureUrl);
    }

    private void verifyServiceOwnership(UUID serviceId, UUID vendorId) {
        var serviceEntity = serviceRepository.findById(serviceId)
                .orElseThrow(() -> new ServiceNotFoundException("Service not found: " + serviceId));
        if (!vendorId.equals(serviceEntity.getVendorId())) {
            throw new UnauthorizedServiceAccessException("Vendor does not own this service");
        }
    }

    private String persistUploadedVideo(UUID serviceId, UUID vendorId, String uploadedUrl) {
        String previousVideoUrl;
        try {
            previousVideoUrl = transactionTemplate.execute(status -> {
                var serviceEntity = serviceRepository.findByIdForUpdate(serviceId)
                        .orElseThrow(() -> new ServiceNotFoundException("Service not found: " + serviceId));
                if (!vendorId.equals(serviceEntity.getVendorId())) {
                    throw new UnauthorizedServiceAccessException("Vendor does not own this service");
                }
                String prev = serviceEntity.getVideoUrl();
                serviceEntity.setVideoUrl(uploadedUrl);
                serviceRepository.save(serviceEntity);
                return prev;
            });
        } catch (RuntimeException ex) {
            cleanupOrphanedVideo(uploadedUrl, serviceId);
            throw ex;
        }

        if (previousVideoUrl != null
                && !previousVideoUrl.isBlank()
                && !previousVideoUrl.equals(uploadedUrl)) {
            deleteOldVideoQuietly(previousVideoUrl, serviceId);
        }

        return uploadedUrl;
    }

    private void cleanupOrphanedVideo(String uploadedUrl, UUID serviceId) {
        try {
            fileStoragePort.deleteFile(uploadedUrl);
        } catch (Exception cleanupEx) {
            log.warn("Failed to delete orphaned video asset {} after DB error for service {}: {}",
                    uploadedUrl, serviceId, cleanupEx.getMessage());
        }
    }

    private void deleteOldVideoQuietly(String previousVideoUrl, UUID serviceId) {
        try {
            fileStoragePort.deleteFile(previousVideoUrl);
        } catch (Exception ex) {
            log.warn("Failed to delete previous video asset {} for service {}: {}",
                    previousVideoUrl, serviceId, ex.getMessage());
        }
    }

    private static String videoFolder(UUID serviceId) {
        return "services/" + serviceId + "/videos";
    }

    private static String resolveTempFileSuffix(String contentType) {
        if ("video/webm".equals(contentType)) {
            return ".webm";
        }
        if ("video/quicktime".equals(contentType)) {
            return ".mov";
        }
        return ".mp4";
    }

    private static void deleteTempFileQuietly(Path tempFile) {
        if (tempFile == null) {
            return;
        }
        try {
            Files.deleteIfExists(tempFile);
        } catch (IOException ex) {
            log.debug("Could not delete temp video file {}: {}", tempFile, ex.getMessage());
        }
    }
}
