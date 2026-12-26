import 'package:flutter/material.dart';
import '../../core/l10n/app_localizations.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_typography.dart';

class VoucherLabel extends StatelessWidget {
  const VoucherLabel(this.label, {super.key});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        const Icon(
          Icons.confirmation_number_rounded,
          size: 22,
          color: AppColors.secondary,
        ),
        const SizedBox(width: 4),
        Flexible(
          child: LocalizedText(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: AppTypography.labelSm(
              color: AppColors.primary,
              fontWeight: FontWeight.w700,
            ).copyWith(fontSize: 10.5),
          ),
        ),
      ],
    );
  }
}
