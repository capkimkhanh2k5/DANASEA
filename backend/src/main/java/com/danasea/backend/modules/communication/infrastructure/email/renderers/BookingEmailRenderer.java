package com.danasea.backend.modules.communication.infrastructure.email.renderers;

import java.math.BigDecimal;
import java.text.NumberFormat;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.danasea.backend.modules.account.infrastructure.persistence.repositories.JpaUserRepository;
import com.danasea.backend.modules.checkin.application.usecases.GenerateCheckinQrUseCase;
import com.danasea.backend.modules.communication.application.email.EmailInlineAsset;
import com.danasea.backend.modules.communication.application.email.RenderedEmail;
import com.danasea.backend.modules.communication.application.email.ResolvedRecipient;
import com.danasea.backend.modules.communication.application.email.TransactionalEmailRenderer;
import com.danasea.backend.modules.communication.domain.exceptions.SupersededEmailException;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
import com.danasea.backend.modules.communication.infrastructure.email.EmailInlineAssetHelper;
import com.danasea.backend.modules.communication.infrastructure.email.TransactionalEmailProperties;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens.Tone;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailTemplates;
import com.danasea.backend.modules.communication.infrastructure.email.entities.TransactionalEmailDeliveryJpaEntity;
import com.danasea.backend.modules.order.domain.models.RefundStatus;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.RefundJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import com.danasea.backend.shared.util.DisplayCodeFormatter;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Slf4j
@Component
@RequiredArgsConstructor
public class BookingEmailRenderer implements TransactionalEmailRenderer {

    private final JpaMasterOrderRepository masterOrderRepository;
    private final JpaSubOrderRepository subOrderRepository;
    private final JpaRefundRepository refundRepository;
    private final JpaServiceRepository serviceRepository;
    private final JpaServiceSlotRepository serviceSlotRepository;
    private final TransactionalEmailProperties properties;

    @Autowired
    private LocalizedMessageService messages = LocalizedMessageService.standalone();

    @Autowired(required = false)
    private JpaUserRepository userRepository;

    @Autowired(required = false)
    private GenerateCheckinQrUseCase generateCheckinQrUseCase;

    @Autowired(required = false)
    private ObjectMapper objectMapper;

    public boolean supports(TransactionalEmailType type) {
        return type == TransactionalEmailType.BOOKING_CONFIRMED
                || type == TransactionalEmailType.BOOKING_CONTACT_TICKET
                || type == TransactionalEmailType.BOOKING_CONTACT_VERIFY
                || type == TransactionalEmailType.VENDOR_BOOKING_CONFIRMED;
    }

    @Override
    public RenderedEmail render(TransactionalEmailDeliveryJpaEntity entity, ResolvedRecipient recipient) {
        TransactionalEmailType type = entity.getType();
        UUID orderId = extractOrderId(entity.getBusinessKey());

        MasterOrderJpaEntity masterOrder = masterOrderRepository.findById(orderId)
                .orElseThrow(() -> new IllegalArgumentException("MasterOrder not found for id: " + orderId));

        List<SubOrderJpaEntity> allSubOrders = subOrderRepository.findByMasterOrderId(orderId);
        SupportedLanguage language = SupportedLanguage.fromTag(recipient.locale()).orElse(SupportedLanguage.VI);

        if (type == TransactionalEmailType.BOOKING_CONTACT_VERIFY) {
            return renderContactVerifyEmail(masterOrder, entity, recipient, language);
        }
        if (type == TransactionalEmailType.BOOKING_CONTACT_TICKET) {
            boolean directTicket = ("CONTACT:" + orderId).equals(entity.getRecipientKey());
            if ((!directTicket && !recipient.isEmailVerified()) || recipient.isLocked()
                    || !recipient.email().equalsIgnoreCase(masterOrder.getContactEmail())
                    || ("USER:" + masterOrder.getCustomerId()).equals(entity.getRecipientKey())) {
                throw new SupersededEmailException("RECIPIENT_CHANGED", "Ticket recipient no longer eligible");
            }
            return renderCustomerBookingConfirmation(masterOrder, allSubOrders, recipient, language, true);
        }
        if (type == TransactionalEmailType.BOOKING_CONFIRMED) {
            return renderCustomerBookingConfirmation(masterOrder, allSubOrders, recipient, language, false);
        }
        if (type == TransactionalEmailType.VENDOR_BOOKING_CONFIRMED) {
            UUID vendorId = extractVendorId(entity.getBusinessKey());
            return renderVendorBookingNotification(masterOrder, allSubOrders, vendorId, recipient, language);
        }

        throw new IllegalArgumentException("Unsupported type for BookingEmailRenderer: " + type);
    }

