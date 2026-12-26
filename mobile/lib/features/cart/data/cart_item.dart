import '../../../core/data/catalog_repository.dart';
import '../../../core/models/danasea_models.dart';

class CartItemData {
  final String id;
  // Only orders created from this exact cart line may remove it.
  final pendingOrders = <String>{};
  ServiceModel service;
  ServiceSlotModel slot;
  int quantity;
  int? packageCount;
  bool isSelected;
  String? optionId;
  bool allowSplit;
  String? flashSaleId;
  int? unitPrice;
  int? originalUnitPrice;

  CartItemData({
    required this.id,
    required this.service,
    required this.slot,
    required this.quantity,
    this.packageCount,
    this.isSelected = true,
    this.optionId,
    this.allowSplit = false,
    this.flashSaleId,
    this.unitPrice,
    this.originalUnitPrice,
  });

  int get effectiveUnitPrice => unitPrice ?? service.price;
  // quantity is the number of people, billing and inventory use sale units.
  int get units =>
      slot.perPackage ? packageCount ?? slot.unitsFor(quantity) : quantity;
  int get subtotal => effectiveUnitPrice * units;

  // Keep a display snapshot for offline use. The booking hold still validates
  // availability and prices before payment.
  Map<String, dynamic> toJson() => {
    'id': id,
    if (pendingOrders.isNotEmpty) 'pendingOrders': pendingOrders.toList(),
    'service': {
      'id': service.id,
      'name': service.name,
      'businessName': service.vendorName,
      'vendorId': service.vendorId,
      'price': service.price,
      'capacity': service.capacityPerSlot,
      'options': [
        for (final option in service.options)
          {'id': option.id, 'name': option.name, 'status': 'ACTIVE'},
      ],
      'imageUrls': service.imageUrls.take(1).toList(),
    },
    'slot': slot.id,
    'date': slot.date.toIso8601String(),
    'start': slot.startTime,
    'end': slot.endTime,
    'capacity': slot.capacity,
    'pricing': slot.pricingUnit,
    'maxPax': slot.maxPaxPerPackage,
    'quantity': quantity,
    'packages': packageCount,
    'selected': isSelected,
    'option': optionId,
    'split': allowSplit,
    'sale': flashSaleId,
    'price': effectiveUnitPrice,
    'originalPrice': originalUnitPrice,
  };

  factory CartItemData.fromJson(Map<String, dynamic> data) {
    final service = CatalogRepository.serviceFromJson(
      data['service'] as Map<String, dynamic>,
    );
    final slot = ServiceSlotModel(
      id: data['slot'] as String,
      serviceId: service.id,
      optionId: data['option'] as String?,
      date: DateTime.parse(data['date'] as String),
      startTime: data['start'] as String,
      endTime: data['end'] as String,
      capacity: data['capacity'] as int,
      pricingUnit: data['pricing'] as String?,
      maxPaxPerPackage: data['maxPax'] as int?,
    );
    final quantity = data['quantity'] as int;
    final packages = data['packages'] as int?;
    if (quantity < 1 ||
        service.id.isEmpty ||
        slot.id.isEmpty ||
        (packages != null && packages < slot.unitsFor(quantity))) {
      throw const FormatException('Invalid cart entry');
    }
    return CartItemData(
        id: data['id'] as String,
        service: service,
        slot: slot,
        quantity: quantity,
        packageCount: packages,
        isSelected: data['selected'] as bool,
        optionId: slot.optionId,
        allowSplit: data['split'] as bool,
        flashSaleId: data['sale'] as String?,
        unitPrice: data['price'] as int,
        originalUnitPrice: data['originalPrice'] as int?,
      )
      ..pendingOrders.addAll(
        (data['pendingOrders'] as List? ?? const []).whereType<String>().where(
          (id) => id.isNotEmpty,
        ),
      );
  }
}
