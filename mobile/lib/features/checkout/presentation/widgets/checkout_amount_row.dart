import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

final _vndDigits = NumberFormat.decimalPattern('vi_VN');

class CheckoutAmountRow extends StatelessWidget {
  const CheckoutAmountRow({
    super.key,
    required this.label,
    required this.amount,
    this.amountStyle,
  });

  final Widget label;
  final num amount;
  final TextStyle? amountStyle;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: double.infinity,
      child: Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 8,
        runSpacing: 4,
        children: [
          label,
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: AlignmentDirectional.centerStart,
            child: Text(
              '${_vndDigits.format(amount.round())}\u00a0₫',
              style: amountStyle,
              maxLines: 1,
              softWrap: false,
            ),
          ),
        ],
      ),
    );
  }
}