    private RenderedEmail renderContactVerifyEmail(
            MasterOrderJpaEntity masterOrder,
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            SupportedLanguage language
    ) {
        boolean isEn = language == SupportedLanguage.EN;
        String orderCode = resolveOrderCode(masterOrder);
        Map<String, Object> payload = parsePayload(entity.getPayload());
        String otpCode = payload.get("otpCode") != null ? payload.get("otpCode").toString()
                : (payload.get("code") != null ? payload.get("code").toString() : orderCode);

        String subject = messages.get("email.booking.contact_verify.subject", language, orderCode);
        String textBody = (isEn
                ? "Please use the code below to verify email ticket delivery for order #" + orderCode + ": " + otpCode
                : "Vui lòng sử dụng mã dưới đây để xác nhận email nhận vé điện tử cho đơn hàng #" + orderCode + ": " + otpCode);

        String htmlBody = EmailTemplates.otpVerification(
                isEn ? "Verify Ticket Delivery Email" : "Xác nhận email nhận vé điện tử",
                isEn ? "Email Verification" : "Xác nhận email",
                isEn
                        ? "Enter the verification code below to confirm receiving the check-in ticket for order <strong>#"
                                + EmailDesignTokens.escapeHtml(orderCode) + "</strong>."
                        : "Nhập mã xác thực dưới đây để xác nhận địa chỉ email nhận vé check-in cho đơn hàng <strong>#"
                                + EmailDesignTokens.escapeHtml(orderCode) + "</strong>.",
                otpCode,
                15,
                null,
                properties.getSupportPhone(),
                properties.effectiveSupportEmail(),
                language
        );

        return RenderedEmail.builder()
                .to(recipient.email())
                .subject(subject)
                .textBody(textBody)
                .htmlBody(htmlBody)
                .build();
    }

