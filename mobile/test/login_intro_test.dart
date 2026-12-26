import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/main.dart';
import 'package:mobile/features/home/presentation/screens/home_screen.dart';
import 'package:mobile/features/profile/presentation/screens/profile_screen.dart';
import 'package:mobile/features/orders/presentation/screens/my_orders_screen.dart';
import 'package:mobile/features/wishlist/presentation/screens/wishlist_screen.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:mobile/features/auth/presentation/screens/login_register_screen.dart';

void main() {
  testWidgets('Guests can browse and dismiss login from account tabs', (
    tester,
  ) async {
    FlutterSecureStorage.setMockInitialValues({});
    await tester.pumpWidget(const DanaSeaApp());
    await tester.pump();
    await tester.pump();
    expect(find.byType(HomeScreen), findsOneWidget);
    expect(find.byType(LoginRegisterScreen), findsNothing);
    expect(find.byType(ProfileScreen, skipOffstage: false), findsNothing);
    expect(find.byType(MyOrdersScreen, skipOffstage: false), findsNothing);
    expect(find.byType(WishlistScreen, skipOffstage: false), findsNothing);
    for (final icon in [
      Icons.favorite_border_rounded,
      Icons.receipt_long_outlined,
      Icons.account_circle_outlined,
      Icons.notifications_rounded,
      Icons.shopping_bag_rounded,
    ]) {
      await tester.tap(find.byIcon(icon).first);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));
      expect(find.byType(LoginRegisterScreen), findsOneWidget);
      await tester.tap(find.byType(BackButton));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));
      expect(find.byType(HomeScreen), findsOneWidget);
      expect(find.byType(LoginRegisterScreen), findsNothing);
    }
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('Login reveals usable form without overflow', (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(const MaterialApp(home: LoginRegisterScreen()));
    await tester.pump();
    await tester.pump();
    expect(find.byType(LoginRegisterScreen), findsOneWidget);
    expect(find.text('DANASEA'), findsOneWidget);
    expect(find.byKey(const ValueKey('login-brand-symbol')), findsOneWidget);
    final wordmark = find.byKey(const ValueKey('intro-wordmark'));
    final initialPosition = tester.getCenter(wordmark);
    await tester.pump(const Duration(milliseconds: 1300));
    final settledPosition = tester.getCenter(wordmark);
    expect(settledPosition.dy, lessThan(initialPosition.dy));
    await tester.pump(const Duration(milliseconds: 1300));
    expect(tester.getCenter(wordmark), settledPosition);
    final curtain = find.byKey(const ValueKey('login-curtain'));
    final fullHeight = tester.getSize(curtain).height;
    await tester.pump(const Duration(milliseconds: 250));
    expect(tester.getCenter(wordmark).dx, greaterThan(settledPosition.dx));
    expect(tester.getSize(curtain).height, fullHeight);
    await tester.pump(const Duration(milliseconds: 500));
    expect(wordmark, findsNothing);
    expect(tester.getSize(curtain).height, lessThan(fullHeight));
    await tester.pumpAndSettle();
    final clip = tester.widget<ClipPath>(
      find.ancestor(of: curtain, matching: find.byType(ClipPath)).first,
    );
    final size = tester.getSize(curtain);
    final bounds = clip.clipper!.getClip(size).getBounds();
    expect(bounds.bottom, lessThanOrEqualTo(size.height));
    expect(find.byType(TextField), findsNWidgets(2));
    expect(find.byTooltip('Google'), findsOneWidget);
    expect(find.byIcon(Icons.facebook), findsNothing);
    expect(find.textContaining('Facebook'), findsNothing);
    expect(tester.takeException(), isNull);
    await tester.ensureVisible(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.pump();
    expect(find.byType(LoginRegisterScreen), findsOneWidget);
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsOneWidget);
  });
}
