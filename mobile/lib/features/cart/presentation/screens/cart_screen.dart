import 'package:mobile/shared/widgets/missing_service_image.dart';
import 'package:mobile/core/l10n/app_localizations.dart';
import 'package:flutter/material.dart';
import '../../../../core/models/danasea_models.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';
import '../../../../shared/widgets/app_pill_button.dart';
import '../../../checkout/presentation/screens/checkout_screen.dart';
import '../../../experience_detail/presentation/widgets/service_availability_sheet.dart';
import '../../data/cart_manager.dart';
import '../../../orders/presentation/screens/order_detail_screen.dart';
import '../../data/cart_item.dart';
import '../../../../core/utils/service_promotion_helper.dart';

export '../../data/cart_item.dart';

class CartScreen extends StatefulWidget {
  final VoidCallback? onBack;

  const CartScreen({super.key, this.onBack});

  @override
  State<CartScreen> createState() => _CartScreenState();
}

class _CartScreenState extends State<CartScreen> {
  late List<CartItemData> _items;

  @override
  void initState() {
    super.initState();
    _items = CartManager.instance.items;
    CartManager.instance.addListener(_cartChanged);
    CartManager.instance.reconcilePayments();
  }

  void _cartChanged() => setState(() {});

  @override
  void dispose() {
    CartManager.instance.removeListener(_cartChanged);
    super.dispose();
  }

  int get _selectedSubtotal => _items
      .where((i) => i.isSelected && i.pendingOrders.isEmpty)
      .fold(0, (sum, i) => sum + i.subtotal);

  int get _selectedCount =>
      _items.where((i) => i.isSelected && i.pendingOrders.isEmpty).length;

  String _formatPrice(int price) {
    final str = price.toString();
    final buffer = StringBuffer();
    int count = 0;
    for (int i = str.length - 1; i >= 0; i--) {
      buffer.write(str[i]);
      count++;
      if (count % 3 == 0 && i > 0) {
        buffer.write('.');
      }
    }
    return '${buffer.toString().split('').reversed.join()} đ';
  }

