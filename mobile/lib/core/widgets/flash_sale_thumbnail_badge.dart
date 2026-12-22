import 'package:flutter/material.dart';
import '../l10n/app_localizations.dart';
import '../utils/flash_sale_countdown.dart';

class FlashSaleThumbnailBadge extends StatefulWidget {
  final DateTime endsAt;
  final int discountPercent;
  final bool hideWhenExpired;
  final VoidCallback? onExpired;

  const FlashSaleThumbnailBadge({
    super.key,
    required this.endsAt,
    required this.discountPercent,
    this.hideWhenExpired = true,
    this.onExpired,
  });

  @override
  State<FlashSaleThumbnailBadge> createState() =>
      _FlashSaleThumbnailBadgeState();
}

class _FlashSaleThumbnailBadgeState extends State<FlashSaleThumbnailBadge> {
  VoidCallback? _unsubscribeTick;
  VoidCallback? _unsubscribeClockSync;
  late FlashSaleCountdown _countdown;
  bool _hadActive = false;
  bool _notifiedExpired = false;

  @override
  void initState() {
    super.initState();
    _countdown = _computeCountdown();
    _hadActive = !_countdown.isExpired;
    _unsubscribeClockSync = FlashSaleCountdown.subscribeClockSync(_onTick);
    _syncTickSubscription();
  }

  @override
  void didUpdateWidget(covariant FlashSaleThumbnailBadge oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.endsAt != oldWidget.endsAt) {
      _hadActive = false;
      _notifiedExpired = false;
      final next = _computeCountdown();
      _countdown = next;
      _hadActive = !next.isExpired;
      _syncTickSubscription();
    }
  }

  FlashSaleCountdown _computeCountdown() {
    final remaining = widget.endsAt.difference(FlashSaleCountdown.serverNow());
    return FlashSaleCountdown.fromDuration(remaining);
  }

  void _syncTickSubscription() {
    if (_countdown.isExpired) {
      _unsubscribeTick?.call();
      _unsubscribeTick = null;
      return;
    }
    _unsubscribeTick ??= FlashSaleCountdown.subscribeTick(_onTick);
  }

  void _onTick() {
    if (!mounted) return;
    final next = _computeCountdown();
    if (!_countdown.sameDisplayAs(next) ||
        (_countdown.isExpired != next.isExpired)) {
      setState(() {
        _countdown = next;
      });
    }
    if (!next.isExpired) {
      _hadActive = true;
    } else {
      if (_hadActive && !_notifiedExpired) {
        _notifiedExpired = true;
        widget.onExpired?.call();
      }
    }
    _syncTickSubscription();
  }

  @override
  void dispose() {
    _unsubscribeClockSync?.call();
    _unsubscribeClockSync = null;
    _unsubscribeTick?.call();
    _unsubscribeTick = null;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.hideWhenExpired && _countdown.isExpired) {
      return const SizedBox.shrink();
    }
    final lang = AppLanguage.instance.code;
    final label = _countdown.formatCompactLabel(languageCode: lang);

    return ClipRRect(
      borderRadius: BorderRadius.circular(14),
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: Colors.white.withValues(alpha: 0.28),
            width: 0.8,
          ),
          boxShadow: const [
            BoxShadow(
              color: Color(0x330F172A),
              blurRadius: 4,
              offset: Offset(0, 1),
            ),
          ],
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              color: const Color(0xE8EE4D2D),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(
                    Icons.bolt_rounded,
                    size: 12,
                    color: Color(0xFFFDE047),
                  ),
                  const SizedBox(width: 2),
                  Text(
                    '-${widget.discountPercent}%',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      height: 1.1,
                    ),
                  ),
                ],
              ),
            ),
            if (label.isNotEmpty)
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 8,
                  vertical: 4,
                ),
                color: const Color(0xB80F172A),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.schedule_rounded,
                      size: 11,
                      color: Color(0xFFFDE047),
                    ),
                    const SizedBox(width: 3),
                    Text(
                      label,
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 10.5,
                        fontWeight: FontWeight.w700,
                        height: 1.1,
                        fontFeatures: [FontFeature.tabularFigures()],
                        shadows: [
                          Shadow(
                            color: Color(0x8A000000),
                            blurRadius: 2,
                            offset: Offset(0, 1),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
