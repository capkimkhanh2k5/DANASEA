package com.danasea.backend.modules.service.application.usecases;

import java.util.List;
import java.util.UUID;

import com.danasea.backend.modules.service.application.dtos.ServiceResult;
import com.danasea.backend.modules.service.application.usecases.helpers.ServiceResultMapper;
import com.danasea.backend.modules.service.domain.exceptions.ActiveFlashSaleOptionLockedException;
import com.danasea.backend.modules.service.domain.exceptions.ServiceNotFoundException;
import com.danasea.backend.modules.service.domain.exceptions.VendorNotApprovedException;
import com.danasea.backend.modules.service.domain.models.Service;
import com.danasea.backend.modules.service.domain.models.ServiceImage;
import com.danasea.backend.modules.service.domain.ports.ActiveFlashSaleOptionPort;
import com.danasea.backend.modules.service.domain.ports.ServiceImageRepositoryPort;
import com.danasea.backend.modules.service.domain.ports.ServiceRepositoryPort;
import com.danasea.backend.modules.service.domain.ports.VendorPort;
import com.danasea.backend.modules.vendor.domain.models.Vendor;

public class PauseServiceUseCase {

    private final ServiceRepositoryPort serviceRepository;
    private final ServiceImageRepositoryPort serviceImageRepository;
    private final VendorPort vendorPort;
    private final ActiveFlashSaleOptionPort activeFlashSaleOptionPort;

    public PauseServiceUseCase(
            ServiceRepositoryPort serviceRepository,
            ServiceImageRepositoryPort serviceImageRepository,
            VendorPort vendorPort,
            ActiveFlashSaleOptionPort activeFlashSaleOptionPort) {
        this.serviceRepository = serviceRepository;
        this.serviceImageRepository = serviceImageRepository;
        this.vendorPort = vendorPort;
        this.activeFlashSaleOptionPort = activeFlashSaleOptionPort;
    }

    public PauseServiceUseCase(
            ServiceRepositoryPort serviceRepository,
            ServiceImageRepositoryPort serviceImageRepository,
            VendorPort vendorPort) {
        this(serviceRepository, serviceImageRepository, vendorPort, null);
    }

    public ServiceResult execute(UUID userId, UUID serviceId) {
        Vendor vendor = vendorPort.findByUserId(userId)
                .orElseThrow(() -> new VendorNotApprovedException("Vendor not found for user: " + userId));

        Service service = serviceRepository.findById(serviceId)
                .orElseThrow(() -> new ServiceNotFoundException(serviceId));

        service.validateOwnership(vendor.getId());
        if (activeFlashSaleOptionPort != null
                && activeFlashSaleOptionPort.hasActiveEnabledFlashSaleForService(serviceId)) {
            throw new ActiveFlashSaleOptionLockedException(
                    "FLASH_SALE_ACTIVE_SERVICE_LOCKED",
                    "Service cannot be paused while an enabled Flash Sale is running or scheduled.");
        }
        service.pause();

        Service saved = serviceRepository.save(service);
        List<ServiceImage> images = serviceImageRepository.findByServiceId(saved.getId());
        return ServiceResultMapper.toResult(saved, images);
    }
}
