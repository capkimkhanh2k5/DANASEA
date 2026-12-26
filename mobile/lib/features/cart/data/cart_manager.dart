import 'package:flutter/foundation.dart';
import '../../../../core/models/danasea_models.dart';
import '../presentation/screens/cart_screen.dart';

class CartManager extends ChangeNotifier {
  static final CartManager instance = CartManager._internal();
  CartManager._internal();

  final List<CartItemData> _items = [];
  List<CartItemData> get items => _items;

  int get count => _items.length;

  int remainingFor(String serviceId, String slotId, int capacity, {String? editingId}) {
    final used = _items.where((item) => item.service.id == serviceId &&
        item.slot.id == slotId && item.id != editingId)
        .fold<int>(0, (sum,item) => sum + item.units);
    return capacity > used ? capacity - used : 0;
  }

  int availableUnits(int capacity, FlashSaleModel? sale, {String? editingId}) {
    if (sale == null) return capacity;
    final used = _items.where((i) => i.id != editingId && i.flashSaleId == sale.flashSaleId)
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
    final sale = service.flashSales.where((s) => s.flashSaleId == flashSaleId).firstOrNull;
    final remaining = remainingFor(service.id, slot.id, slot.availableCapacity ?? service.capacityPerSlot);
    final units = slot.pricingUnit == 'PER_PACKAGE' ? packageCount ?? slot.unitsFor(quantity) : quantity;
    if (!slot.bookable || quantity < 1 || units < slot.unitsFor(quantity) ||
        units > availableUnits(remaining, sale)) return false;
    final selectedOption = optionId ?? slot.optionId ??
        (service.options.length == 1 ? service.options.first.id : null);
    final existingIndex = _items.indexWhere(
      (item) => item.service.id == service.id && item.slot.id == slot.id &&
          item.optionId == selectedOption && item.allowSplit == allowSplit &&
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
    notifyListeners();
    return true;
  }

  void removeItem(String id) {
    _items.removeWhere((item) => item.id == id);
    notifyListeners();
  }

  void clear() {
    _items.clear();
    notifyListeners();
  }
}
