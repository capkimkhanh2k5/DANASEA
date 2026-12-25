package com.danasea.backend.modules.communication.infrastructure.email.design;

import java.util.ArrayList;
import java.util.List;

import com.danasea.backend.modules.communication.infrastructure.email.design.EmailComponents.KeyValueRow;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens.Tone;
import com.danasea.backend.shared.i18n.SupportedLanguage;

/**
 * Structured HTML email templates implementing DANASEA's 5 transactional archetypes
 * in a clean Stripe/Airbnb light minimalist style.
 */
public final class EmailTemplates {

    public record TicketItemView(
            String serviceName,
            String subOrderCode,
            String quantityLabel,
            String statusLabel,
            boolean isConfirmed,
            String departureTime,
            String locationName,
            String address,
            String googleMapsUrl,
            String mapCid,
            String subtotalFormatted
    ) {
    }

    public record BookingTicketView(
            String customerName,
            String customerPhone,
            String customerEmail,
            String orderCode,
            String confirmedAtText,
            boolean isPartial,
            List<TicketItemView> items,
            String subtotalFormatted,
            String discountFormatted,
            String totalPaidFormatted,
            String refundPendingFormatted,
            String refundProcessedFormatted,
            String manageTicketUrl,
            String supportPhone,
            String supportEmail,
            SupportedLanguage lang
    ) {
    }

    public record BookingFinancialReceiptView(
            String customerName,
            String recipientEmail,
            String contactEmail,
            String contactName,
            String orderCode,
            String confirmedAtText,
            boolean isPartial,
            List<TicketItemView> items,
            String subtotalFormatted,
            String discountFormatted,
            String totalPaidFormatted,
            String refundPendingFormatted,
            String refundProcessedFormatted,
            String manageOrderUrl,
            String supportPhone,
            String supportEmail,
            SupportedLanguage lang
    ) {
    }

    public record CheckinTicketView(
            String title,
            String contactName,
            String orderCode,
            List<TicketItemView> items,
            String supportPhone,
            String supportEmail,
            SupportedLanguage lang
    ) {
    }

    public record TripReminderView(
            String subject,
            String recipientName,
            String serviceName,
            String departureTime,
            String meetingPoint,
            String address,
            String coordinates,
            String googleMapsUrl,
            String mapCid,
            String contactPhone,
            String orderUrl,
            String supportPhone,
            String supportEmail,
            SupportedLanguage lang
    ) {
    }

    public record RefundStatusView(
            String subject,
            String badgeLabel,
            Tone tone,
            String recipientName,
            String headline,
            String disclaimer,
            String amountFormatted,
            String refundReference,
            String statusText,
            String ctaLabel,
            String ctaUrl,
            String supportPhone,
            String supportEmail,
            SupportedLanguage lang
    ) {
    }

    public record SettlementView(
            String subject,
            String settlementId,
            String periodLabel,
            String grossAmount,
            String commissionAmount,
            String compensationDeductedAmount,
            String netPayableAmount,
            String ctaLabel,
            String ctaUrl,
            String supportPhone,
            String supportEmail,
            SupportedLanguage lang
    ) {
    }

    public record StructuredInfoView(
            String title,
            String preheader,
            String badgeLabel,
            Tone tone,
            String greeting,
            String lead,
            String calloutTitle,
            String calloutBodyHtml,
            Tone calloutTone,
            List<KeyValueRow> rows,
            String rowsTitle,
            String noteHtml,
            String ctaLabel,
            String ctaUrl,
            String supportPhone,
            String supportEmail,
            SupportedLanguage lang
    ) {
    }

    private EmailTemplates() {
    }

