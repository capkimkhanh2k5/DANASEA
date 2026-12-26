import 'package:flutter/material.dart';

mixin CheckoutReturn<T extends StatefulWidget> on State<T> {
  VoidCallback? _refreshOnReturn;

  void openCheckout(Widget checkout, VoidCallback refresh) {
    if (_refreshOnReturn != null) return;
    _refreshOnReturn = refresh;
    Navigator.of(context).push<void>(
      MaterialPageRoute(builder: (_) => checkout),
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Checkout is replaced by the payment result before the gateway finishes.
    // Wait for this route to become visible again, even after replacements.
    if (ModalRoute.isCurrentOf(context) != true) return;
    final refresh = _refreshOnReturn;
    _refreshOnReturn = null;
    refresh?.call();
  }
}
