package com.danasea.backend.modules.service.presentation.controllers;

import com.danasea.backend.modules.service.application.usecases.DeleteServiceVideoUseCase;
import com.danasea.backend.modules.service.application.usecases.UploadServiceVideoUseCase;
import com.danasea.backend.modules.service.domain.ports.VendorPort;
import com.danasea.backend.modules.service.presentation.dtos.ConfirmServiceVideoRequest;
import com.danasea.backend.modules.service.presentation.dtos.ServiceVideoResponse;
import com.danasea.backend.modules.service.presentation.dtos.VideoUploadSignatureResponse;
import com.danasea.backend.security.infrastructure.SecurityUtils;
import jakarta.validation.Valid;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/vendor/services/{serviceId}/video")
@RequiredArgsConstructor
@PreAuthorize("hasRole('VENDOR')")
public class VendorServiceVideoController {

    private final UploadServiceVideoUseCase uploadServiceVideoUseCase;
    private final DeleteServiceVideoUseCase deleteServiceVideoUseCase;
    private final VendorPort vendorPort;

    /**
     * POST /api/vendor/services/{serviceId}/video/upload-signature
     * Issues short-lived signed Cloudinary upload parameters for direct browser uploads.
     */
    @PostMapping("/upload-signature")
    public ResponseEntity<VideoUploadSignatureResponse> createUploadSignature(
            @PathVariable UUID serviceId) {
        UUID vendorId = currentVendorId();
        var signature = uploadServiceVideoUseCase.prepareDirectUpload(serviceId, vendorId);
        return ResponseEntity.ok(new VideoUploadSignatureResponse(
                signature.cloudName(),
                signature.apiKey(),
                signature.timestamp(),
                signature.folder(),
                signature.eager(),
                signature.eagerAsync(),
                signature.allowedFormats(),
                signature.signature(),
                signature.uploadUrl()
        ));
    }

    /**
     * PUT /api/vendor/services/{serviceId}/video
     * Verifies and persists the Cloudinary video metadata after direct browser upload.
     */
    @PutMapping
    public ResponseEntity<ServiceVideoResponse> confirmDirectUpload(
            @PathVariable UUID serviceId,
            @Valid @RequestBody ConfirmServiceVideoRequest request) {
        UUID vendorId = currentVendorId();
        String videoUrl = uploadServiceVideoUseCase.confirmDirectUpload(
                serviceId,
                vendorId,
                request.secureUrl(),
                request.publicId(),
                request.version(),
                request.signature(),
                request.bytes()
        );
        return ResponseEntity.ok(new ServiceVideoResponse(serviceId, videoUrl));
    }

    /**
     * POST /api/vendor/services/{serviceId}/video
     * Upload or replace promotional video for service — multipart/form-data.
     */
    @PostMapping(consumes = "multipart/form-data")
    public ResponseEntity<ServiceVideoResponse> uploadVideo(
            @PathVariable UUID serviceId,
            @RequestParam("file") MultipartFile file) {
        UUID vendorId = currentVendorId();
        String videoUrl = uploadServiceVideoUseCase.execute(serviceId, vendorId, file);
        return ResponseEntity.ok(new ServiceVideoResponse(serviceId, videoUrl));
    }

    /**
     * DELETE /api/vendor/services/{serviceId}/video
     */
    @DeleteMapping
    public ResponseEntity<Void> deleteVideo(@PathVariable UUID serviceId) {
        UUID vendorId = currentVendorId();
        deleteServiceVideoUseCase.execute(serviceId, vendorId);
        return ResponseEntity.noContent().build();
    }

    private UUID currentVendorId() {
        UUID userId = SecurityUtils.getCurrentUserId()
                .orElseThrow(() -> new AccessDeniedException("User ID not found"));
        return vendorPort.findByUserId(userId)
                .map(vendor -> vendor.getId())
                .orElseThrow(() -> new AccessDeniedException("Vendor profile not found"));
    }
}