    // =========================================================================
    // ARCHETYPE 1A: Customer Booking E-Ticket (with ZXing QR & Map)
    // =========================================================================
    public static String bookingTicket(BookingTicketView view) {
        boolean isEn = view.lang() == SupportedLanguage.EN;
        Tone tone = view.isPartial() ? Tone.WARNING : Tone.SUCCESS;
        String badge = view.isPartial()
                ? (isEn ? "Partially Confirmed" : "Xác nhận một phần")
                : (isEn ? "Confirmed" : "Đã xác nhận");

        StringBuilder body = new StringBuilder();
        String title = view.isPartial()
                ? (isEn ? "Order partially confirmed" : "Đơn hàng được xác nhận một phần")
                : (isEn ? "Your booking is confirmed" : "Đặt vé thành công");
        String lead = isEn
                ? "Hello <strong>" + EmailDesignTokens.escapeHtml(view.customerName()) + "</strong>, your order <strong>#"
                        + EmailDesignTokens.escapeHtml(view.orderCode()) + "</strong> was processed at "
                        + EmailDesignTokens.escapeHtml(view.confirmedAtText()) + "."
                : "Xin chào <strong>" + EmailDesignTokens.escapeHtml(view.customerName()) + "</strong>, đơn hàng <strong>#"
                        + EmailDesignTokens.escapeHtml(view.orderCode()) + "</strong> của bạn đã được xử lý thành công lúc "
                        + EmailDesignTokens.escapeHtml(view.confirmedAtText()) + ".";
        body.append(EmailComponents.heading(title, lead));

        // QR Code Check-in Block
        body.append(EmailComponents.qrTicketBox(view.orderCode(), view.lang()));

        // Service Items
        appendTicketItems(body, view.items(), true, view.lang());

        // Payment Ledger
        List<KeyValueRow> paymentRows = new ArrayList<>();
        if (view.discountFormatted() != null && !view.discountFormatted().isBlank()) {
            paymentRows.add(KeyValueRow.of(isEn ? "Subtotal" : "Tạm tính", view.subtotalFormatted()));
            paymentRows.add(KeyValueRow.colored(isEn ? "Discount" : "Giảm giá", "-" + view.discountFormatted(), "#0f6b4b"));
        }
        paymentRows.add(KeyValueRow.bold(isEn ? "Total paid" : "Tổng thanh toán", view.totalPaidFormatted()));
        if (view.refundPendingFormatted() != null && !view.refundPendingFormatted().isBlank()) {
            paymentRows.add(KeyValueRow.colored(isEn ? "Pending refund" : "Đang chờ hoàn tiền", view.refundPendingFormatted(), "#9a5804"));
        }
        if (view.refundProcessedFormatted() != null && !view.refundProcessedFormatted().isBlank()) {
            paymentRows.add(KeyValueRow.colored(isEn ? "Refunded" : "Đã hoàn tiền", view.refundProcessedFormatted(), "#0f6b4b"));
        }
        body.append(EmailComponents.keyValueTable(isEn ? "Payment summary" : "Chi tiết thanh toán", paymentRows));

        // Recipient Info
        List<KeyValueRow> guestRows = new ArrayList<>();
        guestRows.add(KeyValueRow.of(isEn ? "Full name" : "Họ và tên", view.customerName()));
        if (view.customerPhone() != null && !view.customerPhone().isBlank()) {
            guestRows.add(KeyValueRow.of(isEn ? "Phone" : "Số điện thoại", view.customerPhone()));
        }
        guestRows.add(KeyValueRow.of("Email", view.customerEmail()));
        body.append(EmailComponents.keyValueTable(isEn ? "Ticket holder" : "Thông tin người nhận vé", guestRows));

        // Single Primary CTA
        body.append(EmailComponents.bulletproofButton(
                isEn ? "Manage Booking" : "Quản lý đơn hàng",
                view.manageTicketUrl(),
                tone
        ));

        // Concise Check-in & Weather Policy Checklist
        body.append(EmailComponents.checklist(
                isEn ? "Important notes" : "Lưu ý trước giờ khởi hành",
                isEn
                        ? List.of(
                                "Arrive at the meeting point 15–20 minutes prior to departure.",
                                "Only items marked Confirmed have valid check-in QR tickets.",
                                "Free rescheduling or 100% automatic refund applies if a Red Weather Alert suspends departure.")
                        : List.of(
                                "Có mặt tại điểm tập kết trước giờ khởi hành 15–20 phút để làm thủ tục.",
                                "Chỉ các mục có trạng thái Đã xác nhận mới có hiệu lực check-in.",
                                "DANASEA hỗ trợ đổi ca miễn phí hoặc hoàn tiền 100% nếu chuyến đi tạm dừng do Cảnh báo Thời tiết Đỏ.")
        ));

        String preheader = (isEn ? "Booking #" : "Mã đặt vé #") + view.orderCode()
                + (view.items() != null && !view.items().isEmpty()
                ? " · " + view.items().getFirst().serviceName() + " (" + view.items().getFirst().departureTime() + ")"
                : "");

        return EmailComponents.masterShell(
                title, preheader, badge, tone, body.toString(),
                view.supportPhone(), view.supportEmail(), view.lang()
        );
    }

