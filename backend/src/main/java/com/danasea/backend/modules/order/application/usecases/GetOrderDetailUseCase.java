package com.danasea.backend.modules.order.application.usecases;

import com.danasea.backend.modules.account.application.api.AccountInternalApi;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.danasea.backend.modules.order.application.dtos.GetOrderDetailQuery;
import com.danasea.backend.modules.order.application.dtos.MasterOrderDetailResult;
import com.danasea.backend.modules.order.domain.exceptions.OrderNotFoundException;
import com.danasea.backend.modules.order.domain.exceptions.UnauthorizedOrderAccessException;
import com.danasea.backend.modules.order.domain.models.MasterOrder;
import com.danasea.backend.modules.order.domain.ports.MasterOrderRepositoryPort;
import com.danasea.backend.modules.order.domain.ports.SubOrderRepositoryPort;

@Service
public class GetOrderDetailUseCase {

    private final AccountInternalApi accounts;
    private final MasterOrderRepositoryPort masterOrderRepository;
    private final SubOrderRepositoryPort subOrderRepository;

    public GetOrderDetailUseCase(
            MasterOrderRepositoryPort masterOrderRepository,
            SubOrderRepositoryPort subOrderRepository, AccountInternalApi accounts) {
        this.accounts = accounts;
        this.masterOrderRepository = masterOrderRepository;
        this.subOrderRepository = subOrderRepository;
    }

    @Transactional(readOnly = true)
    public MasterOrderDetailResult execute(GetOrderDetailQuery query) {
        if (query == null || query.orderId() == null || query.userId() == null) {
            throw new IllegalArgumentException("Order ID and User ID are required.");
        }

        MasterOrder order = masterOrderRepository.findById(query.orderId())
                .orElseThrow(() -> new OrderNotFoundException(query.orderId()));

        // Chặn IDOR: Khách hàng chỉ được xem đơn của chính mình, ngoại trừ Admin
        if (!query.isAdmin() && !query.userId().equals(order.getCustomerId())) {
            throw new UnauthorizedOrderAccessException(query.orderId(), query.userId());
        }

        if (order.getContactEmail() == null) {
            accounts.findUserById(order.getCustomerId()).ifPresent(user -> {
                order.setContactName(user.getFullName());
                order.setContactPhone(user.getPhone());
                order.setContactEmail(user.getEmail());
            });
        }
        order.setSubOrders(subOrderRepository.findByMasterOrderId(order.getId()));
        return MasterOrderDetailResult.fromDomain(order);
    }
}
