import 'package:flutter/material.dart';
import '../../core/l10n/app_localizations.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_typography.dart';

class VoucherLabel extends StatelessWidget {
  const VoucherLabel(this.label, {super.key});

  final String label;

  String _displayLabel(BuildContext context) {
    if (Localizations.localeOf(context).languageCode != 'en') return label;
    final match = RegExp(
      r'^Mã (.+) -([^ ]+)(?: • Đơn từ (\S+))?$',
    ).firstMatch(label);
    if (match == null) return tr(context, label);
    String amount(String text) => text.endsWith('tr')
        ? '${text.substring(0, text.length - 2)}M VND'
        : text.endsWith('K')
        ? '$text VND'
        : tr(context, text);
    final minimum = match[3];
    final offer = 'Code ${match[1]} -${amount(match[2]!)}';
    return minimum == null ? offer : '$offer • Min. ${amount(minimum)}';
  }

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
          child: Text(
            _displayLabel(context),
            maxLines: 2,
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