    // =========================================================================
    // ARCHETYPE 1B: Guest Check-in Ticket (NO financial/owner details!)
    // =========================================================================
    public static String checkinTicketOnly(CheckinTicketView view) {
        boolean isEn = view.lang() == SupportedLanguage.EN;
        String badge = isEn ? "Check-in Ticket" : "Vé check-in";
        String greetingName = (view.contactName() != null && !view.contactName().isBlank())
                ? view.contactName()
                : (isEn ? "Traveler" : "Quý khách");

        StringBuilder body = new StringBuilder();
        String lead = isEn
                ? "Hello <strong>" + EmailDesignTokens.escapeHtml(greetingName)
                        + "</strong>, your DANASEA e-ticket is ready. Please arrive 15–20 minutes before departure."
                : "Xin chào <strong>" + EmailDesignTokens.escapeHtml(greetingName)
                        + "</strong>, vé điện tử DANASEA của bạn đã sẵn sàng. Vui lòng có mặt trước giờ khởi hành 15–20 phút.";
        body.append(EmailComponents.heading(view.title(), lead));
        body.append(EmailComponents.qrTicketBox(view.orderCode(), view.lang()));
        appendTicketItems(body, view.items(), false, view.lang());

        body.append(EmailComponents.checklist(
                isEn ? "Check-in instructions" : "Hướng dẫn check-in",
                isEn
                        ? List.of(
                                "Keep this QR code private and present it directly to staff at the meeting point.",
                                "If you need assistance on arrival, contact DANASEA support at " + view.supportPhone() + ".")
                        : List.of(
                                "Giữ mã QR cho riêng bạn và xuất trình cho nhân viên tại điểm hẹn.",
                                "Nếu cần hỗ trợ tại bến, liên hệ tổng đài DANASEA " + view.supportPhone() + ".")
        ));

        String preheader = (isEn ? "Check-in QR Ticket #" : "Vé check-in điện tử #") + view.orderCode();
        return EmailComponents.masterShell(
                view.title(), preheader, badge, Tone.SUCCESS, body.toString(),
                view.supportPhone(), view.supportEmail(), view.lang()
        );
    }

    // =========================================================================
    // ARCHETYPE 1C: 24h Trip Reminder (Map + Itinerary, NO QR re-generation)
    // =========================================================================
    public static String tripReminder24h(TripReminderView view) {
        boolean isEn = view.lang() == SupportedLanguage.EN;
        String title = isEn ? "Your trip departs tomorrow" : "Nhắc lịch chuyến đi sắp khởi hành";
        String badge = isEn ? "24h Reminder" : "Nhắc lịch 24h";

        StringBuilder body = new StringBuilder();
        String lead = isEn
                ? "Hello <strong>" + EmailDesignTokens.escapeHtml(view.recipientName())
                        + "</strong>, your coastal experience with DANASEA is coming up soon."
                : "Xin chào <strong>" + EmailDesignTokens.escapeHtml(view.recipientName())
                        + "</strong>, chuyến trải nghiệm biển cùng DANASEA của bạn sắp bắt đầu.";
        body.append(EmailComponents.heading(title, lead));

        List<KeyValueRow> tripRows = new ArrayList<>();
        tripRows.add(KeyValueRow.bold(isEn ? "Experience" : "Dịch vụ", view.serviceName()));
        tripRows.add(KeyValueRow.bold(isEn ? "Departure" : "Khởi hành", view.departureTime()));
        if (view.coordinates() != null && !view.coordinates().isBlank()) {
            tripRows.add(KeyValueRow.mono(isEn ? "Coordinates" : "Tọa độ GPS", view.coordinates()));
        }
        if (view.contactPhone() != null && !view.contactPhone().isBlank()) {
            tripRows.add(KeyValueRow.of(isEn ? "Contact phone" : "Số liên hệ", view.contactPhone()));
        }
        body.append(EmailComponents.keyValueTable(isEn ? "Trip schedule" : "Thông tin chuyến đi", tripRows));

        if (view.meetingPoint() != null || view.address() != null || view.googleMapsUrl() != null) {
            body.append(EmailComponents.meetingPointBlock(
                    view.meetingPoint(), view.address(), view.googleMapsUrl(), view.mapCid(), view.lang()
            ));
        }

        body.append(EmailComponents.bulletproofButton(
                isEn ? "Open E-Ticket on DANASEA" : "Mở vé điện tử trên DANASEA",
                view.orderUrl(),
                Tone.BRAND
        ));

        body.append(EmailComponents.checklist(
                isEn ? "Preparation & safety" : "Chuẩn bị & lưu ý an toàn",
                isEn
                        ? List.of(
                                "Arrive at the meeting point 15–30 minutes before departure.",
                                "Bring swimwear, reef-friendly sunscreen, hat, and sunglasses.",
                                "Always wear a life jacket during water activities and follow the captain's instructions.")
                        : List.of(
                                "Có mặt tại điểm tập kết trước giờ khởi hành 15–30 phút.",
                                "Chuẩn bị đồ bơi, kem chống nắng thân thiện môi trường biển, mũ nón và kính mát.",
                                "Luôn mặc áo phao và tuân thủ hướng dẫn an toàn của thuyền trưởng và hướng dẫn viên.")
        ));

        String preheader = view.serviceName() + " · " + view.departureTime();
        return EmailComponents.masterShell(
                view.subject(), preheader, badge, Tone.BRAND, body.toString(),
                view.supportPhone(), view.supportEmail(), view.lang()
        );
    }

