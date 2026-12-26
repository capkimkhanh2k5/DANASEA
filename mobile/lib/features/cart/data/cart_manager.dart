import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../core/data/catalog_repository.dart';
import '../../../core/data/vnpay_sandbox.dart';
import '../../../core/l10n/app_localizations.dart';
import '../../../core/models/danasea_models.dart';
import 'cart_item.dart';

class CartManager extends ChangeNotifier {
  static final instance = CartManager();
  final CatalogRepository _catalog;
  SharedPreferences? _prefs;
  String? _key;
  int _revision = 0;
  int _accountRevision = 0;
  int? _checkingAccount;

  CartManager({CatalogRepository? catalog})
    : _catalog = catalog ?? CatalogRepository();

  void initialize(SharedPreferences prefs) {
    if (_prefs != null) return;
    _prefs = prefs;
    _catalog.session.accountVersion.addListener(_switchAccount);
    AppLanguage.instance.addListener(_refreshServices);
    _switchAccount();
  }

  void _switchAccount() {
    _accountRevision++;
    final session = _catalog.session;
    final id = session.profile?['id']?.toString();
    _key = id == null || id.isEmpty ? null : 'cart.v1.${session.baseUrl}.$id';
    _items.clear();
    final key = _key;
    if (key != null) {
      for (final row in _prefs!.getStringList(key) ?? const <String>[]) {
        try {
          _items.add(
            CartItemData.fromJson(jsonDecode(row) as Map<String, dynamic>),
          );
        } on FormatException {
          continue;
        } on TypeError {
          continue;
        }
      }
    }
    notifyListeners();
    _refreshServices();
    recoverPayments();
  }

  Future<void> _refreshServices() async {
    final revision = ++_revision;
    final ids = _items.map((item) => item.service.id).toSet();
    for (final id in ids) {
      try {
        final service = await _catalog.summary(id);
        if (revision != _revision) return;
        if (service.id != id) continue;
        for (final item in _items.where((item) => item.service.id == id)) {
          item.service = service;
        }
      } catch (_) {
        if (revision != _revision) return;
        // Keep the saved name when the catalog is unavailable.
      }
    }
    if (ids.isNotEmpty && revision == _revision) saveChanges();
  }

  Future<bool> saveChanges() async {
    notifyListeners();
    final key = _key;
    if (key != null) {
      final prefs = _prefs!;
      final write = _items.isEmpty
          ? prefs.remove(key)
          : prefs.setStringList(
              key,
              _items.map((item) => jsonEncode(item.toJson())).toList(),
            );
      return write.catchError((Object error) {
        debugPrint('Unable to save cart: ${error.runtimeType}');
        return false;
      });
    }
    return true;
  }

  Future<void> removeOrderedItems(List<CartItemData> selected) async {
    // Direct bookings use separate objects even when a cart line matches.
    final lines = selected.toSet();
    if (!_items.any(lines.contains)) return;
    _items.removeWhere(lines.contains);
    await saveChanges();
  }

  Future<void> trackOrder(
    MasterOrderModel order,
    List<CartItemData> selected,
  ) async {
    if (_key == null ||
        order.id.isEmpty ||
        order.customerId != _catalog.session.profile?['id']) {
      return;
    }
    var changed = false;
    for (final item in selected) {
      if (_items.contains(item)) {
        changed = item.pendingOrders.add(order.id) || changed;
      }
    }
    if (!changed) return;
    await saveChanges();
    applyOrder(order);
  }

  void applyOrder(MasterOrderModel order) {
    if (order.customerId != _catalog.session.profile?['id']) return;
    switch (order.status) {
      case MasterOrderStatus.paid:
      case MasterOrderStatus.partiallyCompleted:
      case MasterOrderStatus.completed:
        finishOrder(order.id, paid: true);
      case MasterOrderStatus.cancelled:
        finishOrder(order.id, paid: false);
      default:
        return;
    }
  }

  void finishOrder(String id, {required bool paid}) {
    var changed = false;
    _items.removeWhere((item) {
      if (!item.pendingOrders.remove(id)) return false;
      changed = true;
      return paid;
    });
    if (changed) saveChanges();
  }

  Future<void> recoverPayments() async {
    final revision = _accountRevision;
    if (_key == null) return;
    final initial = reconcilePayments();
    final verified = await VnpaySandbox.recover(_catalog.session);
    await initial;
    if (verified.isNotEmpty && revision == _accountRevision) {
      await reconcilePayments();
    }
  }

