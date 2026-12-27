import 'dart:async';
import 'package:flutter/material.dart';
import '../../../../core/auth/auth_session.dart';
import '../../../../core/data/assistant_repository.dart';
import '../../../../core/data/order_repository.dart';
import '../../../../core/data/booking_repository.dart';
import '../../../checkout/presentation/screens/checkout_screen.dart';

String? confirmationTarget(Map raw) {
  final actions = raw['actions'];
  if (actions is! List || raw['status'] == 'out_of_stock') return null;
  for (final action in actions.whereType<Map>()) {
    if (action['type'] != 'CONFIRM_BOOKING') continue;
    final params = action['parameters'];
    final facts = raw['facts'];
    final id =
        (params is Map ? params['cardId'] : null) ??
        (facts is Map ? facts['cardId'] : null);
    if (id is String && id.trim().isNotEmpty) return id.trim();
  }
  return null;
}

int? remainingHoldSeconds(Map outcome, DateTime now) {
  final end = DateTime.tryParse(outcome['holdExpiresAt']?.toString() ?? '');
  if (end == null) return null;
  return (end.difference(now).inMilliseconds / 1000).ceil().clamp(
    0,
    2147483647,
  );
}

class AssistantHoldCard extends StatefulWidget {
  const AssistantHoldCard({
    super.key,
    required this.raw,
    required this.conversationId,
    required this.onLogin,
  });
  final Map<String, dynamic> raw;
  final String conversationId;
  final VoidCallback onLogin;
  @override
  State<AssistantHoldCard> createState() => _AssistantHoldCardState();
}

class _AssistantHoldCardState extends State<AssistantHoldCard> {
  bool busy = false;
  bool statusUnavailable = false;
  String get bookingState =>
      outcome['bookingStatus']?.toString().toUpperCase() ?? 'HOLD';
  bool get ended => const {
    'CONFIRMED',
    'CANCELLED',
    'REJECTED',
    'EXPIRED',
  }.contains(bookingState);
  String get bookingId => outcome['bookingId']?.toString() ?? '';
  bool get validBooking => RegExp(
    r'^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$',
  ).hasMatch(bookingId);

  Future<void> _loadStatus() async {
    final booking = await BookingRepository().detail(bookingId);
    if (!mounted) return;
    widget.raw['confirmationOutcome'] = {
      ...outcome,
      'bookingStatus': booking.status,
      if (booking.expiresAt != null)
        'holdExpiresAt': booking.expiresAt!.toIso8601String(),
    };
    statusUnavailable = false;
    _refreshTimer();
  }

