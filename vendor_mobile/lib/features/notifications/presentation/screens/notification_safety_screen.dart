import 'package:vendor_mobile/core/widgets/app_dialog.dart';
import '../../../chat/presentation/screens/chat_conversation_screen.dart';
import '../../../chat/presentation/screens/chat_list_screen.dart';
import '../../../slots/presentation/screens/slot_calendar_screen.dart';
import 'package:vendor_mobile/core/widgets/feedback_dialog.dart';
import 'package:vendor_mobile/core/l10n/app_localizations.dart';
import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/data/vendor_store.dart';
import '../../../../core/data/vendor_repositories.dart';
import '../../../../core/models/vendor_models.dart';

class NotificationSafetyScreen extends StatefulWidget {
  final Function(int)? onNavigateTab;

  const NotificationSafetyScreen({super.key, this.onNavigateTab});

  @override
  State<NotificationSafetyScreen> createState() => _NotificationSafetyScreenState();
}

class _NotificationSafetyScreenState extends State<NotificationSafetyScreen> {
  final _db = VendorStore.instance;
  final _notifRepo = VendorNotificationRepository();
  String _selectedFilter = 'all'; // all, sea_safety, order, system
  AdvanceSafetyCheckModel? _advanceSafety;
  ServiceSlotModel? _evaluatedSlot;
  bool _loadingWeather = false;

  ServiceSlotModel? _upcomingSlot() {
    final now = DateTime.now();
    final upcoming = <(DateTime, ServiceSlotModel)>[];
    for (final slot in _db.slots) {
      if (slot.status != SlotStatus.open || slot.slotId.isEmpty ||
          !_db.services.any((s) => s.serviceId == slot.serviceId)) continue;
      final date = slot.date.toIso8601String().split('T').first;
      final start = DateTime.tryParse('${date}T${slot.startTime}+07:00');
      if (start != null && start.isAfter(now)) upcoming.add((start, slot));
    }
    upcoming.sort((a, b) => a.$1.compareTo(b.$1));
    return upcoming.firstOrNull?.$2;
  }
  bool _markingRead = false;

  Future<void> _markRead([String? id]) async {
    if (_markingRead) return;
    setState(() => _markingRead = true);
    try {
      await _notifRepo.markRead(notificationId: id);
      if (mounted && id == null) {
        FeedbackDialog.success.show(context, 'Đã đánh dấu tất cả đã đọc');
      }
    } catch (_) {
      if (mounted) FeedbackDialog.error.show(context, 'Không thể cập nhật thông báo.');
    } finally {
      if (mounted) setState(() => _markingRead = false);
    }
  }
  bool _weatherLoaded = false;

  @override
  void initState() {
    super.initState();
    _db.addListener(_onDbChanged);
    _refreshLiveMarineSafety();
    _notifRepo.getNotifications().catchError((_) => _db.notifications);
  }

  Future<void> _refreshLiveMarineSafety() async {
    if (_loadingWeather) return;
    setState(() => _loadingWeather = true);
    try {
      final firstSlot = _upcomingSlot();
      final firstService = _db.services.where((s) => s.serviceId == firstSlot?.serviceId).firstOrNull;
      final firstCategory = _db.categories.where((c) => c.id == firstService?.categoryId).firstOrNull;
      final results = await Future.wait([
        _notifRepo.getWeatherInfo(
          lat: firstService?.latitude,
          lng: firstService?.longitude,
        ),
        if (firstSlot != null) _notifRepo.checkAdvanceSafety(
          slotId: firstSlot.slotId,
          categoryId: firstService?.categoryId ?? firstCategory?.id,
          categorySlug: firstCategory?.slug,
          latitude: firstService?.latitude,
          longitude: firstService?.longitude,
          bookingDate: firstSlot.date,
          startTime: firstSlot.startTime,
          endTime: firstSlot.endTime,
        ),
      ]);
      if (mounted) {
        setState(() {
          _evaluatedSlot = firstSlot;
          _advanceSafety = firstSlot == null ? null : results[1] as AdvanceSafetyCheckModel;
          _weatherLoaded = true;
          _loadingWeather = false;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _loadingWeather = false;
          _weatherLoaded = false;
          _evaluatedSlot = null;
          _advanceSafety = null;
        });
      }
    }
  }

