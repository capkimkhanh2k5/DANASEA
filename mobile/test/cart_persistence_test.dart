import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/core/data/catalog_repository.dart';
import 'package:mobile/core/l10n/app_localizations.dart';
import 'package:mobile/core/models/danasea_models.dart';
import 'package:mobile/features/cart/data/cart_manager.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _Catalog extends CatalogRepository {
  _Catalog() : super(session: AuthSession());
  final pending = <Completer<ServiceModel>>[];

  @override
  Future<ServiceModel> summary(String id) {
    final request = Completer<ServiceModel>();
    pending.add(request);
    return request.future;
  }

  void switchTo(String? id) {
    session.profile = id == null ? null : {'id': id};
    session.accountVersion.value++;
  }
}

ServiceModel service(String name) => CatalogRepository.serviceFromJson({
  'id': 'service',
  'name': name,
  'price': 125000,
});

void main() {
  test(
    'cart survives restart and isolates accounts and late catalog replies',
    () async {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      final repo = _Catalog()..switchTo('alice');
      final first = CartManager(catalog: repo)..initialize(prefs);
      const slot = CatalogSlot(
        id: 'slot',
        date: '2030-08-10',
        startTime: '08:00',
        endTime: '09:00',
        pricingUnit: 'PER_PACKAGE',
        maxPaxPerPackage: 3,
        availableCapacity: 4,
        bookable: true,
      );
      expect(
        first.addItem(
          service: service('Tour'),
          slot: slot,
          quantity: 5,
          optionId: 'opt',
          unitPrice: 110000,
          allowSplit: true,
        ),
        isTrue,
      );
      first.items.single.isSelected = false;
      first.saveChanges();
      first.dispose();
      await prefs.reload();
      final cart = CartManager(catalog: repo)..initialize(prefs);
      addTearDown(cart.dispose);
      final restored = cart.items.single;
      expect(restored.isSelected, isFalse);
      expect(restored.units, 2);
      expect(restored.quantity, 5);
      expect(restored.subtotal, 220000);
      expect(restored.allowSplit, isTrue);
      expect(restored.optionId, 'opt');
      repo.switchTo(null);
      expect(cart.items, isEmpty);
      repo.switchTo('bob');
      expect(cart.items, isEmpty);
      cart.addItem(service: service('Bob'), slot: slot, quantity: 1);
      repo.pending.first.complete(service('Alice'));
      await Future<void>.delayed(Duration.zero);
      expect(cart.items.single.service.name, 'Bob');
      repo.switchTo('alice');
      repo.pending.last.completeError(Exception('offline'));
      await Future<void>.delayed(Duration.zero);
      expect(cart.items.single.service.name, 'Tour');
      await AppLanguage.instance.setLanguage('en');
      repo.pending.last.complete(service('English tour'));
      await Future<void>.delayed(Duration.zero);
      expect(cart.items.single.service.name, 'English tour');
      cart.removePaidItems({restored.id});
      repo.switchTo('bob');
      expect(cart.items.single.service.name, 'Bob');
      repo.switchTo('alice');
      expect(cart.items, isEmpty);
      await AppLanguage.instance.setLanguage('vi');
    },
  );

  test('missing weather flags remain unknown', () {
    expect(service('Tour').weatherSensitive, isNull);
    for (final flag in [true, false]) {
      expect(
        CatalogRepository.serviceFromJson({
          'id': 's',
          'name': 'Tour',
          'weatherSensitive': flag,
        }).weatherSensitive,
        flag,
      );
    }
  });

  test('sale translations preserve limits and quantities', () {
    expect(
      translate('Flash Sale • Còn 4 suất • Tối đa 2 suất/tài khoản', 'en'),
      'Flash Sale • 4 left • Limit of 2 per account',
    );
    expect(
      translate('Flash Sale -30% • Còn 5 suất', 'en'),
      'Flash Sale -30% • 5 left',
    );
  });
}