    // =========================================================================
    // ARCHETYPE 2A: Buyer Financial Receipt (when ordering for someone else)
    // =========================================================================
    public static String bookingFinancialReceipt(BookingFinancialReceiptView view) {
        boolean isEn = view.lang() == SupportedLanguage.EN;
        Tone tone = view.isPartial() ? Tone.WARNING : Tone.SUCCESS;
        String badge = view.isPartial()
                ? (isEn ? "Partially Confirmed" : "Xác nhận một phần")
                : (isEn ? "Payment Receipt" : "Biên lai thanh toán");

        StringBuilder body = new StringBuilder();
        String title = isEn ? "Booking & payment confirmed" : "Xác nhận thanh toán & đặt vé";
        String lead = isEn
                ? "Hello <strong>" + EmailDesignTokens.escapeHtml(view.customerName()) + "</strong>, your order <strong>#"
                        + EmailDesignTokens.escapeHtml(view.orderCode()) + "</strong> was confirmed at "
                        + EmailDesignTokens.escapeHtml(view.confirmedAtText()) + "."
                : "Xin chào <strong>" + EmailDesignTokens.escapeHtml(view.customerName()) + "</strong>, đơn hàng <strong>#"
                        + EmailDesignTokens.escapeHtml(view.orderCode()) + "</strong> của bạn đã được thanh toán thành công lúc "
                        + EmailDesignTokens.escapeHtml(view.confirmedAtText()) + ".";
        body.append(EmailComponents.heading(title, lead));

        body.append(EmailComponents.heroMetricBox(
                isEn ? "Total Paid" : "Tổng số tiền đã thanh toán",
                view.totalPaidFormatted(),
                (isEn ? "Order #" : "Mã đơn #") + view.orderCode(),
                tone
        ));

        String guestDisplay = (view.contactName() != null && !view.contactName().isBlank())
                ? EmailDesignTokens.escapeHtml(view.contactName()) + " (" + EmailDesignTokens.escapeHtml(view.contactEmail()) + ")"
                : EmailDesignTokens.escapeHtml(view.contactEmail());
        body.append(EmailComponents.calloutBox(
                isEn ? "Check-in ticket sent to participant" : "Vé QR check-in đã gửi cho người tham gia",
                isEn
                        ? "Because this booking was placed for another attendee, the check-in QR ticket was sent directly to <strong>"
                                + guestDisplay + "</strong>. This email serves as your financial receipt."
                        : "Vì đây là đơn đặt hộ, mã QR check-in đã được gửi trực tiếp tới <strong>"
                                + guestDisplay + "</strong>. Email này là biên lai xác nhận thanh toán của bạn.",
                Tone.BRAND
        ));

        appendTicketItems(body, view.items(), true, view.lang());

        List<KeyValueRow> paymentRows = new ArrayList<>();
        if (view.discountFormatted() != null && !view.discountFormatted().isBlank()) {
            paymentRows.add(KeyValueRow.of(isEn ? "Subtotal" : "Tạm tính", view.subtotalFormatted()));
            paymentRows.add(KeyValueRow.colored(isEn ? "Discount" : "Giảm giá", "-" + view.discountFormatted(), "#0f6b4b"));
        }
        paymentRows.add(KeyValueRow.bold(isEn ? "Total paid" : "Tổng thanh toán", view.totalPaidFormatted()));
        if (view.refundPendingFormatted() != null && !view.refundPendingFormatted().isBlank()) {
            paymentRows.add(KeyValueRow.colored(isEn ? "Pending refund" : "Đang chờ hoàn tiền", view.refundPendingFormatted(), "#9a5804"));
        }
        if (view.refundProcessedFormatted() != null && !view.refundProcessedFormatted().isBlank()) {
            paymentRows.add(KeyValueRow.colored(isEn ? "Refunded" : "Đã hoàn tiền", view.refundProcessedFormatted(), "#0f6b4b"));
        }
        body.append(EmailComponents.keyValueTable(isEn ? "Payment summary" : "Chi tiết thanh toán", paymentRows));

        body.append(EmailComponents.bulletproofButton(
                isEn ? "View Order Details" : "Xem chi tiết đơn hàng",
                view.manageOrderUrl(),
                tone
        ));

        String preheader = (isEn ? "Payment receipt #" : "Biên lai thanh toán #") + view.orderCode() + " · " + view.totalPaidFormatted();
        return EmailComponents.masterShell(
                title, preheader, badge, tone, body.toString(),
                view.supportPhone(), view.supportEmail(), view.lang()
        );
    }

