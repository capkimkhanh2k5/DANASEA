import 'dart:async';
import 'dart:ui' show ImageFilter;
import 'package:flutter/material.dart';
import '../utils/flash_sale_countdown.dart';

class FlashSaleThumbnailBadge extends StatefulWidget {
  final DateTime endsAt;
  final int discountPercent;

  const FlashSaleThumbnailBadge({
    super.key,
    required this.endsAt,
    required this.discountPercent,
  });

  @override
  State<FlashSaleThumbnailBadge> createState() =>
      _FlashSaleThumbnailBadgeState();
}

class _FlashSaleThumbnailBadgeState extends State<FlashSaleThumbnailBadge> {
  Timer? _timer;
  late FlashSaleCountdown _countdown;

  @override
  void initState() {
    super.initState();
    _countdown = _computeCountdown();
    _syncTimer();
  }

  @override
  void didUpdateWidget(covariant FlashSaleThumbnailBadge oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.endsAt != oldWidget.endsAt) {
      final next = _computeCountdown();
      if (!_countdown.sameDisplayAs(next)) {
        _countdown = next;
      }
      _syncTimer();
    }
  }

  FlashSaleCountdown _computeCountdown() {
    final remaining = widget.endsAt.difference(FlashSaleCountdown.serverNow());
    return FlashSaleCountdown.fromDuration(remaining);
  }

  void _syncTimer() {
    if (_countdown.isExpired) {
      _timer?.cancel();
      _timer = null;
      return;
    }
    if (_timer != null && _timer!.isActive) return;
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      final next = _computeCountdown();
      if (!_countdown.sameDisplayAs(next)) {
        setState(() {
          _countdown = next;
        });
      }
      if (next.isExpired) {
        _timer?.cancel();
        _timer = null;
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final label = _countdown.formatCompactLabel();

    return ClipRRect(
      borderRadius: BorderRadius.circular(14),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 8, sigmaY: 8),
        child: DecoratedBox(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: Colors.white.withValues(alpha: 0.28),
              width: 0.8,
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                color: const Color(0xE0EE4D2D),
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
                  color: const Color(0x730F172A),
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
      ),
    );
  }
}