  @override
  void dispose() {
    _db.removeListener(_onDbChanged);
    super.dispose();
  }

  void _onDbChanged() {
    if (mounted) setState(() {});
  }

  String _formatTime(String t) {
    if (t.isEmpty) return '';
    final parts = t.split(':');
    if (parts.length >= 2) return '${parts[0]}:${parts[1]}';
    return t;
  }

  @override
  Widget build(BuildContext context) {
    final weather = _db.weather;
    final notifications = _db.notifications.where((n) {
      final upper = n.type.toUpperCase();
      if (_selectedFilter == 'all') return true;
      if (_selectedFilter == 'sea_safety') {
        return upper.contains('WEATHER') || upper == 'AUTO_CANCELLED_FOR_SAFETY';
      }
      if (_selectedFilter == 'order') {
        return upper == 'NEW_ORDER' ||
            upper == 'NEW_BOOKING_ORDER' ||
            upper == 'DISPUTE' ||
            upper == 'NEW_CHAT_MESSAGE' ||
            (n.relatedEntityType ?? '').toUpperCase() == 'CONVERSATION';
      }
      if (_selectedFilter == 'system') {
        return upper == 'SYSTEM' || upper == 'SYSTEM_ALERT';
      }
      return true;
    }).toList();

    final hasWeather = _weatherLoaded && weather.id.isNotEmpty && weather.expiresAt.isAfter(DateTime.now());
    final canRun = hasWeather && !_loadingWeather &&
        _advanceSafety?.canBook == true &&
        weather.windSpeedKmh <= 25 && weather.waveHeightM <= 1.2;
    final isSeaWeatherRisky = !canRun && !_loadingWeather;
    final targetSlot = _db.slots.where((s) => s.slotId == _evaluatedSlot?.slotId &&
        s.serviceId == _evaluatedSlot?.serviceId && s.date == _evaluatedSlot?.date &&
        s.startTime == _evaluatedSlot?.startTime && s.endTime == _evaluatedSlot?.endTime).firstOrNull;
    final targetService = _db.services.where((s) => s.serviceId == targetSlot?.serviceId).firstOrNull;

    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        scrolledUnderElevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded, color: AppColors.tertiary),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
        title: const LocalizedText(
          'Cảnh báo & An toàn biển',
          style: TextStyle(
            fontSize: 17,
            fontWeight: FontWeight.bold,
            color: AppColors.navyAnchor,
          ),
        ),
        actions: [
          IconButton(
            icon: _loadingWeather
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.secondary),
                  )
                : const Icon(Icons.refresh_rounded, color: AppColors.tertiary),
            tooltip: 'Làm mới thời tiết',
            onPressed: _loadingWeather ? null : _refreshLiveMarineSafety,
          ),
          IconButton(
            icon: const Icon(Icons.done_all_rounded, color: AppColors.secondary),
            tooltip: tr(context, 'Đánh dấu tất cả đã đọc'),
            onPressed: _markingRead ? null : () => _markRead(),
          ),
        ],
      ),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () async {
            await Future.wait([
              _refreshLiveMarineSafety(),
              _notifRepo.getNotifications().catchError((_) => _db.notifications),
            ]);
          },
          child: SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.symmetric(horizontal: 16.0, vertical: 8.0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  decoration: BoxDecoration(
                    color: AppColors.surfaceContainerLowest,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: AppColors.borderSubtle),
                  ),
                  child: Column(
                    children: [
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 14),
                        child: Row(
                          children: [
                            Icon(
                              hasWeather ? Icons.sensors_rounded : Icons.sensors_off_rounded,
                              color: AppColors.tertiary,
                              size: 22,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                !hasWeather
                                    ? 'Chưa có số liệu quan trắc hiện tại'
                                    : 'Trạm quan trắc ${weather.locationKey.isNotEmpty ? weather.locationKey : "Đà Nẵng"} • Cập nhật ${weather.fetchedAt.hour.toString().padLeft(2, '0')}:${weather.fetchedAt.minute.toString().padLeft(2, '0')}',
                                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: AppColors.tertiary),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const Divider(height: 26, color: AppColors.borderSubtle),
                      IntrinsicHeight(
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            _metric(
                              icon: Icons.waves_rounded,
                              label: 'Chiều cao sóng',
                              value: !hasWeather ? '—' : '${weather.waveHeightM.toStringAsFixed(1)} m',
                              status: !hasWeather ? 'Chưa rõ' : weather.waveHeightM <= 1.2 ? 'Sóng êm' : (weather.waveHeightM <= 2.0 ? 'Sóng vừa' : 'Sóng lớn'),
                              warning: hasWeather && weather.waveHeightM > 1.2,
                            ),
                            const VerticalDivider(width: 1, color: AppColors.borderSubtle),
                            _metric(
                              icon: Icons.air_rounded,
                              label: 'Tốc độ gió',
                              value: !hasWeather ? '—' : '${weather.windSpeedKmh.toStringAsFixed(0)} km/h',
                              status: !hasWeather ? 'Chưa rõ' : weather.windSpeedKmh <= 25 ? 'Gió nhẹ' : 'Gió giật',
                              warning: hasWeather && weather.windSpeedKmh > 25,
                            ),
                            const VerticalDivider(width: 1, color: AppColors.borderSubtle),
                            _metric(
                              icon: canRun ? Icons.check_circle_rounded : Icons.warning_rounded,
                              label: 'Khuyến nghị',
                              value: canRun ? 'An toàn' : 'Cảnh giác',
                              status: canRun ? 'Cho chạy' : 'Hạn chế',
                              warning: !canRun,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                if (isSeaWeatherRisky && targetSlot != null && targetService != null) ...[
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFFF7ED),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Padding(
                                padding: const EdgeInsets.all(6),
                                child: const Icon(Icons.warning_rounded, size: 22, color: AppColors.iconWarning),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Text(
                                      'Cảnh báo thời tiết ca chạy',
                                      style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF9A3412)),
                                    ),
                                    Text(
                                      '${targetService.name} • ${targetSlot.date.day}/${targetSlot.date.month} • ${_formatTime(targetSlot.startTime)} - ${_formatTime(targetSlot.endTime)}',
                                      style: const TextStyle(fontSize: 12, color: Color(0xFFC2410C)),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          Text(
                            !hasWeather
                                ? 'Chưa có số liệu gió và sóng hiện tại. Vui lòng kiểm tra lại trước khi chạy.'
                                : _advanceSafety?.summaryMessage.isNotEmpty == true
                                    ? _advanceSafety!.summaryMessage
                                    : 'Cần kiểm tra lại điều kiện an toàn của ca trước khi chạy.',
                            style: const TextStyle(fontSize: 12, color: Color(0xFF7C2D12), height: 1.35),
                          ),
                          const SizedBox(height: 12),
                          Row(
                            children: [
                              Expanded(
                                child: ElevatedButton(
                                  onPressed: targetSlot.status != SlotStatus.open ? null : () async {
                                    try {
                                      final confirmed = await showDialog<bool>(
                                        context: context,
                                        builder: (ctx) => AppAlertDialog(
                                          title: const Text('Xác nhận tạm khóa ca'),
                                          content: Text('${targetService.name} • ${targetSlot.date.day}/${targetSlot.date.month} • ${targetSlot.startTime} – ${targetSlot.endTime}'),
                                          actions: [
                                            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Hủy')),
                                            TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Tạm khóa')),
                                          ],
                                        ),
                                      );
                                      if (confirmed != true || !mounted) return;
                                      if (!_db.slots.contains(targetSlot) || targetSlot.status != SlotStatus.open ||
                                          _upcomingSlot()?.slotId != targetSlot.slotId ||
                                          _evaluatedSlot?.slotId != targetSlot.slotId) {
                                        FeedbackDialog.warning.show(context, 'Ca đã thay đổi. Vui lòng tải lại.');
                                        return;
                                      }
                                      await VendorSlotRepository().toggleBlockSlot(targetSlot.slotId, true);
                                    } catch (_) {
                                      if (mounted) FeedbackDialog.error.show(context, 'Không thể cập nhật trạng thái ca.');
                                      return;
                                    }
                                    if (!mounted) return;
                                    FeedbackDialog.success.show(context, 'Đã cập nhật trạng thái slot ${_formatTime(targetSlot.startTime)}');
                                  },
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: const Color(0xFF9A3412),
                                    foregroundColor: Colors.white,
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                                    elevation: 0,
                                    padding: const EdgeInsets.symmetric(vertical: 10),
                                  ),
                                  child: Text(
                                    targetSlot.isBlocked ? 'Đã tạm khóa' : 'Tạm khóa ca này',
                                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: OutlinedButton(
                                  onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                                    builder: (_) => SlotCalendarScreen(
                                      initialServiceId: targetSlot.serviceId,
                                      initialDate: targetSlot.date,
                                    ),
                                  )),
                                  style: OutlinedButton.styleFrom(
                                    side: const BorderSide(color: Color(0xFF9A3412)),
                                    foregroundColor: const Color(0xFF9A3412),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                                    padding: const EdgeInsets.symmetric(vertical: 10),
                                  ),
                                  child: const Text('Xem lịch ca chạy', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                  ],

                LayoutBuilder(
                  builder: (context, constraints) => SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: ConstrainedBox(
                      constraints: BoxConstraints(minWidth: constraints.maxWidth),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          _filterTab('all', 'Tất cả'),
                          _filterTab('sea_safety', 'An toàn biển'),
                          _filterTab('order', 'Đơn hàng mới'),
                          _filterTab('system', 'Hệ thống'),
                        ],
                      ),
                    ),
                  ),
                ),
                const Divider(height: 1, color: AppColors.borderSubtle),
                if (notifications.isEmpty)
                  const SizedBox(
                    width: double.infinity,
                    height: 144,
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.notifications_off_rounded, size: 24, color: AppColors.tertiary),
                        SizedBox(height: 10),
                        Text(
                          'Chưa có thông báo nào trong mục này',
                          style: TextStyle(fontSize: 13, color: AppColors.tertiary),
                        ),
                      ],
                    ),
                  )
                else
                  ListView.separated(
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    itemCount: notifications.length,
                    separatorBuilder: (_, _) => const Divider(height: 1, indent: 34, color: AppColors.borderSubtle),
                    itemBuilder: (context, index) {
                      final notif = notifications[index];
                      return _buildNotificationItem(notif);
                    },
                  ),
                const SizedBox(height: 24),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _filterTab(String key, String label) {
    final active = _selectedFilter == key;
    return Semantics(
      selected: active,
      button: true,
      child: InkWell(
        onTap: () => setState(() => _selectedFilter = key),
        child: Container(
          constraints: const BoxConstraints(minHeight: 48),
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 10),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            border: Border(
              bottom: BorderSide(width: 2, color: active ? AppColors.secondary : Colors.transparent),
            ),
          ),
          child: LocalizedText(
            label,
            style: TextStyle(
              fontSize: 13,
              fontWeight: active ? FontWeight.w700 : FontWeight.w500,
              color: active ? AppColors.secondary : AppColors.tertiary,
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _openChatNotification(NotificationModel notif) async {
    if (!notif.isRead) {
      await _markRead(notif.notificationId);
    }
    if (!mounted) return;
    final convId = notif.relatedEntityId?.trim();
    if (convId != null && convId.isNotEmpty) {
      if (_db.conversations.isEmpty) {
        try {
          await VendorChatRepository().getConversations();
        } catch (_) {}
      }
      if (!mounted) return;
      final matched = _db.conversations.where((c) => c.id == convId).firstOrNull;
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => ChatConversationScreen(
            conversationId: convId,
            customerName: matched?.customerName ?? 'Khách hàng',
            subOrderCode: matched?.subOrderCode ?? '',
            subOrderId: matched?.subOrderId,
          ),
        ),
      );
    } else {
      await Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => const ChatListScreen()),
      );
    }
    if (!mounted) return;
    await Future.wait([
      _notifRepo.getNotifications().catchError((_) => _db.notifications),
      VendorChatRepository().getConversations().catchError((_) => _db.conversations),
    ]);
  }

  Widget _buildNotificationItem(NotificationModel notif) {
    final upperType = notif.type.toUpperCase();
    final isChat = upperType == 'NEW_CHAT_MESSAGE' ||
        (notif.relatedEntityType ?? '').toUpperCase() == 'CONVERSATION';
    final (icon, iconColor) = switch (upperType) {
      _ when isChat => (Icons.chat_bubble_rounded, AppColors.secondary),
      'WEATHER_WARNING' || 'WEATHER_ALERT' || 'WEATHER_EARLY_WARNING' || 'AUTO_CANCELLED_FOR_SAFETY' =>
        (Icons.warning_rounded, AppColors.iconWarning),
      'NEW_ORDER' || 'NEW_BOOKING_ORDER' => (Icons.shopping_bag_rounded, AppColors.secondary),
      'DISPUTE' => (Icons.feedback_rounded, AppColors.secondary),
      'REFUND_STATUS' => (Icons.account_balance_wallet_rounded, AppColors.secondary),
      'SYSTEM' || 'SYSTEM_ALERT' => (Icons.info_rounded, AppColors.tertiary),
      _ => (Icons.notifications_rounded, AppColors.tertiary),
    };

    return InkWell(
      onTap: isChat
          ? () => _openChatNotification(notif)
          : (notif.isRead ? null : () => _markRead(notif.notificationId)),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 16),
        child: Row(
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
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: notif.isRead ? FontWeight.w500 : FontWeight.bold,
                            color: AppColors.onSurface,
                          ),
                        ),
                      ),
                      if (!notif.isRead)
                        const Padding(
                          padding: EdgeInsets.only(left: 8),
                          child: Icon(Icons.circle_rounded, size: 7, color: AppColors.secondary),
                        ),
                      const SizedBox(width: 8),
                      LocalizedText(
                        '${notif.createdAt.hour.toString().padLeft(2, '0')}:${notif.createdAt.minute.toString().padLeft(2, '0')}',
                        style: const TextStyle(fontSize: 12, color: AppColors.tertiary),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  LocalizedText(notif.content, style: const TextStyle(fontSize: 13, height: 1.45, color: AppColors.tertiary)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _metric({
    required IconData icon,
    required String label,
    required String value,
    required String status,
    required bool warning,
  }) {
    final color = warning ? const Color(0xFF9A3412) : AppColors.tertiary;
    return Expanded(
      child: Column(
        children: [
          Icon(icon, size: 22, color: warning ? AppColors.iconWarning : AppColors.tertiary),
          const SizedBox(height: 5),
          Text(label, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12, color: AppColors.tertiary)),
          const SizedBox(height: 4),
          Text(value, textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: AppColors.navyAnchor)),
          const SizedBox(height: 2),
          Text(status, textAlign: TextAlign.center, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: color)),
        ],
      ),
    );
  }
}