  void _openChangeSlot(CartItemData item) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (context) {
        return ServiceAvailabilitySheet(
          service: item.service,
          isCartEdit: true,
          initialQuantity: item.quantity,
          initialUnits: item.units,
          initialDate: item.slot.date,
          initialSlotId: item.slot.id,
          initialOptionId: item.optionId,
          editingId: item.id,
          onUpdateCart: (newSlot, newGuests, units) {
            setState(() {
              item.pendingOrders.clear();
              item.slot = ServiceSlotModel(
                id: newSlot.id,
                pricingUnit: newSlot.pricingUnit,
                maxPaxPerPackage: newSlot.maxPaxPerPackage,
                optionId: newSlot.optionId ?? item.optionId,
                serviceId: item.service.id,
                date: DateTime.tryParse(newSlot.date) ?? item.slot.date,
                startTime: newSlot.startTime,
                endTime: newSlot.endTime,
                capacity: newSlot.availableCapacity ?? item.slot.capacity,
                bookedCount: 0,
              );
              item.quantity = newGuests;
              item.packageCount = units;
              item.optionId = newSlot.optionId ?? item.optionId;
              final promo = ServicePromotionHelper.summarize(item.service,
                optionId:item.optionId,overrideBasePrice:newSlot.price?.round());
              item.unitPrice=promo.effectivePrice;
              item.originalUnitPrice=promo.strikethroughPrice ?? promo.basePrice;
              item.flashSaleId=promo.bestFlashSale?.flashSaleId;
              CartManager.instance.saveChanges();
            });
          },
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final groups = <String,List<CartItemData>>{};
    for (final item in _items) {
      final vendor = item.service.vendorId;
      groups.putIfAbsent(vendor.isEmpty ? item.service.vendorName : vendor, () => []).add(item);
    }
    final selectable = _items.where((i) => i.pendingOrders.isEmpty);
    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded, color: AppColors.tertiary),
          onPressed: widget.onBack ?? () => Navigator.pop(context),
        ),
        title: LocalizedText(
          'Giỏ hàng (${_items.length})',
          style: AppTypography.headlineSm(color: AppColors.onSurface),
        ),
        actions: [
          if (_items.isNotEmpty)
            TextButton.icon(
              onPressed: () {
                setState(() => CartManager.instance.clear());
              },
              icon: const Icon(Icons.delete_sweep_rounded, size: 22, color: AppColors.error),
              label: LocalizedText(
                'Xóa tất cả',
                style: AppTypography.labelSm(color: AppColors.outline),
              ),
            ),
        ],
      ),
      body: _items.isEmpty
          ? _buildEmptyCart()
          : Column(
              children: [
                Expanded(
                  child: ListView(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppShapes.gutterMobile,
                      vertical: 8,
                    ),
                    children: [
                      if (_items.any((item) => item.pendingOrders.isEmpty))
                      Container(
                        padding: const EdgeInsets.all(AppShapes.spaceSm),
                        decoration: BoxDecoration(
                          color: AppColors.surfaceContainerLow,
                          borderRadius: AppShapes.radiusDefault,
                          border: Border(
                            left: BorderSide(
                              color: AppColors.primaryContainer,
                              width: 4,
                            ),
                          ),
                        ),
                        child: Row(
                          children: [
                            SizedBox(
                              width: 32,
                              height: 32,
                              child: const Icon(Icons.timer_rounded,
                                  size: 22, color: AppColors.tertiary),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Flexible(
                                        child: LocalizedText(
                                          'Khung giờ biển giới hạn',
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: AppTypography.labelMd(
                                            color: AppColors.onSurface,
                                            fontWeight: FontWeight.w700,
                                          ),
                                        ),
                                      ),
                                      const SizedBox(width: 6),
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                            horizontal: 6, vertical: 1),
                                        decoration: BoxDecoration(
                                          color: AppColors.primaryFixed,
                                          borderRadius:
                                              BorderRadius.circular(8),
                                        ),
                                        child: LocalizedText(
                                          'Chưa giữ chỗ',
                                          style: AppTypography.labelSm(
                                            color: AppColors.primary,
                                          ).copyWith(fontSize: 10),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 2),
                                  LocalizedText(
                                    'Thêm vào giỏ chưa giữ chỗ. Số chỗ có thể thay đổi khi bạn tiếp tục đặt vé.',
                                    style: AppTypography.bodySm(
                                      color: AppColors.onSurfaceVariant,
                                    ).copyWith(fontSize: 11),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),

                      CheckboxListTile(
                        contentPadding: EdgeInsets.zero,
                        controlAffinity: ListTileControlAffinity.leading,
                        title: const LocalizedText('Chọn tất cả'),
                        value: selectable.isNotEmpty && selectable.every((item) => item.isSelected),
                        onChanged: selectable.isEmpty ? null : (value) {
                          for (final item in selectable) {
                            item.isSelected = value == true;
                          }
                          CartManager.instance.saveChanges();
                        },
                      ),
                      for (final group in groups.values) ...[
                        Padding(
                          padding: const EdgeInsets.only(bottom: 8, top: 8),
                          child: Row(children: [
                            const Icon(Icons.storefront_rounded, color: AppColors.secondary),
                            const SizedBox(width: 8),
                            Expanded(child: Text(group.first.service.vendorName,
                              style: AppTypography.labelLg(color: AppColors.onSurface, fontWeight: FontWeight.w700))),
                          ]),
                        ),
                        ...group.map(_buildCartItemCard),
                      ],
                    ],
                  ),
                ),

                // STICKY BOTTOM CHECKOUT SUMMARY BAR
                Container(
                  padding: EdgeInsets.only(
                    left: AppShapes.gutterMobile,
                    right: AppShapes.gutterMobile,
                    top: 12,
                    bottom: MediaQuery.of(context).padding.bottom + 12,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.surfaceContainerLowest,
                    boxShadow: AppShapes.bottomNavShadow,
                    border: Border(
                      top: BorderSide(
                        color: AppColors.borderSubtle.withValues(alpha: 0.8),
                        width: 0.5,
                      ),
                    ),
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Wrap(
                        alignment: WrapAlignment.spaceBetween,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          LocalizedText('Tạm tính ($_selectedCount dịch vụ):',
                            style: AppTypography.bodySm(color: AppColors.onSurfaceVariant)),
                          Text(_formatPrice(_selectedSubtotal),
                            style: AppTypography.headlineMd(color: AppColors.primary)),
                        ],
                      ),
                      const SizedBox(height: 8),
                      AppPillButton(
                        label: 'Tiếp tục đặt chỗ',
                        variant: AppButtonVariant.primary,
                        trailingIcon: Icons.arrow_forward_rounded,
                        onPressed: _selectedCount > 0
                            ? () {
                                Navigator.push(
                                  context,
                                  MaterialPageRoute(
                                    builder: (_) => CheckoutScreen(
                                      selectedItems: _items
                                          .where((i) => i.isSelected && i.pendingOrders.isEmpty)
                                          .toList(),
                                    ),
                                  ),
                                );
                              }
                            : null,
                      ),
                    ],
                  ),
                ),
              ],
            ),
    );
  }

  Widget _buildCartItemCard(CartItemData item) {
    final date = item.slot.date;
    final day = '${date.day.toString().padLeft(2, '0')}/'
        '${date.month.toString().padLeft(2, '0')}/${date.year}';
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(AppShapes.spaceSm),
      decoration: BoxDecoration(
        color: AppColors.surfaceContainerLowest,
        borderRadius: AppShapes.radiusDefault,
        boxShadow: AppShapes.shadowLevel1,
        border: Border.all(color: AppColors.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final orderId in item.pendingOrders)
            TextButton.icon(
              icon: const Icon(Icons.receipt_long_outlined),
              label: const LocalizedText('Kiểm tra đơn và tiếp tục thanh toán'),
              onPressed: () async {
                await Navigator.push<void>(context, MaterialPageRoute(
                  builder: (_) => OrderDetailScreen(orderId: orderId),
                ));
                if (mounted) CartManager.instance.reconcilePayments();
              },
            ),
          // Vendor Header Row
          Row(
            children: [
              Checkbox(
                value: item.isSelected && item.pendingOrders.isEmpty,
                activeColor: AppColors.secondary,
                onChanged: item.pendingOrders.isNotEmpty ? null : (val) {
                  item.isSelected = val ?? false;
                  CartManager.instance.saveChanges();
                },
              ),
              Expanded(child: Text(item.service.name, maxLines: 2,
                overflow: TextOverflow.ellipsis, style: AppTypography.labelMd(
                  color: AppColors.onSurface, fontWeight: FontWeight.w700))),
              IconButton(
                icon: const Icon(Icons.delete_rounded,
                    size: 22, color: AppColors.error),
                splashRadius: 18,
                onPressed: () {
                  setState(() => CartManager.instance.removeItem(item.id));
                },
              ),
            ],
          ),
          const Divider(height: 8),

          // Item Details Row
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Thumbnail
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: SizedBox(
                  width: 72,
                  height: 72,
                  child: (item.service.imageUrls.isEmpty || item.service.imageUrls.first.trim().isEmpty) ? const MissingServiceImage() : Image.network(
                    item.service.imageUrls.first,
                    fit: BoxFit.cover,
                    errorBuilder: (_, _, _) => const MissingServiceImage(),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              // Info
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    for (final option in item.service.options.where((o) => o.id == item.optionId))
                      Text(option.name, style: AppTypography.labelLg(color: AppColors.onSurface)),
                    const SizedBox(height: 2),
                    Row(
                      children: [
                        const Icon(Icons.calendar_today_rounded,
                            size: 22, color: AppColors.tertiary),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            '$day • ${item.slot.startTime} - ${item.slot.endTime}',
                            style: AppTypography.labelSm(
                              color: AppColors.secondary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 2),
                    Row(
                      children: [
                        const Icon(Icons.group_rounded,
                            size: 22, color: AppColors.tertiary),
                        const SizedBox(width: 4),
                        Expanded(
                          child: LocalizedText(
                            item.slot.perPackage
                              ? '${item.quantity} khách • ${item.units} gói × ${_formatPrice(item.effectiveUnitPrice)}'
                              : '${item.quantity} khách • ${_formatPrice(item.effectiveUnitPrice)}/khách',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: AppTypography.bodySm(
                              color: AppColors.onSurfaceVariant,
                            ).copyWith(fontSize: 11),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Wrap(
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: 8,
                      runSpacing: 4,
                      children: [
                        InkWell(
                          onTap: item.pendingOrders.isEmpty ? () => _openChangeSlot(item) : null,
                          borderRadius: BorderRadius.circular(8),
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: AppColors.surfaceContainerHigh,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(Icons.edit_calendar_rounded,
                                    size: 22, color: AppColors.secondary),
                                const SizedBox(width: 4),
                                Flexible(child: LocalizedText(
                                  'Đổi lịch và số khách',
                                  style: AppTypography.labelSm(color: AppColors.secondary),
                                )),
                              ],
                            ),
                          ),
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            if (item.flashSaleId != null &&
                                item.flashSaleId!.isNotEmpty)
                              Container(
                                margin: const EdgeInsets.only(bottom: 2),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFB91C1C),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: const LocalizedText(
                                  'Flash Sale',
                                  style: TextStyle(
                                    color: Colors.white,
                                    fontSize: 9.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            LocalizedText(
                              _formatPrice(item.subtotal),
                              textAlign: TextAlign.right,
                              style: AppTypography.headlineSm(
                                color: AppColors.primary,
                              ),
                            ),
                            if (item.flashSaleId != null &&
                                (item.originalUnitPrice ?? item.service.basePrice) > item.effectiveUnitPrice)
                              Text(
                                _formatPrice(
                                    (item.originalUnitPrice ?? item.service.basePrice) * item.units),
                                style: AppTypography.bodySm(
                                  color: AppColors.outline,
                                ).copyWith(
                                  fontSize: 11,
                                  decoration: TextDecoration.lineThrough,
                                ),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildEmptyCart() {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(AppShapes.gutterMobile),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            SizedBox(
              width: 80,
              height: 80,
              child: const Icon(Icons.shopping_bag_rounded,
                  size: 24, color: AppColors.secondary),
            ),
            const SizedBox(height: 16),
            LocalizedText(
              'Giỏ hàng của bạn đang trống',
              style: AppTypography.headlineSm(color: AppColors.onSurface),
            ),
            const SizedBox(height: 8),
            LocalizedText(
              'Hãy chọn các trải nghiệm biển yêu thích tại Đà Nẵng và thêm vào giỏ để chuẩn bị chuyến đi.',
              textAlign: TextAlign.center,
              style: AppTypography.bodySm(color: AppColors.onSurfaceVariant),
            ),
            const SizedBox(height: 20),
            AppPillButton(
              label: 'Khám phá trải nghiệm ngay',
              variant: AppButtonVariant.primary,
              onPressed: widget.onBack ?? () => Navigator.pop(context),
            ),
          ],
        ),
      ),
    );
  }
}
