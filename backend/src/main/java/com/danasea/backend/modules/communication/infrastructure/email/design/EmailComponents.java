package com.danasea.backend.modules.communication.infrastructure.email.design;

import java.util.List;

import com.danasea.backend.modules.communication.infrastructure.email.EmailInlineAssetHelper;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens.Tone;
import com.danasea.backend.shared.i18n.SupportedLanguage;

/**
 * Reusable Gmail-compatible HTML email building blocks (Stripe/Airbnb light minimalist style).
 */
public final class EmailComponents {

    private static final String PREHEADER_SPACER =
            "&#8204;&nbsp;".repeat(28);

    public record KeyValueRow(
            String label,
            String value,
            boolean bold,
            boolean monospace,
            String valueColorOverride
    ) {
        public static KeyValueRow of(String label, String value) {
            return new KeyValueRow(label, value, false, false, null);
        }

        public static KeyValueRow bold(String label, String value) {
            return new KeyValueRow(label, value, true, false, null);
        }

        public static KeyValueRow mono(String label, String value) {
            return new KeyValueRow(label, value, true, true, null);
        }

        public static KeyValueRow colored(String label, String value, String colorHex) {
            return new KeyValueRow(label, value, true, false, colorHex);
        }
    }

    private EmailComponents() {
    }

    public static String masterShell(
            String title,
            String preheader,
            String statusLabel,
            Tone tone,
            String bodyHtml,
            String supportPhone,
            String supportEmail,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        Tone activeTone = tone != null ? tone : Tone.BRAND;
        String safeTitle = EmailDesignTokens.escapeHtml(title != null ? title : EmailDesignTokens.BRAND_NAME);
        String safePreheader = EmailDesignTokens.escapeHtml(preheader != null && !preheader.isBlank() ? preheader : safeTitle);
        String resolvedEmail = (supportEmail != null && !supportEmail.isBlank())
                ? supportEmail.trim()
                : EmailDesignTokens.DEFAULT_SUPPORT_EMAIL;

        StringBuilder html = new StringBuilder(4096);
        html.append("<!DOCTYPE html><html lang=\"").append(isEn ? "en" : "vi").append("\">")
                .append("<head><meta charset=\"UTF-8\">")
                .append("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1.0\">")
                .append("<meta name=\"color-scheme\" content=\"light only\">")
                .append("<meta name=\"supported-color-schemes\" content=\"light only\">")
                .append("<title>").append(safeTitle).append("</title></head>")
                .append("<body style=\"margin:0;padding:0;background-color:").append(EmailDesignTokens.BG_CANVAS)
                .append(";font-family:").append(EmailDesignTokens.FONT_STACK)
                .append(";color:").append(EmailDesignTokens.TEXT_PRIMARY)
                .append(";-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;\">");

        // Hidden Preheader + zero-width spacer
        html.append("<div style=\"display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;\">")
                .append(safePreheader)
                .append("<span style=\"white-space:nowrap;\">").append(PREHEADER_SPACER).append("</span>")
                .append("</div>");

        // Outer canvas
        html.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
                .append("bgcolor=\"").append(EmailDesignTokens.BG_CANVAS).append("\" ")
                .append("style=\"background-color:").append(EmailDesignTokens.BG_CANVAS).append(";\">")
                .append("<tr><td align=\"center\" style=\"padding:24px 12px;\">");

        // Single clean white card container
        html.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
                .append("bgcolor=\"").append(EmailDesignTokens.BG_CARD).append("\" ")
                .append("style=\"max-width:600px;margin:0 auto;background-color:").append(EmailDesignTokens.BG_CARD)
                .append(";border:1px solid ").append(EmailDesignTokens.BORDER_DEFAULT)
                .append(";border-radius:12px;overflow:hidden;\">");

        // Header Bar (Left: Logo + Brand Wordmark | Right: Subtle Status Pill)
        html.append("<tr><td style=\"padding:20px 28px 18px 28px;border-bottom:1px solid ")
                .append(EmailDesignTokens.BORDER_DIVIDER).append(";\">")
                .append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\"><tr>")
                .append("<td valign=\"middle\" align=\"left\">")
                .append("<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\"><tr>")
                .append("<td valign=\"middle\" style=\"padding-right:10px;\">")
                .append("<img src=\"cid:").append(EmailInlineAssetHelper.CID_LOGO)
                .append("\" width=\"28\" height=\"28\" alt=\"DANASEA\" style=\"display:block;border:0;outline:none;\"/>")
                .append("</td>")
                .append("<td valign=\"middle\" style=\"font-size:15px;font-weight:700;letter-spacing:0.08em;color:")
                .append(EmailDesignTokens.PRIMARY).append(";line-height:1;\">DANASEA</td>")
                .append("</tr></table></td>");

