import 'package:mobile/core/widgets/app_dialog.dart';
import 'dart:async';
import '../../../../core/auth/auth_session.dart';
import '../../../../core/data/booking_repository.dart';
import '../../../checkout/data/checkout_holds.dart';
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

  final BookingRepository? bookingRepository;

  const CartScreen({super.key, this.onBack, this.bookingRepository});

  @override
  State<CartScreen> createState() => _CartScreenState();
}

class _CartScreenState extends State<CartScreen> with WidgetsBindingObserver {
  Timer? _timer;
  final _clock = ValueNotifier(DateTime.now());
  Map<String, CartHold> _holds = {};
  int _revision = 0;


  late List<CartItemData> _items;

  @override
  void initState() {
    super.initState();
    _items = CartManager.instance.items;
    CartManager.instance.addListener(_cartChanged);
    CartManager.instance.reconcilePayments();
    WidgetsBinding.instance.addObserver(this);
    _refreshHold();
  }

  void _cartChanged() {
    _refreshHold();
    setState(() {});
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _cartChanged();
  }

  String get _customer => AuthSession.instance.profile?['id']?.toString() ?? '';

  Future<void> _refreshHold() async {
    final revision = ++_revision;
    final customer = _customer;
    final holds = CheckoutHolds(
      widget.bookingRepository ?? BookingRepository(),
      customer,
    );
    Map<String, CartHold> verified;
    try {
      verified = await holds.cartHolds(_items);
    } catch (_) {
      verified = {};
    }
    if (!mounted || revision != _revision || customer != _customer) return;
    _timer?.cancel();
    setState(() => _holds = verified);
    _clock.value = DateTime.now();
    if (verified.isEmpty) return;
    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      final now = DateTime.now();
      _clock.value = now;
      if (_customer != customer ||
          _holds.values.any((hold) => !hold.deadline.isAfter(now))) {
        setState(() {
          _holds.removeWhere(
            (_, hold) => _customer != customer || !hold.deadline.isAfter(now),
          );
        });
        if (_holds.isEmpty) timer.cancel();
      }
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    _clock.dispose();
    CartManager.instance.removeListener(_cartChanged);
    super.dispose();
  }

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
    showAppDialog(
      context: context,
      scrollable: false,
      showCloseButton: false,
      builder: (context) {
        return ServiceAvailabilitySheet(
          service: item.service,
          isCartEdit: true,
          initialQuantity: item.quantity,
          initialAllowSplit: item.allowSplit,
          onSaveSplit: (split) {
            if (item.pendingOrders.isEmpty) item.allowSplit = split;
          },
          initialUnits: item.units,
          initialDate: item.slot.date,
          initialSlotId: item.slot.id,
          initialOptionId: item.optionId,
          editingId: item.id,
          onUpdateCart: (newSlot, newGuests, units) {
            if (!mounted ||
                !_items.contains(item) ||
                item.pendingOrders.isNotEmpty) {
              return;
            }
            setState(() {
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
              final promo = ServicePromotionHelper.summarize(
                item.service,
                optionId: item.optionId,
                overrideBasePrice: newSlot.price?.round(),
              );
              item.unitPrice = promo.effectivePrice;
              item.originalUnitPrice =
                  promo.strikethroughPrice ?? promo.basePrice;
              item.flashSaleId = promo.bestFlashSale?.flashSaleId;
              CartManager.instance.saveChanges();
            });
          },
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final held = <CartHold, List<CartItemData>>{};
    final regular = <CartItemData>[];
    for (final item in _items) {
      final hold = _holds[item.id];
      if (hold == null || item.pendingOrders.isNotEmpty) {
        regular.add(item);
      } else {
        held.putIfAbsent(hold, () => []).add(item);
      }
    }
    final selectable = regular.where((i) => i.pendingOrders.isEmpty);
    // Resume a hold with its exact lines. Combining it with other lines
    // would start a different checkout and reserve the same slots again.
    final selection = regular.isEmpty && held.length == 1
        ? held.values.single
        : selectable.where((i) => i.isSelected).toList();
    final subtotal = selection.fold<int>(0, (sum, item) => sum + item.subtotal);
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
          if (regular.isNotEmpty)
            TextButton.icon(
              onPressed: () {
                if (held.isEmpty) {
                  CartManager.instance.clear();
                } else {
                  _items.removeWhere(regular.contains);
                  CartManager.instance.saveChanges();
                }
              },
              icon: const Icon(
                Icons.delete_sweep_rounded,
                size: 22,
                color: AppColors.error,
              ),
              label: LocalizedText(
                held.isEmpty ? 'Xóa tất cả' : 'Xóa mục chưa giữ',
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
                      for (final entry in held.entries)
                        _buildGroup(entry.key, entry.value),
                      if (regular.isNotEmpty) ...[
                        CheckboxListTile(
                          contentPadding: EdgeInsets.zero,
                          controlAffinity: ListTileControlAffinity.leading,
                          title: const LocalizedText('Chọn tất cả'),
                          value:
                              selectable.isNotEmpty &&
                              selectable.every((item) => item.isSelected),
                          onChanged: selectable.isEmpty
                              ? null
                              : (value) {
                                  for (final item in selectable) {
                                    item.isSelected = value == true;
                                  }
                                  CartManager.instance.saveChanges();
                                },
                        ),
                        _buildGroup(null, regular),
                      ],
                    ],
                  ),
                ),

                if (regular.isNotEmpty || held.length == 1)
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
                            LocalizedText(
                              'Tạm tính (${selection.length} dịch vụ):',
                              style: AppTypography.bodySm(
                                color: AppColors.onSurfaceVariant,
                              ),
                            ),
                            Text(
                              _formatPrice(subtotal),
                              style: AppTypography.headlineMd(
                                color: AppColors.primary,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        AppPillButton(
                          label: 'Tiếp tục đặt chỗ',
                          variant: AppButtonVariant.primary,
                          trailingIcon: Icons.arrow_forward_rounded,
                          onPressed: selection.isNotEmpty
                              ? () => _checkout(selection)
                              : null,
                        ),
                      ],
                    ),
                  ),
              ],
            ),
    );
  }

  Future<void> _checkout(List<CartItemData> selection) async {
    await Navigator.push<void>(
      context,
      MaterialPageRoute(
        builder: (_) => CheckoutScreen(
          selectedItems: selection,
          bookingRepository: widget.bookingRepository,
        ),
      ),
    );
    if (mounted) _cartChanged();
  }

  Widget _holdBanner(CartHold hold) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.error.withValues(alpha: 0.07),
        borderRadius: AppShapes.radiusSm,
      ),
      child: Row(
        children: [
          const Icon(Icons.schedule_rounded, size: 18, color: AppColors.error),
          const SizedBox(width: 8),
          Expanded(
            child: LocalizedText(
              'Thời gian giữ chỗ còn lại: ',
              style: AppTypography.bodySm(color: AppColors.error),
            ),
          ),
          ValueListenableBuilder<DateTime>(
            valueListenable: _clock,
            builder: (context, now, _) {
              final seconds =
                  (hold.deadline.difference(now).inMilliseconds / 1000)
                      .ceil()
                      .clamp(0, 999999);
              final minutes = (seconds ~/ 60).toString().padLeft(2, '0');
              final rest = (seconds % 60).toString().padLeft(2, '0');
              return Text(
                '$minutes:$rest',
                style: AppTypography.labelLg(
                  color: AppColors.error,
                  fontWeight: FontWeight.w700,
                ).copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _selectionBox(List<CartItemData> items) {
    final available = items.where((item) => item.pendingOrders.isEmpty);
    return Checkbox(
      activeColor: AppColors.secondary,
      materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
      visualDensity: VisualDensity.compact,
      value: available.isNotEmpty && available.every((item) => item.isSelected),
      onChanged: available.isEmpty
          ? null
          : (value) {
              for (final item in available) {
                item.isSelected = value == true;
              }
              CartManager.instance.saveChanges();
            },
    );
  }

  Widget _buildGroup(CartHold? hold, List<CartItemData> items) {
    final vendors = <String, List<CartItemData>>{};
    for (final item in items) {
      final vendor = item.service.vendorId;
      vendors
          .putIfAbsent(
            vendor.isEmpty ? item.service.vendorName : vendor,
            () => [],
          )
          .add(item);
    }
    final total = items.fold<int>(0, (sum, item) => sum + item.subtotal);
    return Container(
      margin: const EdgeInsets.only(bottom: 16),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.surfaceContainerLowest,
        borderRadius: AppShapes.radiusDefault,
        border: Border.all(color: AppColors.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (hold != null) _holdBanner(hold),
          for (final group in vendors.values) ...[
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 10),
              child: Row(
                children: [
                  if (hold == null)
                    _selectionBox(group)
                  else
                    const Padding(
                      padding: EdgeInsets.only(right: 8),
                      child: Icon(
                        Icons.storefront_outlined,
                        size: 19,
                        color: AppColors.secondary,
                      ),
                    ),
                  Expanded(
                    child: Text(
                      group.first.service.vendorName,
                      style: AppTypography.labelLg(fontWeight: FontWeight.w700),
                    ),
                  ),
                  if (hold == null)
                    LocalizedText(
                      '${group.length} dịch vụ',
                      style: AppTypography.bodySm(
                        color: AppColors.onSurfaceVariant,
                      ),
                    ),
                ],
              ),
            ),
            for (final item in group) ...[
              _buildCartItemCard(item, held: hold != null),
              if (hold != null)
                const Divider(color: AppColors.borderSubtle, height: 24),
            ],
          ],
          if (hold != null)
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 8,
              children: [
                LocalizedText(
                  '${items.length} dịch vụ · ${vendors.length} nhà cung cấp',
                  style: AppTypography.bodySm(
                    color: AppColors.onSurfaceVariant,
                  ),
                ),
                Text(
                  _formatPrice(total),
                  style: AppTypography.labelLg(fontWeight: FontWeight.w700),
                ),
              ],
            ),
          if (hold != null && items.length < _items.length)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: () => _checkout(items),
                child: const LocalizedText('Tiếp tục đặt chỗ'),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildCartItemCard(CartItemData item, {required bool held}) {
    final slot = item.slot;
    final date =
        '${slot.date.day.toString().padLeft(2, '0')}/'
        '${slot.date.month.toString().padLeft(2, '0')}';
    final day = held ? date : '$date/${slot.date.year}';
    String shortTime(String value) =>
        value.length > 5 ? value.substring(0, 5) : value;
    final option = item.service.options
        .where((o) => o.id == item.optionId)
        .firstOrNull;
    final image = item.service.imageUrls.firstOrNull;
    final detail = AppTypography.bodySm(color: AppColors.onSurfaceVariant);
    final sale = item.flashSaleId?.isNotEmpty == true;
    return Container(
      margin: EdgeInsets.only(bottom: held ? 0 : 10),
      padding: held ? EdgeInsets.zero : const EdgeInsets.fromLTRB(2, 8, 8, 4),
      decoration: held
          ? null
          : BoxDecoration(
              border: Border.all(color: AppColors.borderSubtle),
              borderRadius: AppShapes.radiusDefault,
            ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final orderId in item.pendingOrders)
            TextButton.icon(
              icon: const Icon(Icons.receipt_long_outlined),
              label: const LocalizedText('Kiểm tra đơn và tiếp tục thanh toán'),
              onPressed: () async {
                await Navigator.push<void>(
                  context,
                  MaterialPageRoute(
                    builder: (_) => OrderDetailScreen(orderId: orderId),
                  ),
                );
                if (mounted) CartManager.instance.reconcilePayments();
              },
            ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (!held) _selectionBox([item]),
              Padding(
                padding: const EdgeInsets.only(top: 4, right: 10),
                child: ClipRRect(
                  borderRadius: AppShapes.radiusDefault,
                  child: SizedBox.square(
                    dimension: held ? 72 : 68,
                    child: image == null || image.trim().isEmpty
                        ? const MissingServiceImage()
                        : Image.network(
                            image,
                            fit: BoxFit.cover,
                            errorBuilder: (_, _, _) =>
                                const MissingServiceImage(),
                          ),
                  ),
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            item.service.name,
                            style: AppTypography.labelLg(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        if (!held)
                          IconButton(
                            tooltip: MaterialLocalizations.of(
                              context,
                            ).deleteButtonTooltip,
                            visualDensity: VisualDensity.compact,
                            icon: const Icon(
                              Icons.delete_rounded,
                              size: 19,
                              color: AppColors.onSurfaceVariant,
                            ),
                            onPressed: () =>
                                CartManager.instance.removeItem(item.id),
                          ),
                      ],
                    ),
                    if (option != null &&
                        option.name.isNotEmpty &&
                        option.name != item.service.name)
                      Text(option.name, style: detail),
                    LocalizedText(
                      slot.perPackage
                          ? '${item.units} gói · ${item.quantity} khách'
                          : '${item.quantity} khách',
                      style: detail,
                    ),
                    Text(
                      held
                          ? '$day · ${shortTime(slot.startTime)} – ${shortTime(slot.endTime)}'
                          : '$day • ${shortTime(slot.startTime)} - ${shortTime(slot.endTime)}',
                      style: detail,
                    ),
                    if (sale)
                      const LocalizedText(
                        'Flash Sale',
                        style: TextStyle(color: AppColors.error),
                      ),
                    if (sale &&
                        (item.originalUnitPrice ?? item.service.basePrice) >
                            item.effectiveUnitPrice)
                      Text(
                        _formatPrice(
                          (item.originalUnitPrice ?? item.service.basePrice) *
                              item.units,
                        ),
                        style: detail.copyWith(
                          decoration: TextDecoration.lineThrough,
                        ),
                      ),
                    SizedBox(
                      width: double.infinity,
                      child: Wrap(
                        alignment: WrapAlignment.spaceBetween,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        spacing: 6,
                        children: [
                          Text(
                            _formatPrice(item.subtotal),
                            style: AppTypography.labelLg(
                              color: AppColors.primary,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          if (item.pendingOrders.isEmpty)
                            TextButton(
                              style: TextButton.styleFrom(
                                foregroundColor: AppColors.secondary,
                                padding: EdgeInsets.zero,
                              ),
                              onPressed: () => _openChangeSlot(item),
                              child: const LocalizedText('Chỉnh sửa'),
                            ),
                        ],
                      ),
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