    private RenderedEmail renderCustomerBookingConfirmation(
            MasterOrderJpaEntity masterOrder,
            List<SubOrderJpaEntity> subOrders,
            ResolvedRecipient recipient,
            SupportedLanguage language,
            boolean ticketOnly
    ) {
        boolean anyValid = subOrders.stream().anyMatch(this::isValidActiveSubOrder);
        if (!anyValid) {
            throw new SupersededEmailException(
                    "SUPERSEDED_BY_CANCELLATION",
                    "All sub-orders for order " + masterOrder.getId() + " have been cancelled or refunded"
            );
        }

        boolean isPartial = subOrders.stream().anyMatch(so -> !isValidActiveSubOrder(so));
        boolean isEn = language == SupportedLanguage.EN;
        String orderCode = resolveOrderCode(masterOrder);
        String subjectKey = isPartial ? "email.booking.partial.subject" : "email.booking.confirmed.subject";
        String subject = messages.get(subjectKey, language, orderCode);

        List<UUID> subOrderIds = subOrders.stream().map(SubOrderJpaEntity::getId).toList();
        List<RefundJpaEntity> refunds = refundRepository.findBySubOrderIdIn(subOrderIds);
        Map<UUID, List<RefundJpaEntity>> refundMap = refunds.stream()
                .filter(r -> r.getSubOrderId() != null)
                .collect(Collectors.groupingBy(RefundJpaEntity::getSubOrderId));

        String customerName = recipient.email();
        String customerPhone = null;
        if (userRepository != null && masterOrder.getCustomerId() != null) {
            try {
                var userOpt = userRepository.findById(masterOrder.getCustomerId());
                if (userOpt.isPresent()) {
                    if (userOpt.get().getFullName() != null && !userOpt.get().getFullName().isBlank()) {
                        customerName = userOpt.get().getFullName();
                    }
                    customerPhone = userOpt.get().getPhone();
                }
            } catch (Exception ignored) {
            }
        }

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.booking.greeting", language, customerName)).append("\n\n");
        String introKey = isPartial ? "email.booking.partial.intro" : "email.booking.confirmed.intro";
        sb.append(messages.get(introKey, language, orderCode)).append("\n\n");
        sb.append("--------------------------------------------------\n");

        BigDecimal totalSubtotal = BigDecimal.ZERO;
        BigDecimal totalRefundPending = BigDecimal.ZERO;
        BigDecimal totalRefundProcessed = BigDecimal.ZERO;
        List<EmailTemplates.TicketItemView> ticketItems = new ArrayList<>();
        Map<String, EmailInlineAsset> inlineAssets = new LinkedHashMap<>();
        UUID primaryConfirmedSubOrderId = null;

        for (SubOrderJpaEntity so : subOrders) {
            ServiceJpaEntity svc = so.getServiceId() != null
                    ? serviceRepository.findById(so.getServiceId()).orElse(null)
                    : null;
            ServiceSlotJpaEntity slot = so.getSlotId() != null
                    ? serviceSlotRepository.findById(so.getSlotId()).orElse(null)
                    : null;

            String svcName = svc != null
                    ? (isEn && svc.getNameEn() != null ? svc.getNameEn() : svc.getName())
                    : "DANASEA Service";

            String fallbackCity = isEn ? "Da Nang" : "Đà Nẵng";
            String locationName = svc != null && svc.getLocationName() != null && !svc.getLocationName().isBlank()
                    ? svc.getLocationName()
                    : (svc != null && svc.getAddress() != null ? svc.getAddress() : fallbackCity);
            String address = svc != null && svc.getAddress() != null ? svc.getAddress() : locationName;

            Double lat = (svc != null && svc.getLatitude() != null) ? svc.getLatitude().doubleValue() : null;
            Double lng = (svc != null && svc.getLongitude() != null) ? svc.getLongitude().doubleValue() : null;
            String googleMapsUrl = EmailDesignTokens.buildGoogleMapsUrl(lat, lng, address);

            String mapCid = null;
            Optional<EmailInlineAsset> mapAsset = EmailInlineAssetHelper.resolveMapAssetIfAvailable(lat, lng);
            if (mapAsset.isPresent()) {
                mapCid = mapAsset.get().contentId();
                inlineAssets.putIfAbsent(mapCid, mapAsset.get());
            }

            String departureTime = slot != null && slot.getDate() != null && slot.getStartTime() != null
                    ? slot.getStartTime().format(DateTimeFormatter.ofPattern("HH:mm")) + " "
                    + slot.getDate().format(DateTimeFormatter.ofPattern("dd/MM/yyyy"))
                    : (isEn ? "Updating" : "Đang cập nhật");

            if (primaryConfirmedSubOrderId == null && (ticketOnly ? so.getStatus() == SubOrderStatus.CONFIRMED : isValidActiveSubOrder(so))) {
                primaryConfirmedSubOrderId = so.getId();
            }

            BigDecimal subtotal = so.getSubtotalAmount() != null
                    ? so.getSubtotalAmount()
                    : (so.getUnitPrice() != null && so.getQuantity() != null
                    ? so.getUnitPrice().multiply(BigDecimal.valueOf(so.getQuantity()))
                    : BigDecimal.ZERO);
            totalSubtotal = totalSubtotal.add(subtotal);

            List<RefundJpaEntity> itemRefunds = refundMap.getOrDefault(so.getId(), List.of());
            String statusText = resolveSubOrderStatusText(so.getStatus(), itemRefunds, language);
            String cleanStatusLabel = statusText.replace("[", "").replace("]", "");

            for (RefundJpaEntity ref : itemRefunds) {
                if (ref.getStatus() == RefundStatus.PROCESSED) {
                    totalRefundProcessed = totalRefundProcessed.add(ref.getAmount() != null ? ref.getAmount() : BigDecimal.ZERO);
                } else if (ref.getStatus() == RefundStatus.PENDING) {
                    totalRefundPending = totalRefundPending.add(ref.getAmount() != null ? ref.getAmount() : BigDecimal.ZERO);
                }
            }

            String subCode = (so.getSubOrderCode() != null && !so.getSubOrderCode().isBlank())
                    ? so.getSubOrderCode()
                    : DisplayCodeFormatter.format(so.getId(), "SUB");
            String qtyLabel = (so.getQuantity() != null ? so.getQuantity() : 1)
                    + (isEn ? " guest(s)" : " vé");

            ticketItems.add(new EmailTemplates.TicketItemView(
                    svcName,
                    subCode,
                    qtyLabel,
                    cleanStatusLabel,
                    isValidActiveSubOrder(so),
                    departureTime,
                    locationName,
                    address,
                    googleMapsUrl,
                    mapCid,
                    EmailDesignTokens.formatVnd(subtotal, language)
            ));

            sb.append("• ").append(svcName).append(" - ").append(statusText).append("\n");
            sb.append("  ").append(messages.get("email.booking.label.departure", language, departureTime)).append("\n");
            sb.append("  ").append(messages.get("email.booking.label.location", language, address)).append("\n");
            sb.append("  ").append(messages.get("email.booking.label.quantity", language, so.getQuantity())).append("\n");
            sb.append("  ").append(messages.get("email.booking.label.subtotal", language, formatAmountNumber(subtotal, language))).append("\n\n");
        }

        sb.append("--------------------------------------------------\n");
        sb.append(messages.get("email.booking.summary.title", language)).append(":\n");
        sb.append("  ").append(messages.get("email.booking.summary.subtotal", language, formatAmountNumber(totalSubtotal, language))).append("\n");

        BigDecimal discount = masterOrder.getDiscountAmount() != null ? masterOrder.getDiscountAmount() : BigDecimal.ZERO;
        if (discount.compareTo(BigDecimal.ZERO) > 0) {
            sb.append("  ").append(messages.get("email.booking.summary.discount", language, formatAmountNumber(discount, language))).append("\n");
        }

        BigDecimal totalPaid = masterOrder.getTotalAmount() != null ? masterOrder.getTotalAmount() : BigDecimal.ZERO;
        sb.append("  ").append(messages.get("email.booking.summary.paid", language, formatAmountNumber(totalPaid, language))).append("\n");

        if (totalRefundPending.compareTo(BigDecimal.ZERO) > 0) {
            sb.append("  ").append(messages.get("email.booking.summary.refund_pending", language, formatAmountNumber(totalRefundPending, language))).append("\n");
        }
        if (totalRefundProcessed.compareTo(BigDecimal.ZERO) > 0) {
            sb.append("  ").append(messages.get("email.booking.summary.refund_processed", language, formatAmountNumber(totalRefundProcessed, language))).append("\n");
        }

        sb.append("\n");
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/profile/orders?orderId=" + masterOrder.getId();
        sb.append(messages.get("email.booking.cta.customer", language, ctaUrl)).append("\n");
        sb.append(messages.get("email.booking.cta.customer_note", language)).append("\n\n");
        sb.append("---\n");
        sb.append(messages.get("email.common.footer", language));

        String confirmedAtText = masterOrder.getCreatedAt() != null
                ? masterOrder.getCreatedAt().atZoneSameInstant(ZoneId.of("Asia/Ho_Chi_Minh"))
                        .format(DateTimeFormatter.ofPattern("HH:mm:ss dd/MM/yyyy"))
                : ZonedDateTime.now(ZoneId.of("Asia/Ho_Chi_Minh"))
                        .format(DateTimeFormatter.ofPattern("HH:mm:ss dd/MM/yyyy"));

        boolean orderingForAnother = !ticketOnly
                && masterOrder.getContactEmail() != null
                && !masterOrder.getContactEmail().isBlank()
                && !masterOrder.getContactEmail().equalsIgnoreCase(recipient.email());

        // Buyer ordering for another attendee receives a full Stripe-style HTML receipt with NO QR token.
        if (orderingForAnother) {
            String receiptHtml = EmailTemplates.bookingFinancialReceipt(
                    new EmailTemplates.BookingFinancialReceiptView(
                            customerName,
                            recipient.email(),
                            masterOrder.getContactEmail(),
                            masterOrder.getContactName(),
                            orderCode,
                            confirmedAtText,
                            isPartial,
                            ticketItems,
                            EmailDesignTokens.formatVnd(totalSubtotal, language),
                            discount.compareTo(BigDecimal.ZERO) > 0 ? EmailDesignTokens.formatVnd(discount, language) : null,
                            EmailDesignTokens.formatVnd(totalPaid, language),
                            totalRefundPending.compareTo(BigDecimal.ZERO) > 0 ? EmailDesignTokens.formatVnd(totalRefundPending, language) : null,
                            totalRefundProcessed.compareTo(BigDecimal.ZERO) > 0 ? EmailDesignTokens.formatVnd(totalRefundProcessed, language) : null,
                            ctaUrl,
                            properties.getSupportPhone(),
                            properties.effectiveSupportEmail(),
                            language
                    )
            );
            return RenderedEmail.builder()
                    .to(recipient.email())
                    .subject(subject)
                    .textBody(sb.toString())
                    .htmlBody(receiptHtml)
                    .inlineAssets(inlineAssets)
                    .build();
        }

        String qrData = ticketOnly ? null : orderCode;
        if (generateCheckinQrUseCase != null && primaryConfirmedSubOrderId != null && masterOrder.getCustomerId() != null) {
            try {
                var qrResp = generateCheckinQrUseCase.execute(primaryConfirmedSubOrderId, masterOrder.getCustomerId());
                if (qrResp != null && qrResp.qrToken() != null && !qrResp.qrToken().isBlank()) {
                    qrData = qrResp.qrToken();
                }
            } catch (Exception ignored) {
            }
        }

        if (ticketOnly) {
            if (qrData == null) {
                throw new IllegalStateException("Check-in QR unavailable for ticket delivery");
            }
            EmailInlineAsset qrAsset = EmailInlineAssetHelper.renderQrPng(qrData);
            inlineAssets.put(qrAsset.contentId(), qrAsset);

            String ticketSubject = messages.get("email.booking.contact_ticket.subject", language, orderCode);
            String ticketTitle = isEn ? "Electronic Check-in Ticket" : "Vé check-in điện tử DANASEA";
            String contact = masterOrder.getContactName();
            var confirmed = ticketItems.stream().filter(EmailTemplates.TicketItemView::isConfirmed).toList();
            StringBuilder ticket = new StringBuilder(ticketTitle);
            if (contact != null && !contact.isBlank()) {
                ticket.append("\n").append(contact);
            }
            ticket.append("\n").append(orderCode);
            for (var item : confirmed) {
                ticket.append("\n").append(item.serviceName()).append(" • ").append(item.departureTime())
                        .append(" • ").append(item.quantityLabel()).append(" • ").append(item.address());
            }
            String body = ticket.append(isEn
                    ? "\nShow the QR code at the meeting point."
                    : "\nXuất trình mã QR tại điểm hẹn để check-in.").toString();

            String html = EmailTemplates.checkinTicketOnly(
                    new EmailTemplates.CheckinTicketView(
                            ticketTitle,
                            contact,
                            orderCode,
                            confirmed,
                            properties.getSupportPhone(),
                            properties.effectiveSupportEmail(),
                            language
                    )
            );
            return RenderedEmail.builder()
                    .to(recipient.email())
                    .subject(ticketSubject)
                    .textBody(body)
                    .htmlBody(html)
                    .inlineAssets(inlineAssets)
                    .build();
        }

        EmailInlineAsset qrAsset = EmailInlineAssetHelper.renderQrPng(qrData);
        inlineAssets.put(qrAsset.contentId(), qrAsset);

        String htmlBody = EmailTemplates.bookingTicket(
                new EmailTemplates.BookingTicketView(
                        customerName,
                        customerPhone,
                        recipient.email(),
                        orderCode,
                        confirmedAtText,
                        isPartial,
                        ticketItems,
                        EmailDesignTokens.formatVnd(totalSubtotal, language),
                        discount.compareTo(BigDecimal.ZERO) > 0 ? EmailDesignTokens.formatVnd(discount, language) : null,
                        EmailDesignTokens.formatVnd(totalPaid, language),
                        totalRefundPending.compareTo(BigDecimal.ZERO) > 0 ? EmailDesignTokens.formatVnd(totalRefundPending, language) : null,
                        totalRefundProcessed.compareTo(BigDecimal.ZERO) > 0 ? EmailDesignTokens.formatVnd(totalRefundProcessed, language) : null,
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        language
                )
        );

        return RenderedEmail.builder()
                .to(recipient.email())
                .subject(subject)
                .textBody(sb.toString())
                .htmlBody(htmlBody)
                .inlineAssets(inlineAssets)
                .build();
    }

