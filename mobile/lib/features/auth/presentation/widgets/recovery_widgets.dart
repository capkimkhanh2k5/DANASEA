import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';

/// The recovery flow uses the ocean accent without changing the app theme.
const recoveryTeal = AppColors.secondary;
const recoveryInk = Color(0xFF202928);
const recoveryMuted = Color(0xFF778380);

class RecoveryProgress extends StatelessWidget {
  const RecoveryProgress({super.key, required this.step, required this.onBack});
  final int step;
  final VoidCallback? onBack;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      IconButton(
        onPressed: onBack,
        icon: const Icon(Icons.chevron_left_rounded, color: AppColors.tertiary),
        tooltip: MaterialLocalizations.of(context).backButtonTooltip,
      ),
      const SizedBox(width: 12),
      for (var i = 0; i < 3; i++)
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(right: 7),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 280),
              height: 5,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(8),
                color: i <= step ? recoveryTeal : const Color(0xFFE8ECEA),
              ),
            ),
          ),
        ),
      const SizedBox(width: 6),
      Text(
        '${step + 1}/3',
        style: const TextStyle(fontSize: 12, color: recoveryMuted),
      ),
    ],
  );
}

class RecoveryIllustration extends StatelessWidget {
  const RecoveryIllustration({super.key, required this.step});
  final int step;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 82,
    height: 86,
    child: Align(
      alignment: Alignment.bottomLeft,
      child: Icon(
        [Icons.lock_rounded, Icons.email_rounded, Icons.key_rounded][step],
        size: 24,
        color: AppColors.tertiary,
      ),
    ),
  );
}

class RecoverySuccessMark extends StatelessWidget {
  const RecoverySuccessMark({super.key});

  @override
  Widget build(BuildContext context) => const SizedBox(
    width: 170,
    height: 170,
    child: Center(child: Icon(Icons.check_circle_rounded, size: 24, color: AppColors.secondary)),
  );
}
