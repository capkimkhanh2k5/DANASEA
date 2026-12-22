package com.danasea.backend.modules.order.application.usecases;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.danasea.backend.modules.order.application.dtos.GetVendorOrdersQuery;
import com.danasea.backend.modules.order.application.dtos.SubOrderDetailResult;
import com.danasea.backend.modules.order.domain.models.OrderPagedResult;
import com.danasea.backend.modules.order.domain.models.SubOrder;
import com.danasea.backend.modules.order.domain.ports.SubOrderRepositoryPort;
import com.danasea.backend.modules.vendor.application.api.VendorInternalApi;
import com.danasea.backend.modules.vendor.domain.models.Vendor;

@Service
public class GetVendorOrdersUseCase {

    private final SubOrderRepositoryPort subOrderRepository;
    private final VendorInternalApi vendorInternalApi;

    public GetVendorOrdersUseCase(
            SubOrderRepositoryPort subOrderRepository,
            VendorInternalApi vendorInternalApi) {
        this.subOrderRepository = Objects.requireNonNull(subOrderRepository, "subOrderRepository must not be null");
        this.vendorInternalApi = Objects.requireNonNull(vendorInternalApi, "vendorInternalApi must not be null");
    }

    @Transactional(readOnly = true)
    public OrderPagedResult<SubOrderDetailResult> execute(GetVendorOrdersQuery query) {
        if (query == null || query.userId() == null) {
            throw new IllegalArgumentException("User ID is required.");
        }
        UUID vendorId = vendorInternalApi.findByUserId(query.userId())
                .map(Vendor::getId)
                .orElseThrow(() -> new AccessDeniedException("Vendor profile not found."));
        int page = Math.max(0, query.page());
        int size = query.size() <= 0 ? 10 : Math.min(query.size(), 100);

        OrderPagedResult<SubOrder> paged = subOrderRepository.findByVendorId(vendorId, page, size);

        List<SubOrderDetailResult> results = paged.content().stream()
                .map(SubOrderDetailResult::fromDomain)
                .toList();

        return new OrderPagedResult<>(
                results,
                paged.page(),
                paged.size(),
                paged.totalElements(),
                paged.totalPages()
        );
    }
}
