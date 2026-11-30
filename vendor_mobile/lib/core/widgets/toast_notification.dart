import 'package:vendor_mobile/core/l10n/app_localizations.dart';
import 'package:flutter/material.dart';
import '../theme/app_colors.dart';
import '../theme/app_typography.dart';

enum ToastType { success, error, info }

class ToastNotification {
  static void show(
    BuildContext context, {
    required String message,
    ToastType type = ToastType.info,
  }) {
    showVendorToast(
      context,
      message: message,
      isError: type == ToastType.error,
    );
  }

  static void showSuccess(BuildContext context, String message) {
    showVendorToast(context, message: message, isError: false);
  }

  static void showError(BuildContext context, String message) {
    showVendorToast(context, message: message, isError: true);
  }

  static void showInfo(BuildContext context, String message) {
    showVendorToast(context, message: message, isError: false);
  }
}

String _cleanToastMessage(String raw) {
  return raw
      .trim()
      .replaceFirst(RegExp(r'^(FormatException|Exception|AuthFailure):\s*'), '');
}

void showVendorToast(
  BuildContext context, {
  required String message,
  bool isError = false,
  IconData? icon,
}) {
  final cleanMessage = _cleanToastMessage(message);
  if (cleanMessage.isEmpty || !context.mounted) return;

  if (isError) {
    showDialog<void>(
      context: context,
      builder: (dialogCtx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        titlePadding: const EdgeInsets.fromLTRB(20, 20, 20, 8),
        contentPadding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
        actionsPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
        title: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: AppColors.error.withValues(alpha: 0.12),
                shape: BoxShape.circle,
              ),
              child: Icon(
                icon ?? Icons.error_outline_rounded,
                color: AppColors.error,
                size: 22,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: LocalizedText(
                'Thông báo',
                style: TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w700,
                  color: AppColors.onSurface,
                ),
              ),
            ),
          ],
        ),
        content: LocalizedText(
          cleanMessage,
          style: AppTypography.bodyMd(color: AppColors.onSurfaceVariant),
        ),
        actions: [
          FilledButton(
            onPressed: () => Navigator.of(dialogCtx).pop(),
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.secondary,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
            child: const LocalizedText('Đóng'),
          ),
        ],
      ),
    );
    return;
  }

  final overlay = Overlay.maybeOf(context, rootOverlay: true);
  if (overlay != null) {
    late OverlayEntry entry;
    entry = OverlayEntry(
      builder: (overlayCtx) => _TopPopupBanner(
        message: cleanMessage,
        icon: icon ?? Icons.check_circle_rounded,
        onDismiss: () {
          if (entry.mounted) entry.remove();
        },
      ),
    );
    overlay.insert(entry);
    return;
  }

  ScaffoldMessenger.of(context).hideCurrentSnackBar();
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      behavior: SnackBarBehavior.floating,
      margin: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
      backgroundColor: AppColors.inverseSurface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(9999),
      ),
      content: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            icon ?? Icons.check_circle_rounded,
            color: AppColors.secondaryFixed,
            size: 20,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: LocalizedText(
              cleanMessage,
              style: AppTypography.bodyMd(color: AppColors.inverseOnSurface),
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
      ),
      duration: const Duration(seconds: 3),
    ),
  );
}

class _TopPopupBanner extends StatefulWidget {
  final String message;
  final IconData icon;
  final VoidCallback onDismiss;

  const _TopPopupBanner({
    required this.message,
    required this.icon,
    required this.onDismiss,
  });

  @override
  State<_TopPopupBanner> createState() => _TopPopupBannerState();
}

class _TopPopupBannerState extends State<_TopPopupBanner>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 3),
    )..addStatusListener((status) {
        if (status == AnimationStatus.completed) {
          widget.onDismiss();
        }
      });
    _controller.forward();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final topPadding = MediaQuery.of(context).padding.top;
    return Positioned(
      top: topPadding + 12,
      left: 16,
      right: 16,
      child: Material(
        color: Colors.transparent,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: AppColors.inverseSurface,
            borderRadius: BorderRadius.circular(14),
            boxShadow: const [
              BoxShadow(
                color: Color(0x26000000),
                blurRadius: 12,
                offset: Offset(0, 4),
              ),
            ],
          ),
          child: Row(
            children: [
              Icon(widget.icon, color: AppColors.secondaryFixed, size: 20),
              const SizedBox(width: 10),
              Expanded(
                child: LocalizedText(
                  widget.message,
                  style: AppTypography.bodyMd(color: AppColors.inverseOnSurface),
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              IconButton(
                onPressed: widget.onDismiss,
                icon: const Icon(
                  Icons.close,
                  size: 18,
                  color: AppColors.inverseOnSurface,
                ),
                padding: EdgeInsets.zero,
                constraints: const BoxConstraints(),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
