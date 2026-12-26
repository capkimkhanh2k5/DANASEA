import 'package:flutter/material.dart';
import '../../../../core/l10n/app_localizations.dart';

class OrderSupportReply extends StatelessWidget {
  const OrderSupportReply({super.key, required this.data});
  final Map<String, dynamic> data;

  @override
  Widget build(BuildContext context) {
    final lines = <String>[];
    for (final key in ['answer', 'summary', 'message']) {
      final value = data[key];
      if (value is String && value.trim().isNotEmpty) {
        lines.add(value.trim());
        break;
      }
    }
    final order = data['order'];
    if (order is Map) {
      final code = order['orderCode'];
      final status = const {
        'PAID': 'Đã thanh toán',
        'PENDING_PAYMENT': 'Chờ thanh toán',
        'COMPLETED': 'Đã hoàn thành',
        'CANCELLED': 'Đã hủy',
        'PARTIALLY_COMPLETED': 'Hoàn thành một phần',
      }[order['status']];
      if (code is String && code.isNotEmpty) lines.add(code);
      if (status != null) lines.add(tr(context, status));
      final items = order['items'];
      if (items is List) {
        for (final item in items.whereType<Map>()) {
          final name = item['serviceName'];
          if (name is String && name.isNotEmpty) lines.add(name);
        }
      }
      if (order['status'] == 'PAID') {
        lines.add(
          tr(
            context,
            'Vào Đơn hàng của tôi, mở chi tiết đơn và chọn Xem vé QR.',
          ),
        );
      }
      final preview = data['cancellationPreview'];
      if (data['previewStatus'] == 'CURRENT_POLICY_PREVIEW' &&
          preview is Map &&
          preview['refundAmount'] is num) {
        final amount = (preview['refundAmount'] as num).round();
        lines.add(tr(context, 'Dự kiến hoàn khi hủy: $amount ₫'));
      }
    } else if (data['status'] == 'NEEDS_INPUT') {
      lines.add(tr(context, 'Chọn đơn hàng cần hỗ trợ.'));
    }
    if (lines.isEmpty) {
      lines.add(tr(context, 'Chưa có câu trả lời. Bạn có thể gửi phiếu CSKH.'));
    }
    return Text(lines.join('\n'));
  }
}
