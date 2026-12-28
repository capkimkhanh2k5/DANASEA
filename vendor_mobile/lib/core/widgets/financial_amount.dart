import 'package:flutter/material.dart';

final _thousandsBoundary = RegExp(r'\B(?=(?:\d{3})+(?!\d))');

String formatVnd(int amount) {
  final digits = amount.toString().replaceAll(_thousandsBoundary, '.');
  return '$digits\u00a0₫';
}

class FinancialAmount extends StatelessWidget {
  const FinancialAmount(
    this.text, {
    super.key,
    this.style,
    this.alignment = AlignmentDirectional.centerStart,
  });

  final String text;
  final TextStyle? style;
  final AlignmentGeometry alignment;

  @override
  Widget build(BuildContext context) {
    return FittedBox(
      alignment: alignment,
      fit: BoxFit.scaleDown,
      child: Text(text, style: style, maxLines: 1, softWrap: false),
    );
  }
}

class FinancialMetricStrip extends StatelessWidget {
  const FinancialMetricStrip({
    super.key,
    required this.children,
    this.minimumItemWidth = 116,
  });

  final List<Widget> children;
  final double minimumItemWidth;

  @override
  Widget build(BuildContext context) {
    const gap = 12.0;
    final minWidth = MediaQuery.textScalerOf(context).scale(minimumItemWidth);
    return LayoutBuilder(
      builder: (context, constraints) {
        final columns = ((constraints.maxWidth + gap) ~/ (minWidth + gap))
            .clamp(1, children.length);
        final width = (constraints.maxWidth - (columns - 1) * gap) / columns;
        return Wrap(
          spacing: gap,
          runSpacing: gap,
          children: [
            for (final child in children) SizedBox(width: width, child: child),
          ],
        );
      },
    );
  }
}