        if (statusLabel != null && !statusLabel.isBlank()) {
            html.append("<td valign=\"middle\" align=\"right\">")
                    .append("<span style=\"display:inline-block;padding:4px 11px;border-radius:999px;")
                    .append("background-color:").append(activeTone.pillBg()).append(";")
                    .append("border:1px solid ").append(activeTone.pillBorder()).append(";")
                    .append("font-size:12px;font-weight:600;color:").append(activeTone.pillText())
                    .append(";line-height:1.3;white-space:nowrap;\">")
                    .append(EmailDesignTokens.escapeHtml(statusLabel))
                    .append("</span></td>");
        }
        html.append("</tr></table></td></tr>");

        // Body Content
        html.append("<tr><td style=\"padding:28px 28px 24px 28px;font-size:15px;line-height:1.6;color:")
                .append(EmailDesignTokens.TEXT_PRIMARY).append(";\">")
                .append(bodyHtml)
                .append("</td></tr>");

        // Minimalist Single-Source Footer
        html.append("<tr><td bgcolor=\"").append(EmailDesignTokens.BG_SUBTLE).append("\" ")
                .append("style=\"background-color:").append(EmailDesignTokens.BG_SUBTLE)
                .append(";border-top:1px solid ").append(EmailDesignTokens.BORDER_DIVIDER)
                .append(";padding:20px 28px;\">")
                .append("<div style=\"font-size:12px;font-weight:600;color:")
                .append(EmailDesignTokens.TEXT_SECONDARY).append(";margin-bottom:4px;\">")
                .append(isEn ? "DANASEA &middot; Da Nang, Vietnam" : "DANASEA &middot; Đà Nẵng, Việt Nam")
                .append("</div>")
                .append("<div style=\"font-size:12px;color:").append(EmailDesignTokens.TEXT_MUTED).append(";line-height:1.6;margin-bottom:8px;\">");

        if (supportPhone != null && !supportPhone.isBlank()) {
            html.append("Hotline: <strong style=\"color:").append(EmailDesignTokens.TEXT_SECONDARY).append(";\">")
                    .append(EmailDesignTokens.escapeHtml(supportPhone.trim())).append("</strong> &middot; ");
        }
        html.append("Email: <a href=\"mailto:").append(EmailDesignTokens.escapeHtml(resolvedEmail))
                .append("\" style=\"color:").append(EmailDesignTokens.PRIMARY)
                .append(";text-decoration:none;font-weight:600;\">")
                .append(EmailDesignTokens.escapeHtml(resolvedEmail)).append("</a></div>")
                .append("<div style=\"font-size:11px;color:").append(EmailDesignTokens.TEXT_MUTED).append(";line-height:1.5;\">")
                .append(isEn
                        ? "This is an automated transactional email from DANASEA. Please do not reply directly."
                        : "Đây là email giao dịch tự động từ hệ thống DANASEA. Vui lòng không trả lời trực tiếp email này.")
                .append("</div></td></tr>");

