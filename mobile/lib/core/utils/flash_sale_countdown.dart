import 'dart:async';
import 'package:flutter/widgets.dart';

enum FlashSaleCountdownMode {
  monthsDays,
  daysOnly,
  daysHoursMinutes,
  hoursMinutesSeconds,
}

class _FlashSaleTickLifecycleObserver with WidgetsBindingObserver {
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    FlashSaleCountdown._handleLifecycleState(state);
  }
}

class FlashSaleCountdown {
  static const int daysPerMonth = 30;

  final FlashSaleCountdownMode mode;
  final int days;
  final int hours;
  final int minutes;
  final int seconds;

  const FlashSaleCountdown({
    required this.mode,
    required this.days,
    required this.hours,
    required this.minutes,
    required this.seconds,
  });

  int get months => days ~/ daysPerMonth;
  int get remainingDays => days % daysPerMonth;

  factory FlashSaleCountdown.fromDuration(Duration remaining) {
    final safe = remaining.isNegative ? Duration.zero : remaining;
    final totalSeconds = safe.inSeconds;
    final days = totalSeconds ~/ 86400;
    final hours = (totalSeconds % 86400) ~/ 3600;
    final minutes = (totalSeconds % 3600) ~/ 60;
    final seconds = totalSeconds % 60;

    final FlashSaleCountdownMode mode;
    if (days >= daysPerMonth) {
      mode = FlashSaleCountdownMode.monthsDays;
    } else if (days >= 7) {
      mode = FlashSaleCountdownMode.daysOnly;
    } else if (days >= 1) {
      mode = FlashSaleCountdownMode.daysHoursMinutes;
    } else {
      mode = FlashSaleCountdownMode.hoursMinutesSeconds;
    }

    return FlashSaleCountdown(
      mode: mode,
      days: days,
      hours: hours,
      minutes: minutes,
      seconds: seconds,
    );
  }

  int get totalSeconds =>
      days * 86400 + hours * 3600 + minutes * 60 + seconds;

  bool get isExpired => totalSeconds <= 0;

  static const Duration _maxClockSyncRtt = Duration(seconds: 5);
  static Duration _serverClockOffset = Duration.zero;
  static bool _hasSyncedServerClock = false;

  static final Set<VoidCallback> _tickListeners = <VoidCallback>{};
  static final Set<VoidCallback> _clockSyncListeners = <VoidCallback>{};
  static Timer? _sharedTimer;
  static bool _appBackgrounded = false;
  static bool _observerBound = false;
  static final _lifecycleObserver = _FlashSaleTickLifecycleObserver();

  static DateTime serverNow([DateTime? clientNow]) =>
      (clientNow ?? DateTime.now()).add(_serverClockOffset);

  static void syncServerClock(
    DateTime serverTime, {
    DateTime? clientNow,
    Duration rtt = Duration.zero,
    bool fromCache = false,
  }) {
    if (fromCache || rtt > _maxClockSyncRtt) return;
    final clampedMs = rtt.inMilliseconds.clamp(
      0,
      _maxClockSyncRtt.inMilliseconds,
    );
    final halfRtt = Duration(milliseconds: clampedMs ~/ 2);
    final nextOffset = serverTime
        .add(halfRtt)
        .difference(clientNow ?? DateTime.now());
    final shifted =
        !_hasSyncedServerClock ||
        (nextOffset - _serverClockOffset).abs() >= const Duration(seconds: 1);

    _serverClockOffset = nextOffset;
    _hasSyncedServerClock = true;

    if (shifted) {
      _notifyClockSyncListeners();
      _notifyTickListeners();
    }
  }

  static void resetServerClock() {
    _serverClockOffset = Duration.zero;
    _hasSyncedServerClock = false;
  }

  static void _notifyTickListeners() {
    for (final listener in List<VoidCallback>.from(_tickListeners)) {
      listener();
    }
  }

  static void _notifyClockSyncListeners() {
    for (final listener in List<VoidCallback>.from(_clockSyncListeners)) {
      listener();
    }
  }

