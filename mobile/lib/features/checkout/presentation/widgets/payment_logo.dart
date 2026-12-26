import 'package:flutter/material.dart';
import '../../../../core/models/danasea_models.dart';

class PaymentLogo extends StatelessWidget {
  const PaymentLogo(this.provider, {super.key});

  final PaymentProvider provider;

  @override
  Widget build(BuildContext context) => Image.asset(
    'assets/brands/${provider.name}.png',
    width: provider == PaymentProvider.payos ? 48 : 24,
    height: 24,
    fit: BoxFit.contain,
    excludeFromSemantics: true,
  );
}