    // =========================================================================
    // ARCHETYPE 2B: Refund Status (Stripe Receipt Style)
    // =========================================================================
    public static String refundStatus(RefundStatusView view) {
        boolean isEn = view.lang() == SupportedLanguage.EN;
        StringBuilder body = new StringBuilder();
        String lead = isEn
                ? "Hello <strong>" + EmailDesignTokens.escapeHtml(view.recipientName()) + "</strong>, "
                        + EmailDesignTokens.escapeHtml(view.headline())
                : "Xin chào <strong>" + EmailDesignTokens.escapeHtml(view.recipientName()) + "</strong>, "
                        + EmailDesignTokens.escapeHtml(view.headline());
        body.append(EmailComponents.heading(
                view.badgeLabel(),
                lead
        ));
        body.append(EmailComponents.heroMetricBox(
                isEn ? "Refund amount" : "Số tiền hoàn",
                view.amountFormatted(),
                view.statusText(),
                view.tone()
        ));

        List<KeyValueRow> rows = new ArrayList<>();
        rows.add(KeyValueRow.mono(isEn ? "Refund reference" : "Mã tham chiếu hoàn tiền", view.refundReference()));
        rows.add(KeyValueRow.of(isEn ? "Status" : "Trạng thái", view.statusText()));
        body.append(EmailComponents.keyValueTable(isEn ? "Transaction details" : "Chi tiết giao dịch", rows));

        if (view.disclaimer() != null && !view.disclaimer().isBlank()) {
            body.append(EmailComponents.calloutBox(
                    isEn ? "Processing timeline" : "Thời gian nhận tiền",
                    EmailDesignTokens.escapeHtml(view.disclaimer()),
                    Tone.BRAND
            ));
        }

        body.append(EmailComponents.bulletproofButton(view.ctaLabel(), view.ctaUrl(), view.tone()));

        String preheader = view.amountFormatted() + " · " + view.statusText();
        return EmailComponents.masterShell(
                view.subject(), preheader, view.badgeLabel(), view.tone(), body.toString(),
                view.supportPhone(), view.supportEmail(), view.lang()
        );
    }