        html.append("</table></td></tr></table></body></html>");
        return html.toString();
    }

    public static String heading(String title, String leadHtml) {
        StringBuilder sb = new StringBuilder();
        if (title != null && !title.isBlank()) {
            sb.append("<h1 style=\"margin:0 0 8px 0;font-size:21px;font-weight:700;line-height:1.3;letter-spacing:-0.015em;color:")
                    .append(EmailDesignTokens.TEXT_PRIMARY).append(";\">")
                    .append(EmailDesignTokens.escapeHtml(title))
                    .append("</h1>");
        }
        if (leadHtml != null && !leadHtml.isBlank()) {
            sb.append("<p style=\"margin:0 0 20px 0;font-size:15px;line-height:1.6;color:")
                    .append(EmailDesignTokens.TEXT_SECONDARY).append(";\">")
                    .append(leadHtml)
                    .append("</p>");
        }
        return sb.toString();
    }

    public static String paragraph(String textHtml) {
        return "<p style=\"margin:0 0 14px 0;font-size:15px;line-height:1.6;color:"
                + EmailDesignTokens.TEXT_SECONDARY + ";\">" + textHtml + "</p>";
    }

    public static String sectionLabel(String label) {
        return "<div style=\"font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:"
                + EmailDesignTokens.TEXT_MUTED + ";margin:20px 0 8px 0;\">"
                + EmailDesignTokens.escapeHtml(label) + "</div>";
    }

    public static String heroMetricBox(String label, String value, String subNote, Tone tone) {
        Tone active = tone != null ? tone : Tone.BRAND;
        StringBuilder sb = new StringBuilder();
        sb.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
                .append("bgcolor=\"").append(EmailDesignTokens.BG_SUBTLE).append("\" ")
                .append("style=\"background-color:").append(EmailDesignTokens.BG_SUBTLE)
                .append(";border:1px solid ").append(EmailDesignTokens.BORDER_DEFAULT)
                .append(";border-radius:10px;margin:0 0 20px 0;\">")
                .append("<tr><td style=\"padding:18px 20px;\">")
                .append("<div style=\"font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:")
                .append(EmailDesignTokens.TEXT_MUTED).append(";margin-bottom:6px;\">")
                .append(EmailDesignTokens.escapeHtml(label)).append("</div>")
                .append("<div style=\"font-size:26px;font-weight:700;line-height:1.2;color:")
                .append(active == Tone.DANGER ? EmailDesignTokens.ACCENT_CORAL : EmailDesignTokens.TEXT_PRIMARY)
                .append(";font-variant-numeric:tabular-nums;\">")
                .append(EmailDesignTokens.escapeHtml(value)).append("</div>");
        if (subNote != null && !subNote.isBlank()) {
            sb.append("<div style=\"font-size:13px;color:").append(EmailDesignTokens.TEXT_SECONDARY)
                    .append(";margin-top:6px;line-height:1.5;\">")
                    .append(EmailDesignTokens.escapeHtml(subNote)).append("</div>");
        }
        sb.append("</td></tr></table>");
        return sb.toString();
    }

    public static String calloutBox(String title, String messageHtml, Tone tone) {
        Tone active = tone != null ? tone : Tone.BRAND;
        StringBuilder sb = new StringBuilder();
        sb.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
                .append("bgcolor=\"").append(active.calloutBg()).append("\" ")
                .append("style=\"background-color:").append(active.calloutBg())
                .append(";border:1px solid ").append(active.pillBorder())
                .append(";border-left:3px solid ").append(active.calloutBorder())
                .append(";border-radius:8px;margin:0 0 20px 0;\">")
                .append("<tr><td style=\"padding:14px 16px;\">");
        if (title != null && !title.isBlank()) {
            sb.append("<div style=\"font-size:13px;font-weight:700;color:").append(active.pillText())
                    .append(";margin-bottom:4px;\">")
                    .append(EmailDesignTokens.escapeHtml(title)).append("</div>");
        }
        sb.append("<div style=\"font-size:14px;line-height:1.55;color:").append(EmailDesignTokens.TEXT_PRIMARY).append(";\">")
                .append(messageHtml).append("</div></td></tr></table>");
        return sb.toString();
    }

    public static String keyValueTable(String sectionTitle, List<KeyValueRow> rows) {
        if (rows == null || rows.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        if (sectionTitle != null && !sectionTitle.isBlank()) {
            sb.append(sectionLabel(sectionTitle));
        }
        sb.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
                .append("style=\"border-top:1px solid ").append(EmailDesignTokens.BORDER_DIVIDER).append(";margin-bottom:16px;\">");
        for (int i = 0; i < rows.size(); i++) {
            KeyValueRow row = rows.get(i);
            String valueColor = row.valueColorOverride() != null
                    ? row.valueColorOverride()
                    : EmailDesignTokens.TEXT_PRIMARY;
            String font = row.monospace() ? EmailDesignTokens.FONT_MONO : EmailDesignTokens.FONT_STACK;
            String fontSize = row.bold() ? "15px" : "14px";
            String fontWeight = row.bold() ? "700" : "500";
            sb.append("<tr>")
                    .append("<td valign=\"top\" style=\"padding:10px 12px 10px 0;border-bottom:1px solid ")
                    .append(EmailDesignTokens.BORDER_DIVIDER).append(";font-size:13px;color:")
                    .append(EmailDesignTokens.TEXT_MUTED).append(";line-height:1.5;white-space:nowrap;\">")
                    .append(EmailDesignTokens.escapeHtml(row.label()))
                    .append("</td>")
                    .append("<td valign=\"top\" align=\"right\" style=\"padding:10px 0;border-bottom:1px solid ")
                    .append(EmailDesignTokens.BORDER_DIVIDER).append(";font-size:").append(fontSize)
                    .append(";font-weight:").append(fontWeight).append(";font-family:").append(font)
                    .append(";color:").append(valueColor).append(";line-height:1.5;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;\">")
                    .append(EmailDesignTokens.escapeHtml(row.value()))
                    .append("</td></tr>");
        }
        sb.append("</table>");
        return sb.toString();
    }

    public static String codeBox(String label, String code, String validMeta, boolean otpStyle) {
        String tracking = otpStyle ? "8px" : "2px";
        String size = otpStyle ? "32px" : "22px";
        StringBuilder sb = new StringBuilder();
        sb.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
                .append("bgcolor=\"").append(EmailDesignTokens.BG_SUBTLE).append("\" ")
                .append("style=\"background-color:").append(EmailDesignTokens.BG_SUBTLE)
                .append(";border:1px solid ").append(EmailDesignTokens.BORDER_DEFAULT)
                .append(";border-radius:10px;margin:8px 0 20px 0;\">")
                .append("<tr><td align=\"center\" style=\"padding:22px 20px;\">");
        if (label != null && !label.isBlank()) {
            sb.append("<div style=\"font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:")
                    .append(EmailDesignTokens.TEXT_MUTED).append(";margin-bottom:10px;\">")
                    .append(EmailDesignTokens.escapeHtml(label)).append("</div>");
        }
        sb.append("<div style=\"display:inline-block;background-color:#ffffff;border:1px solid ")
                .append(EmailDesignTokens.BORDER_DEFAULT).append(";border-radius:8px;padding:12px 24px;")
                .append("font-family:").append(EmailDesignTokens.FONT_MONO).append(";font-size:").append(size)
                .append(";font-weight:700;letter-spacing:").append(tracking).append(";color:")
                .append(EmailDesignTokens.PRIMARY).append(";line-height:1.2;\">")
                .append(EmailDesignTokens.escapeHtml(code))
                .append("</div>");
        if (validMeta != null && !validMeta.isBlank()) {
            sb.append("<div style=\"font-size:13px;color:").append(EmailDesignTokens.TEXT_MUTED)
                    .append(";margin-top:12px;line-height:1.5;\">")
                    .append(EmailDesignTokens.escapeHtml(validMeta)).append("</div>");
        }
        sb.append("</td></tr></table>");
        return sb.toString();
    }

    public static String qrTicketBox(String bookingCode, SupportedLanguage lang) {
        boolean isEn = lang == SupportedLanguage.EN;
        StringBuilder sb = new StringBuilder();
        sb.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
                .append("bgcolor=\"#ffffff\" style=\"background-color:#ffffff;border:1px solid ")
                .append(EmailDesignTokens.BORDER_DEFAULT).append(";border-radius:10px;margin:0 0 22px 0;\">")
                .append("<tr><td align=\"center\" style=\"padding:22px 20px;\">")
                .append("<div style=\"font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:")
                .append(EmailDesignTokens.TEXT_MUTED).append(";margin-bottom:14px;\">")
                .append(isEn ? "Check-in QR Ticket" : "Mã QR Check-in")
                .append("</div>")
                // Solid white quiet zone container
                .append("<div style=\"display:inline-block;background-color:#ffffff;padding:8px;border:1px solid ")
                .append(EmailDesignTokens.BORDER_DIVIDER).append(";border-radius:8px;\">")
                .append("<img src=\"cid:").append(EmailInlineAssetHelper.CID_QR)
                .append("\" width=\"188\" height=\"188\" alt=\"QR Check-in\" style=\"display:block;border:0;outline:none;\"/>")
                .append("</div>")
                .append("<div style=\"margin-top:14px;font-size:12px;color:").append(EmailDesignTokens.TEXT_MUTED).append(";\">")
                .append(isEn ? "Backup Booking Code" : "Mã đặt vé dự phòng")
                .append("</div>")
                .append("<div style=\"display:inline-block;margin-top:6px;padding:6px 14px;background-color:")
                .append(EmailDesignTokens.BG_SUBTLE).append(";border:1px solid ").append(EmailDesignTokens.BORDER_DEFAULT)
                .append(";border-radius:6px;font-family:").append(EmailDesignTokens.FONT_MONO)
                .append(";font-size:16px;font-weight:700;letter-spacing:0.06em;color:")
                .append(EmailDesignTokens.PRIMARY).append(";\">")
                .append(EmailDesignTokens.escapeHtml(bookingCode))
                .append("</div>")
                .append("<div style=\"font-size:12px;color:").append(EmailDesignTokens.TEXT_MUTED)
                .append(";margin-top:12px;line-height:1.5;\">")
                .append(isEn
                        ? "Present this QR code to staff at the meeting point. Tip: take a screenshot for offline access."
                        : "Xuất trình mã QR này cho nhân viên tại điểm tập kết. Mẹo: chụp ảnh màn hình phòng trường hợp mất sóng tại bến.")
                .append("</div></td></tr></table>");
        return sb.toString();
    }

    public static String meetingPointBlock(
            String locationName,
            String address,
            String googleMapsUrl,
            String mapCid,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String resolvedLoc = (locationName != null && !locationName.isBlank())
                ? locationName
                : (isEn ? "Da Nang" : "Đà Nẵng");
        StringBuilder sb = new StringBuilder();
        sb.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
                .append("bgcolor=\"").append(EmailDesignTokens.BG_SUBTLE).append("\" ")
                .append("style=\"background-color:").append(EmailDesignTokens.BG_SUBTLE)
                .append(";border:1px solid ").append(EmailDesignTokens.BORDER_DEFAULT)
                .append(";border-radius:10px;margin:12px 0 18px 0;\">")
                .append("<tr><td style=\"padding:16px;\">")
                .append("<div style=\"font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:")
                .append(EmailDesignTokens.TEXT_MUTED).append(";margin-bottom:4px;\">")
                .append(isEn ? "Meeting Point" : "Điểm tập kết")
                .append("</div>")
                .append("<div style=\"font-size:15px;font-weight:700;color:")
                .append(EmailDesignTokens.TEXT_PRIMARY).append(";line-height:1.4;\">")
                .append(EmailDesignTokens.escapeHtml(resolvedLoc)).append("</div>");

        if (address != null && !address.isBlank() && !address.equalsIgnoreCase(resolvedLoc)) {
            sb.append("<div style=\"font-size:13px;color:").append(EmailDesignTokens.TEXT_SECONDARY)
                    .append(";margin-top:3px;line-height:1.5;\">")
                    .append(EmailDesignTokens.escapeHtml(address)).append("</div>");
        }

        if (mapCid != null && !mapCid.isBlank()) {
            String imgTag = "<img src=\"cid:" + EmailDesignTokens.escapeHtml(mapCid)
                    + "\" width=\"510\" alt=\""
                    + EmailDesignTokens.escapeHtml(isEn ? "Meeting point map" : "Bản đồ điểm tập kết")
                    + "\" style=\"display:block;width:100%;max-width:510px;height:auto;border-radius:8px;border:1px solid "
                    + EmailDesignTokens.BORDER_DEFAULT + ";\"/>";
            sb.append("<div style=\"margin-top:12px;\">");
            if (googleMapsUrl != null && !googleMapsUrl.isBlank()) {
                sb.append("<a href=\"").append(EmailDesignTokens.escapeHtml(googleMapsUrl))
                        .append("\" target=\"_blank\" rel=\"noopener\" style=\"display:block;text-decoration:none;\">")
                        .append(imgTag).append("</a>");
            } else {
                sb.append(imgTag);
            }
            sb.append("</div>");
        }

        if (googleMapsUrl != null && !googleMapsUrl.isBlank()) {
            sb.append("<div style=\"margin-top:10px;\">")
                    .append("<a href=\"").append(EmailDesignTokens.escapeHtml(googleMapsUrl))
                    .append("\" target=\"_blank\" rel=\"noopener\" style=\"font-size:13px;font-weight:600;color:")
                    .append(EmailDesignTokens.PRIMARY).append(";text-decoration:none;\">")
                    .append(isEn ? "Open in Google Maps &rarr;" : "Mở chỉ đường trên Google Maps &rarr;")
                    .append("</a></div>");
        }

        sb.append("</td></tr></table>");
        return sb.toString();
    }

    public static String bulletproofButton(String label, String url, Tone tone) {
        if (label == null || label.isBlank() || url == null || url.isBlank()) {
            return "";
        }
        Tone active = tone != null ? tone : Tone.BRAND;
        String bg = active.ctaBg();
        return "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"margin:22px 0 6px 0;\">"
                + "<tr><td align=\"center\" bgcolor=\"" + bg + "\" style=\"background-color:" + bg + ";border-radius:8px;\">"
                + "<a href=\"" + EmailDesignTokens.escapeHtml(url) + "\" target=\"_blank\" rel=\"noopener\" "
                + "style=\"display:inline-block;padding:12px 24px;font-family:" + EmailDesignTokens.FONT_STACK
                + ";font-size:14px;font-weight:600;line-height:20px;color:#ffffff !important;text-decoration:none;border-radius:8px;\">"
                + EmailDesignTokens.escapeHtml(label)
                + "</a></td></tr></table>";
    }

    public static String checklist(String title, List<String> items) {
        if (items == null || items.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        sb.append("<div style=\"border-top:1px solid ").append(EmailDesignTokens.BORDER_DIVIDER)
                .append(";padding-top:18px;margin-top:20px;\">");
        if (title != null && !title.isBlank()) {
            sb.append("<div style=\"font-size:13px;font-weight:700;color:")
                    .append(EmailDesignTokens.TEXT_PRIMARY).append(";margin-bottom:8px;\">")
                    .append(EmailDesignTokens.escapeHtml(title)).append("</div>");
        }
        sb.append("<ul style=\"margin:0;padding-left:18px;font-size:13px;line-height:1.65;color:")
                .append(EmailDesignTokens.TEXT_SECONDARY).append(";\">");
        for (String item : items) {
            if (item != null && !item.isBlank()) {
                sb.append("<li style=\"margin-bottom:4px;\">").append(EmailDesignTokens.escapeHtml(item)).append("</li>");
            }
        }
        sb.append("</ul></div>");
        return sb.toString();
    }
}