  // A redirect may finish while the process is stopped. Read order state
  // only, never recreate an order or retry a payment on resume.
  Future<void> reconcilePayments() async {
    final revision = _accountRevision;
    if (_key == null || _checkingAccount == revision) return;
    _checkingAccount = revision;
    try {
      final session = _catalog.session;
      final ids = _items.expand((item) => item.pendingOrders).toSet();
      for (final id in ids) {
        if (revision != _accountRevision) return;
        try {
          final data = await session.request(
            '/api/orders/${Uri.encodeComponent(id)}',
          );
          if (revision != _accountRevision) return;
          if (data['id'] != id || data['customerId'] != session.profile?['id']) {
            continue;
          }
          final status = data['status'];
          if (const {
            'PAID',
            'PARTIALLY_COMPLETED',
            'COMPLETED',
          }.contains(status)) {
            finishOrder(id, paid: true);
          } else if (status == 'CANCELLED') {
            finishOrder(id, paid: false);
          }
        } catch (_) {
          // Keep pending links through transport errors for the next resume.
        }
      }
    } finally {
      if (_checkingAccount == revision) _checkingAccount = null;
    }
  }

  @override
  void dispose() {
    _revision++;
    _accountRevision++;
    _catalog.session.accountVersion.removeListener(_switchAccount);
    AppLanguage.instance.removeListener(_refreshServices);
    super.dispose();
  }

  final List<CartItemData> _items = [];
  List<CartItemData> get items => _items;

  int get count => _items.length;

  int remainingFor(
    String serviceId,
    String slotId,
    int capacity, {
    String? editingId,
  }) {
    final used = _items
        .where(
          (item) =>
              item.service.id == serviceId &&
              item.slot.id == slotId &&
              item.id != editingId,
        )
        .fold<int>(0, (sum, item) => sum + item.units);
    return capacity > used ? capacity - used : 0;
  }

  int availableUnits(int capacity, FlashSaleModel? sale, {String? editingId}) {
    if (sale == null) return capacity;
    final used = _items
        .where((i) => i.id != editingId && i.flashSaleId == sale.flashSaleId)
        .fold<int>(0, (sum, i) => sum + i.units);
    return (sale.purchaseLimit - used).clamp(0, capacity);
  }

  bool addItem({
    required ServiceModel service,
    required CatalogSlot slot,
    required int quantity,
    int? packageCount,
    String? optionId,
    bool allowSplit = false,
    String? flashSaleId,
    int? unitPrice,
    int? originalUnitPrice,
  }) {
    final sale = service.flashSales
        .where((s) => s.flashSaleId == flashSaleId)
        .firstOrNull;
    final remaining = remainingFor(
      service.id,
      slot.id,
      slot.availableCapacity ?? service.capacityPerSlot,
    );
    final units = slot.pricingUnit == 'PER_PACKAGE'
        ? packageCount ?? slot.unitsFor(quantity)
        : quantity;
    if (!slot.bookable ||
        quantity < 1 ||
        units < slot.unitsFor(quantity) ||
        units > availableUnits(remaining, sale)) {
      return false;
    }
    final selectedOption =
        optionId ??
        slot.optionId ??
        (service.options.length == 1 ? service.options.first.id : null);
    final existingIndex = _items.indexWhere(
      (item) =>
          item.pendingOrders.isEmpty &&
          item.service.id == service.id &&
          item.slot.id == slot.id &&
          item.optionId == selectedOption &&
          item.allowSplit == allowSplit &&
          item.flashSaleId == flashSaleId,
    );
    if (existingIndex >= 0) {
      final item = _items[existingIndex];
      item.packageCount = item.units + units;
      item.quantity += quantity;
    } else {
      _items.add(
        CartItemData(
          id: 'cart_${DateTime.now().microsecondsSinceEpoch}',
          service: service,
          slot: ServiceSlotModel(
            id: slot.id,
            pricingUnit: slot.pricingUnit,
            maxPaxPerPackage: slot.maxPaxPerPackage,
            serviceId: service.id,
            date: DateTime.tryParse(slot.date) ?? DateTime.now(),
            startTime: slot.startTime,
            endTime: slot.endTime,
            capacity: slot.availableCapacity ?? service.capacityPerSlot,
            bookedCount: 0,
          ),
          quantity: quantity,
          packageCount: units,
          optionId: selectedOption,
          allowSplit: allowSplit,
          flashSaleId: flashSaleId,
          unitPrice: unitPrice,
          originalUnitPrice: originalUnitPrice,
          isSelected: true,
        ),
      );
    }
    saveChanges();
    return true;
  }

  void removePaidItems(Set<String> ids) {
    final before = _items.length;
    _items.removeWhere((item) => ids.contains(item.id));
    if (before != _items.length) saveChanges();
  }

  void removeItem(String id) {
    _items.removeWhere((item) => item.id == id);
    saveChanges();
  }

  void clear() {
    _items.clear();
    saveChanges();
  }
}