    // =========================================================================
    // ARCHETYPE 2C: Vendor Settlement Finalized
    // =========================================================================
    public static String settlementFinalized(SettlementView view) {
        boolean isEn = view.lang() == SupportedLanguage.EN;
        String title = isEn ? "Settlement statement finalized" : "Kỳ đối soát đã hoàn tất";
        String badge = isEn ? "Settlement Finalized" : "Hoàn tất đối soát";
        String lead = isEn
                ? "Your DANASEA partner settlement cycle has been reviewed and finalized."
                : "Kỳ đối soát doanh thu đối tác trên DANASEA của bạn đã được chốt và hoàn tất.";

        StringBuilder body = new StringBuilder();
        body.append(EmailComponents.heading(title, lead));
        body.append(EmailComponents.heroMetricBox(
                isEn ? "Net Payable" : "Số tiền thực nhận (Net Payable)",
                view.netPayableAmount(),
                (isEn ? "Cycle: " : "Kỳ đối soát: ") + view.periodLabel(),
                Tone.SUCCESS
        ));

        List<KeyValueRow> rows = List.of(
                KeyValueRow.mono(isEn ? "Settlement ID" : "Mã kỳ đối soát", view.settlementId()),
                KeyValueRow.of(isEn ? "Period" : "Thời gian", view.periodLabel()),
                KeyValueRow.of(isEn ? "Gross booking total" : "Tổng doanh thu vé (Gross)", view.grossAmount()),
                KeyValueRow.of(isEn ? "Platform commission" : "Hoa hồng nền tảng", view.commissionAmount()),
                KeyValueRow.of(isEn ? "Compensation / deductions" : "Khấu trừ bồi thường", view.compensationDeductedAmount()),
                KeyValueRow.bold(isEn ? "Net payable" : "Thực nhận", view.netPayableAmount())
        );
        body.append(EmailComponents.keyValueTable(isEn ? "Breakdown" : "Bảng kê chi tiết", rows));
        body.append(EmailComponents.bulletproofButton(view.ctaLabel(), view.ctaUrl(), Tone.SUCCESS));

        String preheader = (isEn ? "Net payable: " : "Thực nhận: ") + view.netPayableAmount();
        return EmailComponents.masterShell(
                view.subject(), preheader, badge, Tone.SUCCESS, body.toString(),
                view.supportPhone(), view.supportEmail(), view.lang()
        );
    }

    // =========================================================================
    // ARCHETYPE 3 & 5: Structured Info / Alert / Notification / Ops
    // =========================================================================
    public static String structuredInfo(StructuredInfoView view) {
        StringBuilder body = new StringBuilder();
        String lead = "";
        if (view.greeting() != null && !view.greeting().isBlank() && view.lead() != null && !view.lead().isBlank()) {
            lead = EmailDesignTokens.escapeHtml(view.greeting()) + "<br/><br/>" + view.lead();
        } else if (view.lead() != null && !view.lead().isBlank()) {
            lead = view.lead();
        } else if (view.greeting() != null && !view.greeting().isBlank()) {
            lead = EmailDesignTokens.escapeHtml(view.greeting());
        }

        body.append(EmailComponents.heading(view.title(), lead));

        if (view.calloutBodyHtml() != null && !view.calloutBodyHtml().isBlank()) {
            body.append(EmailComponents.calloutBox(
                    view.calloutTitle(),
                    view.calloutBodyHtml(),
                    view.calloutTone() != null ? view.calloutTone() : view.tone()
            ));
        }

        if (view.rows() != null && !view.rows().isEmpty()) {
            body.append(EmailComponents.keyValueTable(view.rowsTitle(), view.rows()));
        }

        if (view.noteHtml() != null && !view.noteHtml().isBlank()) {
            body.append(EmailComponents.paragraph(view.noteHtml()));
        }

        if (view.ctaLabel() != null && !view.ctaLabel().isBlank()
                && view.ctaUrl() != null && !view.ctaUrl().isBlank()) {
            body.append(EmailComponents.bulletproofButton(view.ctaLabel(), view.ctaUrl(), view.tone()));
        }

        return EmailComponents.masterShell(
                view.title(), view.preheader(), view.badgeLabel(), view.tone(), body.toString(),
                view.supportPhone(), view.supportEmail(), view.lang()
        );
    }

    // =========================================================================
    // ARCHETYPE 4A: OTP & Security Verification Code
    // =========================================================================
    public static String otpVerification(
            String title,
            String badgeLabel,
            String descriptionHtml,
            String otpCode,
            int validMinutes,
            String extraSecurityNote,
            String supportPhone,
            String supportEmail,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        StringBuilder body = new StringBuilder();
        body.append(EmailComponents.heading(title, descriptionHtml));

        String validText = isEn
                ? "This code expires in " + validMinutes + " minutes. Never share it with anyone."
                : "Mã có hiệu lực trong " + validMinutes + " phút. Tuyệt đối không chia sẻ mã này với bất kỳ ai.";
        body.append(EmailComponents.codeBox(
                isEn ? "Verification Code" : "Mã xác thực",
                otpCode,
                validText,
                true
        ));

        if (extraSecurityNote != null && !extraSecurityNote.isBlank()) {
            body.append(EmailComponents.paragraph(EmailDesignTokens.escapeHtml(extraSecurityNote)));
        }

        String preheader = (isEn ? "Your DANASEA verification code: " : "Mã xác thực DANASEA của bạn: ") + otpCode;
        return EmailComponents.masterShell(
                title, preheader, badgeLabel, Tone.BRAND, body.toString(),
                supportPhone, supportEmail, lang
        );
    }