  Future<void> _refreshStatus() async {
    if (busy || ended || !validBooking || AuthSession.instance.profile == null) {
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await _loadStatus();
    } catch (_) {
      statusUnavailable = true;
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Timer? timer;
  String? error;
  Map get outcome => widget.raw['confirmationOutcome'] is Map
      ? widget.raw['confirmationOutcome']
      : const {};
  int? get seconds => remainingHoldSeconds(outcome, DateTime.now());
  bool get en => Localizations.localeOf(context).languageCode == 'en';

  @override
  void initState() {
    super.initState();
    _refreshTimer();
    if (outcome['status'] == 'success') unawaited(_refreshStatus());
  }

  void _refreshTimer() {
    timer?.cancel();
    if (!ended && (seconds ?? 0) > 0) {
      timer = Timer.periodic(const Duration(seconds: 1), (t) {
        if ((seconds ?? 0) == 0) t.cancel();
        setState(() {});
      });
    }
  }

  @override
  void dispose() {
    timer?.cancel();
    super.dispose();
  }

  Future<void> _submit(String id, {bool checkout = false}) async {
    if (busy) return;
    if (AuthSession.instance.profile == null) {
      widget.onLogin();
      return;
    }
    if (checkout && (ended || (seconds ?? 0) <= 0)) {
      setState(() {});
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      if (checkout) {
        await _loadStatus();
        if (!mounted || ended || (seconds ?? 0) <= 0 || bookingState != 'HOLD') {
          return;
        }
        final order = await OrderRepository().createOrder(
          bookingId: id,
          idempotencyKey: 'ai-order-$id',
        );
        if (!mounted) return;
        await Navigator.push(
          context,
          MaterialPageRoute(builder: (_) => CheckoutScreen(masterOrder: order)),
        );
        if (mounted) await _loadStatus();
      } else {
        final result = await AssistantRepository.instance
            .confirmConversationCard(
              conversationId: widget.conversationId,
              cardId: id,
            );
        if (result['status'] == null) throw const FormatException();
        widget.raw['confirmationOutcome'] = result;
        if (mounted) _refreshTimer();
      }
    } catch (e) {
      if (mounted) {
        error = e is AuthFailure
            ? e.message
            : (en
                  ? 'Check your orders before trying again.'
                  : 'Hãy kiểm tra đơn hàng trước khi thử lại.');
      }
    } finally {
      if (mounted) {
        setState(() {
          busy = false;
        });
      }
    }
  }

  String? _weatherLabel(Map facts) {
    final tier = facts['weatherForecastTier']?.toString();
    final assessment = facts['weatherAssessment'] is Map
        ? facts['weatherAssessment'] as Map
        : const {};
    final status = assessment['status']?.toString().toUpperCase();
    final alertLevel = assessment['alertLevel']?.toString().toUpperCase();
    final provisional =
        assessment['provisional'] == true ||
        tier == 'PROVISIONAL_9_TO_16_DAYS' ||
        status == 'PROVISIONAL';
    if (status == 'UNSAFE' || alertLevel == 'RED') {
      return en ? 'RED alert (unsafe)' : 'Cảnh báo ĐỎ (không an toàn)';
    }
    if (status == 'WAITING_FOR_FORECAST' ||
        tier == 'WAITING_FOR_FORECAST_BEYOND_16_DAYS') {
      return en
          ? 'Forecast pending (>16 days — monitored at T-24h & T-2h)'
          : 'Chưa có dự báo (>16 ngày — giám sát T-24h & T-2h)';
    }
    if (status == 'CAUTION' || alertLevel == 'YELLOW') {
      return en ? 'YELLOW (caution)' : 'Vàng (cần lưu ý)';
    }
    if (provisional) {
      return en
          ? 'GREEN (provisional days 9–16)'
          : 'Xanh (dự báo tạm tính ngày 9–16)';
    }
    if (alertLevel == 'GREEN' || status == 'ACCEPTABLE') {
      return en ? 'GREEN (favorable)' : 'Xanh (phù hợp)';
    }
    if (status == 'NOT_REQUIRED') {
      return en
          ? 'Marine check not required'
          : 'Không yêu cầu đánh giá biển';
    }
    if (status != null && status.isNotEmpty) {
      return en
          ? 'Unverified — recheck before departure'
          : 'Chưa xác minh — kiểm tra lại trước giờ đi';
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final raw = widget.raw;
    final facts = raw['facts'] is Map ? raw['facts'] as Map : const {};
    final rawItems = facts['items'] is List
        ? (facts['items'] as List).whereType<Map>().toList()
        : const <Map>[];
    final isMultiItem = rawItems.length > 1;
    final weatherLabel = _weatherLabel(facts);
    final target = confirmationTarget(raw);
    final status = outcome['status'] ?? raw['status'];
    final success = status == 'success';
    final alternative = outcome['newCard'];
    final remaining = seconds;
    final booking = bookingId;
    final valid = validBooking;
    final total = outcome['totalAmount'] ?? facts['partyTotal'];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              isMultiItem
                  ? (en
                      ? 'Booking details (${rawItems.length} services)'
                      : 'Thông tin đặt chỗ (${rawItems.length} dịch vụ)')
                  : (en ? 'Booking details' : 'Thông tin đặt chỗ'),
              style: Theme.of(context).textTheme.titleMedium,
            ),
            if (isMultiItem) ...[
              for (final entry in rawItems.asMap().entries) ...[
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '#${entry.key + 1} · ${entry.value['serviceName'] ?? (en ? 'Service #${entry.key + 1}' : 'Dịch vụ #${entry.key + 1}')}',
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      if (entry.value['optionName'] != null)
                        Text(entry.value['optionName'].toString()),
                      if (entry.value['date'] != null)
                        Text(entry.value['date'].toString().replaceFirst('T', ' ')),
                      if (entry.value['participantsPerPackage'] is List &&
                          (entry.value['participantsPerPackage'] as List).isNotEmpty)
                        Text(
                          '${en ? "Guests per package" : "Khách từng gói"}: ${(entry.value["participantsPerPackage"] as List).join(" + ")}',
                        )
                      else if (entry.value['participants'] != null)
                        Text(
                          '${en ? "Guests" : "Số khách"}: ${entry.value["participants"]}',
                        ),
                      if (entry.value['partyTotal'] != null)
                        Text('${entry.value["partyTotal"]} ₫'),
                      if (_weatherLabel(entry.value) != null)
                        Text(
                          '${en ? "Marine weather" : "Thời tiết biển"}: ${_weatherLabel(entry.value)}',
                        ),
                    ],
                  ),
                ),
                if (entry.key < rawItems.length - 1) const Divider(height: 12),
              ],
              if (total != null)
                Text(
                  '${en ? "Order total" : "Tổng cả đơn"}: $total ₫',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
            ] else ...[
              if (facts['serviceName'] != null)
                Text(
                  facts['serviceName'].toString(),
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              if (facts['optionName'] != null)
                Text(facts['optionName'].toString()),
              if (facts['date'] != null)
                Text(facts['date'].toString().replaceFirst('T', ' ')),
              if (facts['participantsPerPackage'] is List &&
                  (facts['participantsPerPackage'] as List).isNotEmpty)
                Text(
                  '${en ? "Guests per package" : "Khách từng gói"}: ${(facts["participantsPerPackage"] as List).join(" + ")}',
                ),
              if (total != null)
                Text('${en ? "Group total" : "Tổng cả nhóm"}: $total ₫'),
              if (weatherLabel != null)
                Text('${en ? "Marine weather" : "Thời tiết biển"}: $weatherLabel'),
            ],
            if (!ended && status != 'weather_unsafe' && outcome['message'] != null)
              Text(outcome['message'].toString()),
            if (error != null)
              Text(
                error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            if (busy)
              const LinearProgressIndicator()
            else if (success) ...[
              if (valid) Text('#${booking.substring(0, 8).toUpperCase()}'),
              if (bookingState == 'CONFIRMED')
                Text(en ? 'Payment confirmed' : 'Đã thanh toán')
              else if (ended)
                Text(
                  en
                      ? 'Hold cancelled or expired'
                      : 'Giữ chỗ đã hủy hoặc hết hạn',
                )
              else if (statusUnavailable)
                TextButton(
                  onPressed: _refreshStatus,
                  child: Text(
                    en ? 'Check status again' : 'Kiểm tra lại trạng thái',
                  ),
                )
              else if (bookingState != 'HOLD')
                Text(
                  en
                      ? 'Continue payment in Orders.'
                      : 'Tiếp tục thanh toán trong Đơn hàng.',
                )
              else if (remaining == null || !valid)
                Text(
                  en
                      ? 'Check your booking in Orders.'
                      : 'Kiểm tra thông tin giữ chỗ trong Đơn hàng.',
                )
              else if (remaining == 0)
                Text(en ? 'Hold expired' : 'Đã hết thời gian giữ chỗ')
              else ...[
                Text(
                  '${en ? "Time left" : "Còn lại"} ${(remaining ~/ 60).toString().padLeft(2, "0")}:${(remaining % 60).toString().padLeft(2, "0")}',
                ),
                FilledButton(
                  onPressed: () => _submit(booking, checkout: true),
                  child: Text(en ? 'Checkout' : 'Thanh toán'),
                ),
              ],
            ] else if (status == 'out_of_stock')
              Text(en ? 'Sold out' : 'Đã hết chỗ')
            else if (status == 'weather_unsafe')
              Text(
                outcome['message']?.toString() ??
                    (en
                        ? 'Weather alert (RED) — cannot hold.'
                        : 'Cảnh báo thời tiết ĐỎ — chưa thể giữ chỗ.'),
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              )
            else if (status == 'refresh_required')
              Text(
                outcome['message']?.toString() ??
                    (en
                        ? 'Quote changed — ask the assistant for a new confirmation card.'
                        : 'Báo giá đã thay đổi — hãy nhờ trợ lý tạo lại thẻ xác nhận.'),
              )
            else if (status == 'alternative_needed' &&
                alternative is Map &&
                alternative['id'] is String) ...[
              Text(
                en
                    ? 'Offer changed. Review before confirming.'
                    : 'Đề xuất đã đổi. Vui lòng kiểm tra trước khi xác nhận.',
              ),
              if (alternative['date'] != null)
                Text(alternative['date'].toString()),
              if (alternative['items'] is List)
                for (final altItem in (alternative['items'] as List).whereType<Map>())
                  if (altItem['date'] != null)
                    Text(
                      '${altItem['serviceName'] ?? ''}: ${altItem['date'].toString().replaceFirst('T', ' ')}',
                    ),
              if (outcome['newTotalAmount'] != null)
                Text('${outcome["newTotalAmount"]} ₫'),
              FilledButton(
                onPressed: () => _submit(alternative['id']),
                child: Text(en ? 'Confirm new offer' : 'Xác nhận đề xuất mới'),
              ),
            ] else if (target != null &&
                (outcome.isEmpty ||
                    status == 'error' ||
                    status == 'weather_unverified'))
              FilledButton(
                onPressed: () => _submit(target),
                child: Text(en ? 'Confirm hold' : 'Xác nhận giữ chỗ'),
              ),
          ],
        ),
      ),
    );
  }
}
