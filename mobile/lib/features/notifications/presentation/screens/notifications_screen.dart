import 'package:mobile/core/widgets/feedback_dialog.dart';
import 'package:flutter/material.dart';
import 'package:mobile/core/l10n/app_localizations.dart';
import '../../../../core/auth/auth_session.dart';
import '../../../../core/data/conversation_repository.dart';
import '../../../../core/data/notification_repository.dart';
import '../../../../core/models/danasea_models.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';
import '../../../../core/utils/display_code.dart';
import '../../../chat/presentation/screens/conversations_screen.dart';
import '../../../chat/presentation/screens/vendor_chat_screen.dart';
import '../../../orders/presentation/screens/order_detail_screen.dart';
import '../../../refund_dispute/presentation/screens/refund_tracking_screen.dart';

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  final NotificationRepository _repository = NotificationRepository.instance;

  List<NotificationModel> _notifications = const [];
  bool _isLoading = true;
  bool _isMarkingAll = false;
  final Set<String> _markingIds = <String>{};
  String? _errorMessage;

  @override
  void initState() {
    super.initState();
    _loadNotifications();
  }

  Future<void> _loadNotifications() async {
    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });
    try {
      final results = await Future.wait([
        _repository.listNotifications(page: 0, size: 50),
        _repository.fetchUnreadCount(),
      ]);
      if (!mounted) return;
      setState(() {
        _notifications = results[0] as List<NotificationModel>;
        _isLoading = false;
      });
    } on AuthFailure catch (e) {
      if (!mounted) return;
      setState(() {
        _errorMessage = e.message;
        _isLoading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _errorMessage = 'Không thể tải danh sách thông báo.';
        _isLoading = false;
      });
    }
  }

  Future<void> _markAsRead(NotificationModel notif) async {
    if (notif.isRead || _markingIds.contains(notif.id)) return;
    setState(() => _markingIds.add(notif.id));
    try {
      final updated = await _repository.markAsRead(notif.id);
      if (!mounted) return;
      setState(() {
        _notifications =
            _notifications
                .map((item) => item.id == notif.id ? updated : item)
                .toList();
      });
    } on AuthFailure catch (e) {
      if (mounted) {
        FeedbackDialog.error.show(context, e.message);
      }
    } catch (_) {
      if (mounted) {
        FeedbackDialog.error.show(context, 'Không thể cập nhật trạng thái thông báo.');
      }
    } finally {
      if (mounted) {
        setState(() => _markingIds.remove(notif.id));
      }
    }
  }

  Future<void> _markAllAsRead() async {
    if (_isMarkingAll) return;
    setState(() => _isMarkingAll = true);
    try {
      final count = await _repository.markAllAsRead();
      if (!mounted) return;
      setState(() {
        _notifications =
            _notifications
                .map(
                  (n) => NotificationModel(
                    id: n.id,
                    userId: n.userId,
                    type: n.type,
                    title: n.title,
                    body: n.body,
                    relatedEntityType: n.relatedEntityType,
                    relatedEntityId: n.relatedEntityId,
                    isRead: true,
                    createdAt: n.createdAt,
                  ),
                )
                .toList();
      });
      FeedbackDialog.success.show(context, '${tr(context, 'Đã đánh dấu đọc tất cả thông báo')} ($count)');
    } on AuthFailure catch (e) {
      if (mounted) {
        FeedbackDialog.error.show(context, e.message);
      }
    } catch (_) {
      if (mounted) {
        FeedbackDialog.error.show(context, 'Không thể đánh dấu đọc tất cả thông báo.');
      }
    } finally {
      if (mounted) setState(() => _isMarkingAll = false);
    }
  }

  String _formatTimestamp(DateTime dt) {
    final local = dt.toLocal();
    return '${local.day.toString().padLeft(2, '0')}/${local.month.toString().padLeft(2, '0')}/${local.year} ${local.hour.toString().padLeft(2, '0')}:${local.minute.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final hasUnread = _notifications.any((n) => !n.isRead);

    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded, color: AppColors.tertiary),
          onPressed: () => Navigator.pop(context),
        ),
        title: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            LocalizedText(
              'Thông báo',
              style: AppTypography.headlineSm(color: AppColors.onSurface),
            ),
            if (_repository.unreadCount > 0) ...[
              const SizedBox(width: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                decoration: BoxDecoration(
                  color: AppColors.primary,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  '${_repository.unreadCount}',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 11,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
            ],
          ],
        ),
        centerTitle: true,
        actions: [
          if (hasUnread)
            IconButton(
              tooltip: tr(context, 'Đánh dấu đã đọc tất cả'),
              icon:
                  _isMarkingAll
                      ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                      : const Icon(
                        Icons.done_all_rounded,
                        color: AppColors.secondary,
                      ),
              onPressed: _isMarkingAll ? null : _markAllAsRead,
            ),
          IconButton(
            icon: const Icon(Icons.refresh_rounded, color: AppColors.tertiary),
            onPressed: _isLoading ? null : _loadNotifications,
          ),
        ],
      ),
      body:
          _isLoading
              ? const Center(child: CircularProgressIndicator())
              : _errorMessage != null
              ? Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Icon(
                        Icons.error_rounded,
                        size: 24,
                        color: AppColors.error,
                      ),
                      const SizedBox(height: 12),
                      LocalizedText(
                        _errorMessage!,
                        textAlign: TextAlign.center,
                        style: AppTypography.bodyMd(
                          color: AppColors.onSurfaceVariant,
                        ),
                      ),
                      const SizedBox(height: 16),
                      ElevatedButton.icon(
                        onPressed: _loadNotifications,
                        icon: const Icon(Icons.refresh_rounded, size: 22),
                        label: const LocalizedText('Thử lại'),
                      ),
                    ],
                  ),
                ),
              )
              : _notifications.isEmpty
              ? Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Icon(
                        Icons.notifications_rounded,
                        size: 24,
                        color: AppColors.secondary,
                      ),
                      const SizedBox(height: 12),
                      LocalizedText(
                        'Bạn chưa có thông báo nào.',
                        style: AppTypography.bodyMd(
                          color: AppColors.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
              )
              : RefreshIndicator(
                onRefresh: _loadNotifications,
                child: ListView.separated(
                  padding: const EdgeInsets.all(AppShapes.gutterMobile),
                  itemCount: _notifications.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 12),
                  itemBuilder: (context, index) {
                    final notif = _notifications[index];
                    return _buildNotificationCard(context, notif);
                  },
                ),
              ),
    );
  }

  Future<void> _openConversationNotification(NotificationModel notif) async {
    if (!notif.isRead) {
      await _markAsRead(notif);
    }
    if (!mounted) return;
    final targetConvId = notif.relatedEntityId?.trim();
    ConversationModel? matched;
    if (targetConvId != null && targetConvId.isNotEmpty) {
      try {
        final convs = await ConversationRepository.instance.listConversations(page: 0, size: 50);
        matched = convs.where((c) => c.id == targetConvId).firstOrNull;
      } catch (_) {}
    }
    if (!mounted) return;
    if (matched != null) {
      await Navigator.push(
        context,
        MaterialPageRoute(builder: (_) => VendorChatScreen(conversation: matched!)),
      );
    } else {
      await Navigator.push(
        context,
        MaterialPageRoute(builder: (_) => const ConversationsScreen()),
      );
    }
    if (mounted) {
      await _loadNotifications();
    }
  }

  Widget _buildNotificationCard(BuildContext context, NotificationModel notif) {
    final upperType = notif.type.toUpperCase();
    final isChatType =
        upperType == 'NEW_CHAT_MESSAGE' ||
        (notif.relatedEntityType ?? '').toUpperCase() == 'CONVERSATION';
    final isOrderType =
        upperType.contains('ORDER') ||
        upperType.contains('PAYMENT') ||
        upperType.contains('BOOKING') ||
        (notif.relatedEntityType ?? '').toLowerCase().contains('order');
    final isWeatherType =
        upperType.contains('WEATHER') || upperType.contains('DISRUPTION');
    final isRefundType =
        upperType.contains('REFUND') ||
        (notif.relatedEntityType ?? '').toLowerCase().contains('refund');

    final (icon, iconColor) = switch (upperType) {
      _ when isChatType => (Icons.chat_bubble_rounded, AppColors.secondary),
      'WEATHER_WARNING' || 'WEATHER_ALERT' =>
        (Icons.warning_rounded, AppColors.iconWarning),
      _ when isWeatherType => (Icons.cloud_rounded, AppColors.secondary),
      _ when isRefundType => (Icons.account_balance_wallet_rounded, AppColors.secondary),
      _ when upperType.contains('DISPUTE') =>
        (Icons.feedback_rounded, AppColors.secondary),
      _ when isOrderType => (Icons.shopping_bag_rounded, AppColors.secondary),
      'SYSTEM' => (Icons.info_rounded, AppColors.tertiary),
      _ => (Icons.notifications_rounded, AppColors.tertiary),
    };

    final String? shortEntityCode;
    if (notif.relatedEntityId != null && notif.relatedEntityId!.isNotEmpty) {
      final typeUpper = (notif.relatedEntityType ?? '').toUpperCase();
      if (typeUpper == 'CONVERSATION') {
        shortEntityCode = null;
      } else {
        final prefix = switch (typeUpper) {
          'SUB_ORDER' || 'SUBORDER' => DisplayCodePrefix.subOrder,
          'DISPUTE' => DisplayCodePrefix.dispute,
          'REFUND' => DisplayCodePrefix.refund,
          'SERVICE' => DisplayCodePrefix.service,
          'PAYMENT' => DisplayCodePrefix.payment,
          'ITINERARY' => DisplayCodePrefix.itinerary,
          _ => DisplayCodePrefix.order,
        };
        shortEntityCode = formatDisplayCode(notif.relatedEntityId!, prefix: prefix);
      }
    } else {
      shortEntityCode = null;
    }

    return InkWell(
      onTap: isChatType ? () => _openConversationNotification(notif) : () => _markAsRead(notif),
      borderRadius: AppShapes.radiusDefault,
      child: Container(
        padding: const EdgeInsets.all(AppShapes.spaceSm),
        decoration: BoxDecoration(
          color: AppColors.surfaceContainerLowest,
          borderRadius: AppShapes.radiusDefault,
          boxShadow: AppShapes.shadowLevel1,
          border: Border.all(
            color:
                notif.isRead
                    ? AppColors.borderSubtle
                    : AppColors.primary.withValues(alpha: 0.4),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(icon, size: 22, color: iconColor),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: LocalizedText(
                              notif.title,
                              style: AppTypography.labelLg(
                                color: AppColors.onSurface,
                                fontWeight:
                                    notif.isRead
                                        ? FontWeight.w500
                                        : FontWeight.w700,
                              ),
                            ),
                          ),
                          if (!notif.isRead)
                            Container(
                              width: 8,
                              height: 8,
                              decoration: const BoxDecoration(
                                color: AppColors.primary,
                                shape: BoxShape.circle,
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 2),
                      Text(
                        _formatTimestamp(notif.createdAt),
                        style: AppTypography.bodySm(
                          color: AppColors.outline,
                        ).copyWith(fontSize: 10),
                      ),
                      const SizedBox(height: 6),
                      LocalizedText(
                        notif.body,
                        style: AppTypography.bodySm(
                          color: AppColors.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (isChatType) ...[
              const SizedBox(height: 10),
              InkWell(
                onTap: () => _openConversationNotification(notif),
                borderRadius: BorderRadius.circular(10),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.secondary.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Row(
                          children: [
                            const Icon(
                              Icons.chat_bubble_rounded,
                              size: 20,
                              color: AppColors.secondary,
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: LocalizedText(
                                'Mở cuộc trò chuyện',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: AppTypography.labelSm(
                                  color: AppColors.secondary,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 4),
                      const Icon(
                        Icons.chevron_right_rounded,
                        size: 22,
                        color: AppColors.tertiary,
                      ),
                    ],
                  ),
                ),
              ),
            ],
            if (isOrderType &&
                notif.relatedEntityId != null &&
                notif.relatedEntityId!.isNotEmpty) ...[
              const SizedBox(height: 10),
              InkWell(
                onTap: () async {
                  if (!notif.isRead) {
                    await _markAsRead(notif);
                  }
                  if (!context.mounted) return;
                  Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder:
                          (_) => OrderDetailScreen(
                            orderId: notif.relatedEntityId!,
                          ),
                    ),
                  );
                },
                borderRadius: BorderRadius.circular(10),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.primaryContainer.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Row(
                          children: [
                            const Icon(
                              Icons.qr_code_2_rounded,
                              size: 22,
                              color: AppColors.secondary,
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                '${tr(context, 'Xem đơn hàng')} #$shortEntityCode',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: AppTypography.labelSm(
                                  color: AppColors.primary,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 4),
                      const Icon(
                        Icons.chevron_right_rounded,
                        size: 22,
                        color: AppColors.tertiary,
                      ),
                    ],
                  ),
                ),
              ),
            ],
            if (isRefundType) ...[
              const SizedBox(height: 10),
              InkWell(
                onTap: () async {
                  if (!notif.isRead) {
                    await _markAsRead(notif);
                  }
                  if (!context.mounted) return;
                  Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder:
                          (_) => RefundTrackingScreen(
                            orderId: notif.relatedEntityId,
                          ),
                    ),
                  );
                },
                borderRadius: BorderRadius.circular(10),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.secondary.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Row(
                          children: [
                            const Icon(
                              Icons.account_balance_wallet_rounded,
                              size: 22,
                              color: AppColors.secondary,
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: LocalizedText(
                                'Xem chi tiết hoàn tiền',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: AppTypography.labelSm(
                                  color: AppColors.secondary,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 4),
                      const Icon(
                        Icons.chevron_right_rounded,
                        size: 22,
                        color: AppColors.tertiary,
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
