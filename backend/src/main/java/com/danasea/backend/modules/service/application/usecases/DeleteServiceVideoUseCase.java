package com.danasea.backend.modules.service.application.usecases;

import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.danasea.backend.modules.service.application.ports.FileStoragePort;
import com.danasea.backend.modules.service.domain.exceptions.ServiceNotFoundException;
import com.danasea.backend.modules.service.domain.exceptions.UnauthorizedServiceAccessException;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import lombok.RequiredArgsConstructor;

/**
 * Removes the promotional preview video from a vendor-owned service.
 */
@Service
@RequiredArgsConstructor
public class DeleteServiceVideoUseCase {

    private final JpaServiceRepository serviceRepository;
    private final FileStoragePort fileStoragePort;

    @Transactional
    public void execute(UUID serviceId, UUID vendorId) {
        var serviceEntity = serviceRepository.findByIdForUpdate(serviceId)
                .orElseThrow(() -> new ServiceNotFoundException("Service not found: " + serviceId));

        if (!vendorId.equals(serviceEntity.getVendorId())) {
            throw new UnauthorizedServiceAccessException("Vendor does not own this service");
        }

        String existingVideoUrl = serviceEntity.getVideoUrl();
        if (existingVideoUrl == null || existingVideoUrl.isBlank()) {
            return;
        }

        // Clear the DB reference first so a storage deletion failure rolls the transaction back.
        serviceEntity.setVideoUrl(null);
        serviceRepository.save(serviceEntity);

        fileStoragePort.deleteFile(existingVideoUrl);
    }
}
