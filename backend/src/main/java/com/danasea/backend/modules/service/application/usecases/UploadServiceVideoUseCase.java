package com.danasea.backend.modules.service.application.usecases;

import java.util.Set;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import com.danasea.backend.modules.service.application.ports.FileStoragePort;
import com.danasea.backend.modules.service.application.usecases.helpers.FileSignatureValidator;
import com.danasea.backend.modules.service.domain.exceptions.ServiceNotFoundException;
import com.danasea.backend.modules.service.domain.exceptions.UnauthorizedServiceAccessException;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import lombok.RequiredArgsConstructor;

/**
 * Uploads or replaces the promotional preview video of a vendor-owned service.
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

    @Transactional
    public String execute(UUID serviceId, UUID vendorId, MultipartFile file) {
        var serviceEntity = serviceRepository.findByIdForUpdate(serviceId)
                .orElseThrow(() -> new ServiceNotFoundException("Service not found: " + serviceId));

        if (!vendorId.equals(serviceEntity.getVendorId())) {
            throw new UnauthorizedServiceAccessException("Vendor does not own this service");
        }

        byte[] fileBytes = FileSignatureValidator.readAndValidate(
                file, ALLOWED_CONTENT_TYPES, MAX_VIDEO_BYTES);

        String previousVideoUrl = serviceEntity.getVideoUrl();
        String folderPath = "services/" + serviceId + "/videos";
        String uploadedUrl = fileStoragePort.uploadFile(fileBytes, file.getOriginalFilename(), folderPath);

        serviceEntity.setVideoUrl(uploadedUrl);
        serviceRepository.save(serviceEntity);

        if (previousVideoUrl != null
                && !previousVideoUrl.isBlank()
                && !previousVideoUrl.equals(uploadedUrl)) {
            try {
                fileStoragePort.deleteFile(previousVideoUrl);
            } catch (Exception ex) {
                log.warn("Failed to delete previous video asset {} for service {}: {}",
                        previousVideoUrl, serviceId, ex.getMessage());
            }
        }

        return uploadedUrl;
    }
}
