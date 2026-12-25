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
        .fold<int>(0, (sum,item) => sum + item.quantity);
    return capacity > used ? capacity - used : 0;
  }

  bool addItem({
    required ServiceModel service,
    required CatalogSlot slot,
    required int quantity,
    String? optionId,
    bool allowSplit = false,
    String? flashSaleId,
    int? unitPrice,
    int? originalUnitPrice,
  }) {
    if (!slot.bookable || quantity < 1 || quantity > remainingFor(
      service.id,slot.id,slot.availableCapacity ?? service.capacityPerSlot)) return false;
    final selectedOption = optionId ?? slot.optionId ??
        (service.options.length == 1 ? service.options.first.id : null);
    final existingIndex = _items.indexWhere(
      (item) => item.service.id == service.id && item.slot.id == slot.id &&
          item.optionId == selectedOption && item.allowSplit == allowSplit &&
          item.flashSaleId == flashSaleId,
    );
    if (existingIndex >= 0) {
      _items[existingIndex].quantity += quantity;
    } else {
      _items.add(
        CartItemData(
          id: 'cart_${DateTime.now().microsecondsSinceEpoch}',
          service: service,
          slot: ServiceSlotModel(
            id: slot.id,
            serviceId: service.id,
            date: DateTime.tryParse(slot.date) ?? DateTime.now(),
            startTime: slot.startTime,
            endTime: slot.endTime,
            capacity: slot.availableCapacity ?? service.capacityPerSlot,
            bookedCount: 0,
          ),
          quantity: quantity,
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