    // =========================================================================
    // ARCHETYPE 4B: Personal Voucher Issued
    // =========================================================================
    public static String personalVoucher(
            String subject,
            String recipientName,
            String code,
            String discountValue,
            String minOrder,
            String validTo,
            String ctaUrl,
            String supportPhone,
            String supportEmail,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String title = isEn ? "You received a personal voucher" : "Ưu đãi riêng dành cho bạn";
        String badge = isEn ? "Personal Voucher" : "Ưu đãi cá nhân";
        String lead = isEn
                ? "Hello <strong>" + EmailDesignTokens.escapeHtml(recipientName)
                        + "</strong>, DANASEA is pleased to offer you a personal discount code for your next coastal experience."
                : "Xin chào <strong>" + EmailDesignTokens.escapeHtml(recipientName)
                        + "</strong>, DANASEA gửi tặng bạn mã giảm giá cá nhân cho trải nghiệm biển sắp tới.";

        StringBuilder body = new StringBuilder();
        body.append(EmailComponents.heading(title, lead));
        body.append(EmailComponents.codeBox(
                isEn ? "Voucher Code" : "Mã ưu đãi",
                code,
                (isEn ? "Valid until " : "Hạn sử dụng đến ") + validTo,
                false
        ));
        body.append(EmailComponents.keyValueTable(
                isEn ? "Voucher details" : "Điều kiện áp dụng",
                List.of(
                        KeyValueRow.bold(isEn ? "Discount value" : "Mức giảm", discountValue),
                        KeyValueRow.of(isEn ? "Minimum order" : "Đơn tối thiểu", minOrder),
                        KeyValueRow.of(isEn ? "Valid until" : "Hạn sử dụng", validTo)
                )
        ));
        body.append(EmailComponents.bulletproofButton(
                isEn ? "View My Vouchers" : "Mở Kho Voucher của tôi",
                ctaUrl,
                Tone.BRAND
        ));

        String preheader = code + " · " + discountValue;
        return EmailComponents.masterShell(
                subject, preheader, badge, Tone.BRAND, body.toString(),
                supportPhone, supportEmail, lang
        );
    }

    private static void appendTicketItems(
            StringBuilder body,
            List<TicketItemView> items,
            boolean includePrice,
            SupportedLanguage lang
    ) {
        if (items == null || items.isEmpty()) {
            return;
        }
        boolean isEn = lang == SupportedLanguage.EN;
        for (int i = 0; i < items.size(); i++) {
            TicketItemView item = items.get(i);
            String sectionTitle = items.size() > 1
                    ? (isEn ? "Experience #" + (i + 1) : "Trải nghiệm #" + (i + 1))
                    : (isEn ? "Experience details" : "Chi tiết dịch vụ");

            List<KeyValueRow> rows = new ArrayList<>();
            rows.add(KeyValueRow.bold(isEn ? "Service" : "Dịch vụ", item.serviceName()));
            rows.add(KeyValueRow.mono(isEn ? "Ticket ID" : "Mã vé", item.subOrderCode()));
            rows.add(KeyValueRow.of(isEn ? "Departure" : "Khởi hành", item.departureTime()));
            rows.add(KeyValueRow.of(isEn ? "Quantity" : "Số lượng", item.quantityLabel()));
            rows.add(KeyValueRow.colored(
                    isEn ? "Status" : "Trạng thái",
                    item.statusLabel(),
                    item.isConfirmed() ? "#0f6b4b" : "#b42318"
            ));
            if (includePrice && item.subtotalFormatted() != null && !item.subtotalFormatted().isBlank()) {
                rows.add(KeyValueRow.of(isEn ? "Subtotal" : "Thành tiền", item.subtotalFormatted()));
            }
            body.append(EmailComponents.keyValueTable(sectionTitle, rows));

            if (item.locationName() != null || item.address() != null || item.googleMapsUrl() != null) {
                body.append(EmailComponents.meetingPointBlock(
                        item.locationName(), item.address(), item.googleMapsUrl(), item.mapCid(), lang
                ));
            }
        }
    }
}