    private RenderedEmail renderVendorBookingNotification(
            MasterOrderJpaEntity masterOrder,
            List<SubOrderJpaEntity> allSubOrders,
            UUID vendorId,
            ResolvedRecipient recipient,
            SupportedLanguage language
    ) {
        List<SubOrderJpaEntity> vendorSubOrders = allSubOrders.stream()
                .filter(so -> vendorId.equals(so.getVendorId()))
                .filter(this::isValidActiveSubOrder)
                .toList();

        if (vendorSubOrders.isEmpty()) {
            throw new SupersededEmailException(
                    "SUPERSEDED_BY_CANCELLATION",
                    "All sub-orders for vendor " + vendorId + " in order " + masterOrder.getId() + " have been cancelled or refunded"
            );
        }

        boolean isEn = language == SupportedLanguage.EN;
        String orderCode = resolveOrderCode(masterOrder);
        String subject = messages.get("email.booking.vendor.subject", language, orderCode);

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.booking.greeting", language, recipient.email())).append("\n\n");
        sb.append(messages.get("email.booking.vendor.intro", language, orderCode)).append("\n\n");
        sb.append("--------------------------------------------------\n");

        List<com.danasea.backend.modules.communication.infrastructure.email.design.EmailComponents.KeyValueRow> rows = new ArrayList<>();
        rows.add(com.danasea.backend.modules.communication.infrastructure.email.design.EmailComponents.KeyValueRow.mono(
                isEn ? "Order ID" : "Mã đơn hàng", orderCode));

        for (SubOrderJpaEntity so : vendorSubOrders) {
            ServiceJpaEntity svc = so.getServiceId() != null
                    ? serviceRepository.findById(so.getServiceId()).orElse(null)
                    : null;
            ServiceSlotJpaEntity slot = so.getSlotId() != null
                    ? serviceSlotRepository.findById(so.getSlotId()).orElse(null)
                    : null;

            String svcName = svc != null
                    ? (isEn && svc.getNameEn() != null ? svc.getNameEn() : svc.getName())
                    : "DANASEA Service";

            String departureTime = slot != null && slot.getDate() != null && slot.getStartTime() != null
                    ? slot.getStartTime().format(DateTimeFormatter.ofPattern("HH:mm")) + " "
                    + slot.getDate().format(DateTimeFormatter.ofPattern("dd/MM/yyyy"))
                    : (isEn ? "Updating" : "Đang cập nhật");

            BigDecimal subtotal = so.getSubtotalAmount() != null
                    ? so.getSubtotalAmount()
                    : (so.getUnitPrice() != null && so.getQuantity() != null
                    ? so.getUnitPrice().multiply(BigDecimal.valueOf(so.getQuantity()))
                    : BigDecimal.ZERO);

            String qtyText = (so.getQuantity() != null ? so.getQuantity() : 1) + (isEn ? " guest(s)" : " vé");
            rows.add(com.danasea.backend.modules.communication.infrastructure.email.design.EmailComponents.KeyValueRow.bold(
                    isEn ? "Service" : "Dịch vụ", svcName));
            rows.add(com.danasea.backend.modules.communication.infrastructure.email.design.EmailComponents.KeyValueRow.of(
                    isEn ? "Departure / Quantity" : "Khởi hành / Số lượng", departureTime + " · " + qtyText));
            rows.add(com.danasea.backend.modules.communication.infrastructure.email.design.EmailComponents.KeyValueRow.bold(
                    isEn ? "Subtotal" : "Thành tiền", EmailDesignTokens.formatVnd(subtotal, language)));

            sb.append("• ").append(svcName).append(" - [").append(messages.get("email.booking.status.confirmed", language)).append("]\n");
            sb.append("  ").append(messages.get("email.booking.label.departure", language, departureTime)).append("\n");
            sb.append("  ").append(messages.get("email.booking.label.quantity", language, so.getQuantity())).append("\n");
            sb.append("  ").append(messages.get("email.booking.label.subtotal", language, formatAmountNumber(subtotal, language))).append("\n\n");
        }

        sb.append("--------------------------------------------------\n");
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/vendor/orders";
        sb.append(messages.get("email.booking.cta.vendor", language, ctaUrl)).append("\n\n");
        sb.append("---\n");
        sb.append(messages.get("email.common.footer", language));

        String textBody = sb.toString();
        String badgeLabel = isEn ? "New Booking" : "Đơn đặt mới";
        String ctaLabel = isEn ? "Manage Vendor Orders" : "Mở trang Quản lý đơn hàng";
        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "New booking received" : "Bạn có đơn đặt dịch vụ mới",
                        (isEn ? "New booking #" : "Đơn đặt mới #") + orderCode,
                        badgeLabel,
                        Tone.SUCCESS,
                        null,
                        EmailDesignTokens.escapeHtml(messages.get("email.booking.vendor.intro", language, orderCode)),
                        null,
                        null,
                        null,
                        rows,
                        isEn ? "Confirmed services" : "Chi tiết đơn hàng",
                        null,
                        ctaLabel,
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        language
                )
        );

        return RenderedEmail.builder()
                .to(recipient.email())
                .subject(subject)
                .textBody(textBody)
                .htmlBody(htmlBody)
                .build();
    }

    private String resolveOrderCode(MasterOrderJpaEntity masterOrder) {
        return (masterOrder.getOrderCode() != null && !masterOrder.getOrderCode().isBlank())
                ? masterOrder.getOrderCode()
                : DisplayCodeFormatter.format(masterOrder.getId(), "ORD");
    }

    private boolean isValidActiveSubOrder(SubOrderJpaEntity so) {
        if (so == null || so.getStatus() == null) {
            return false;
        }
        SubOrderStatus st = so.getStatus();
        return st == SubOrderStatus.CONFIRMED
                || st == SubOrderStatus.CHECKED_IN
                || st == SubOrderStatus.IN_PROGRESS
                || st == SubOrderStatus.COMPLETED;
    }

    private String resolveSubOrderStatusText(
            SubOrderStatus status,
            List<RefundJpaEntity> itemRefunds,
            SupportedLanguage language
    ) {
        if (status == SubOrderStatus.CONFIRMED) {
            return "[" + messages.get("email.booking.status.confirmed", language) + "]";
        }
        if (status == SubOrderStatus.CHECKED_IN) {
            return "[" + messages.get("email.booking.status.checked_in", language) + "]";
        }
        if (status == SubOrderStatus.IN_PROGRESS) {
            return "[" + messages.get("email.booking.status.in_progress", language) + "]";
        }
        if (status == SubOrderStatus.COMPLETED) {
            return "[" + messages.get("email.booking.status.completed", language) + "]";
        }

        boolean hasProcessedRefund = itemRefunds.stream().anyMatch(r -> r.getStatus() == RefundStatus.PROCESSED);
        if (hasProcessedRefund) {
            return "[" + messages.get("email.booking.status.refund_processed", language) + "]";
        }

        boolean hasPendingRefund = itemRefunds.stream().anyMatch(r -> r.getStatus() == RefundStatus.PENDING);
        if (hasPendingRefund) {
            return "[" + messages.get("email.booking.status.refund_pending", language) + "]";
        }

        return "[" + messages.get("email.booking.status.cancelled", language) + "]";
    }

    private String formatAmountNumber(BigDecimal amount, SupportedLanguage language) {
        if (amount == null) {
            return "0";
        }
        Locale locale = language == SupportedLanguage.EN ? Locale.US : Locale.forLanguageTag("vi-VN");
        NumberFormat nf = NumberFormat.getNumberInstance(locale);
        nf.setMaximumFractionDigits(0);
        return nf.format(amount);
    }

    private Map<String, Object> parsePayload(String raw) {
        if (raw == null || raw.isBlank()) {
            return Map.of();
        }
        try {
            ObjectMapper mapper = objectMapper != null ? objectMapper : new ObjectMapper();
            return mapper.readValue(raw, new TypeReference<>() {});
        } catch (Exception e) {
            return Map.of();
        }
    }

    private UUID extractOrderId(String businessKey) {
        String[] parts = businessKey.split(":");
        if (parts.length >= 2 && "order".equalsIgnoreCase(parts[0])) {
            return UUID.fromString(parts[1]);
        }
        throw new IllegalArgumentException("Cannot extract orderId from businessKey: " + businessKey);
    }

    private UUID extractVendorId(String businessKey) {
        String[] parts = businessKey.split(":");
        if (parts.length >= 4 && "vendor".equalsIgnoreCase(parts[2])) {
            return UUID.fromString(parts[3]);
        }
        throw new IllegalArgumentException("Cannot extract vendorId from businessKey: " + businessKey);
    }
}
