enum FlashSaleCountdownMode {
  daysOnly,
  daysHoursMinutes,
  hoursMinutesSeconds,
}

class FlashSaleCountdown {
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

  factory FlashSaleCountdown.fromDuration(Duration remaining) {
    final safe = remaining.isNegative ? Duration.zero : remaining;
    final totalSeconds = safe.inSeconds;
    final days = totalSeconds ~/ 86400;
    final hours = (totalSeconds % 86400) ~/ 3600;
    final minutes = (totalSeconds % 3600) ~/ 60;
    final seconds = totalSeconds % 60;

    final FlashSaleCountdownMode mode;
    if (days >= 7) {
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

  static Duration _serverClockOffset = Duration.zero;

  static DateTime serverNow([DateTime? clientNow]) =>
      (clientNow ?? DateTime.now()).add(_serverClockOffset);

  static void syncServerClock(DateTime serverTime, {DateTime? clientNow}) {
    _serverClockOffset = serverTime.difference(clientNow ?? DateTime.now());
  }

  static void resetServerClock() {
    _serverClockOffset = Duration.zero;
  }

  String formatCompactLabel() {
    if (isExpired) return '';
    switch (mode) {
      case FlashSaleCountdownMode.daysOnly:
        return 'Còn $days ngày';
      case FlashSaleCountdownMode.daysHoursMinutes:
        final hh = hours.toString().padLeft(2, '0');
        final mm = minutes.toString().padLeft(2, '0');
        return '$days ngày ${hh}h:${mm}m';
      case FlashSaleCountdownMode.hoursMinutesSeconds:
        final hh = hours.toString().padLeft(2, '0');
        final mm = minutes.toString().padLeft(2, '0');
        final ss = seconds.toString().padLeft(2, '0');
        return '$hh:$mm:$ss';
    }
  }

  static Duration resolveEarliestRemaining(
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
    if (minEnd == null) return Duration.zero;
    final diff = minEnd.difference(current);
    return diff.isNegative ? Duration.zero : diff;
  }

  bool sameDisplayAs(FlashSaleCountdown other) {
    if (mode != other.mode) return false;
    switch (mode) {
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
