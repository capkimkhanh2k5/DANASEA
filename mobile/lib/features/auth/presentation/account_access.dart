import 'package:flutter/material.dart';
import '../../../core/auth/auth_session.dart';
import 'screens/login_register_screen.dart';

bool get hasCustomerAccount =>
    AuthSession.instance.profile != null &&
    !AuthSession.instance.pendingVerification;

/// Keep the public route underneath so back returns to the same service.
bool requireCustomerAccount(BuildContext context) {
  if (hasCustomerAccount) return true;
  Navigator.of(
    context,
  ).push(MaterialPageRoute<void>(builder: (_) => const LoginRegisterScreen()));
  return false;
}
