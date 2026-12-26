import 'package:flutter/material.dart';
import '../l10n/app_localizations.dart';
import '../theme/app_colors.dart';

enum FeedbackDialog {
  success(
    Icons.check_circle_rounded,
    AppColors.secondary,
    'Thành công',
    'Success',
  ),
  info(Icons.info_rounded, AppColors.secondary, 'Thông tin', 'Information'),
  warning(Icons.warning_rounded, AppColors.iconWarning, 'Cảnh báo', 'Warning'),
  error(Icons.error_rounded, AppColors.error, 'Lỗi', 'Error');

  const FeedbackDialog(this.icon, this.color, this.title, this.englishTitle);
  final IconData icon;
  final Color color;
  final String title;
  final String englishTitle;

  static final _queues = Expando<Future<void>>();

  void show(BuildContext context, String message) {
    message = message.trim().replaceFirst(
      RegExp(r'^(FormatException|Exception|AuthFailure):\s*'),
      '',
    );
    if (!context.mounted || message.trim().isEmpty) return;
    final navigator = Navigator.of(context, rootNavigator: true);
    final previous = _queues[navigator] ?? Future<void>.value();
    _queues[navigator] = previous.then((_) async {
      // Let the originating sheet or screen finish its synchronous navigation.
      await WidgetsBinding.instance.endOfFrame;
      if (!navigator.mounted) return;
      final route = DialogRoute<void>(
        context: navigator.context,
        barrierColor: Colors.black45,
        builder: (context) {
          final english = Localizations.localeOf(context).languageCode == 'en';
          return AlertDialog(
            alignment: Alignment.center,
            scrollable: true,
            backgroundColor: AppColors.surface,
            surfaceTintColor: Colors.transparent,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
            ),
            title: Row(
              children: [
                Icon(icon, color: color, size: 24),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    english ? englishTitle : title,
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                      color: AppColors.onSurface,
                    ),
                  ),
                ),
              ],
            ),
            content: LocalizedText(
              message,
              style: const TextStyle(
                color: AppColors.onSurfaceVariant,
                height: 1.45,
              ),
            ),
            actions: [
              FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: AppColors.secondary,
                  foregroundColor: Colors.white,
                ),
                onPressed: () => Navigator.of(context).pop(),
                child: Text(english ? 'Close' : 'Đóng'),
              ),
            ],
          );
        },
      );
      navigator.push(route);
      // Wait for the exit animation before presenting the next message.
      await route.completed;
    });
  }
}