  static void _handleLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _appBackgrounded = false;
      _notifyTickListeners();
    } else {
      _appBackgrounded = true;
    }
  }

  static void _startSharedTicker() {
    _sharedTimer ??= Timer.periodic(const Duration(seconds: 1), (_) {
      if (_appBackgrounded) return;
      _notifyTickListeners();
    });
    if (!_observerBound) {
      try {
        WidgetsBinding.instance.addObserver(_lifecycleObserver);
        _observerBound = true;
      } catch (_) {}
    }
  }

  static void _stopSharedTickerIfIdle() {
    if (_tickListeners.isNotEmpty) return;
    _sharedTimer?.cancel();
    _sharedTimer = null;
    if (_observerBound) {
      try {
        WidgetsBinding.instance.removeObserver(_lifecycleObserver);
      } catch (_) {}
      _observerBound = false;
    }
    _appBackgrounded = false;
  }

  static VoidCallback subscribeTick(VoidCallback listener) {
    _tickListeners.add(listener);
    _startSharedTicker();
    return () {
      _tickListeners.remove(listener);
      _stopSharedTickerIfIdle();
    };
  }

  static VoidCallback subscribeClockSync(VoidCallback listener) {
    _clockSyncListeners.add(listener);
    return () {
      _clockSyncListeners.remove(listener);
    };
  }

  String formatCompactLabel({String languageCode = 'vi'}) {
    if (isExpired) return '';
    final isEn = languageCode == 'en';
    switch (mode) {
      case FlashSaleCountdownMode.monthsDays:
        if (isEn) {
          if (remainingDays > 0) {
            return '${months}mo ${remainingDays}d left';
          }
          return '$months ${months == 1 ? 'month' : 'months'} left';
        }
        return remainingDays > 0
            ? '$months tháng $remainingDays ngày'
            : 'Còn $months tháng';
      case FlashSaleCountdownMode.daysOnly:
        return isEn ? '$days days left' : 'Còn $days ngày';
      case FlashSaleCountdownMode.daysHoursMinutes:
        final hh = hours.toString().padLeft(2, '0');
        final mm = minutes.toString().padLeft(2, '0');
        return isEn ? '${days}d ${hh}h:${mm}m' : '$days ngày ${hh}h:${mm}m';
      case FlashSaleCountdownMode.hoursMinutesSeconds:
        final hh = hours.toString().padLeft(2, '0');
        final mm = minutes.toString().padLeft(2, '0');
        final ss = seconds.toString().padLeft(2, '0');
        return '$hh:$mm:$ss';
    }
  }

  String formatHeaderLabel({String languageCode = 'vi'}) {
    if (isExpired) return '';
    final isEn = languageCode == 'en';
    if (mode == FlashSaleCountdownMode.monthsDays) {
      if (isEn) {
        final monthUnit = months == 1 ? 'month' : 'months';
        if (remainingDays > 0) {
          final dayUnit = remainingDays == 1 ? 'day' : 'days';
          return '$months $monthUnit $remainingDays $dayUnit left';
        }
        return '$months $monthUnit left';
      }
      return remainingDays > 0
          ? 'Còn $months tháng $remainingDays ngày'
          : 'Còn $months tháng';
    }
    return formatCompactLabel(languageCode: languageCode);
  }

  static DateTime? resolveEarliestFutureEndTime(
    Iterable<DateTime> endTimes, {
    DateTime? now,
  }) {
    final current = now ?? serverNow();
    DateTime? minEnd;
    for (final dt in endTimes) {
      if (dt.isAfter(current)) {
        if (minEnd == null || dt.isBefore(minEnd)) {
          minEnd = dt;
        }
      }
    }
    return minEnd;
  }

  static Duration resolveEarliestRemaining(
    Iterable<DateTime> endTimes, {
    DateTime? now,
  }) {
    final current = now ?? serverNow();
    final minEnd = resolveEarliestFutureEndTime(endTimes, now: current);
    if (minEnd == null) return Duration.zero;
    final diff = minEnd.difference(current);
    return diff.isNegative ? Duration.zero : diff;
  }

  bool sameDisplayAs(FlashSaleCountdown other) {
    if (mode != other.mode) return false;
    switch (mode) {
      case FlashSaleCountdownMode.monthsDays:
        return months == other.months && remainingDays == other.remainingDays;
      case FlashSaleCountdownMode.daysOnly:
        return days == other.days;
      case FlashSaleCountdownMode.daysHoursMinutes:
        return days == other.days &&
            hours == other.hours &&
            minutes == other.minutes;
      case FlashSaleCountdownMode.hoursMinutesSeconds:
        return hours == other.hours &&
            minutes == other.minutes &&
            seconds == other.seconds;
    }
  }
}
