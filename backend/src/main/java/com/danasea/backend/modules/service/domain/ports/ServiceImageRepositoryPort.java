package com.danasea.backend.modules.service.domain.ports;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.danasea.backend.modules.service.domain.models.ServiceImage;

public interface ServiceImageRepositoryPort {
    List<ServiceImage> findByServiceId(UUID serviceId);

    default Map<UUID, String> findPrimaryImageUrlsByServiceIds(Collection<UUID> serviceIds) {
        Map<UUID, String> result = new LinkedHashMap<>();
        if (serviceIds == null || serviceIds.isEmpty()) {
            return result;
        }
        for (UUID serviceId : serviceIds) {
            if (serviceId == null || result.containsKey(serviceId)) continue;
            findByServiceId(serviceId).stream()
                    .map(ServiceImage::getUrl)
                    .filter(url -> url != null && !url.isBlank())
                    .findFirst()
                    .ifPresent(url -> result.put(serviceId, url));
        }
        return result;
    }

    List<ServiceImage> saveAll(List<ServiceImage> images);

    void deleteByServiceId(UUID serviceId);

    void deleteById(UUID id);

    boolean existsByServiceId(UUID serviceId);
}
