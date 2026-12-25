package com.danasea.backend.modules.order.application.usecases;

import com.danasea.backend.modules.account.application.api.AccountInternalApi;
import com.danasea.backend.modules.order.application.OrderDiscountBreakdown;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountRedemptionRepository;
import org.springframework.beans.factory.annotation.Autowired;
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
    private JpaDiscountRedemptionRepository discountRedemptionRepository;

    @Autowired(required = false)
    public void setDiscountRedemptionRepository(JpaDiscountRedemptionRepository discountRedemptionRepository) {
        this.discountRedemptionRepository = discountRedemptionRepository;
    }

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
        OrderDiscountBreakdown.applyTo(order, discountRedemptionRepository);
        return MasterOrderDetailResult.fromDomain(order);
    }
}
