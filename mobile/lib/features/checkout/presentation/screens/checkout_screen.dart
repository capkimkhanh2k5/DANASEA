import 'dart:async';
import 'package:mobile/core/l10n/app_localizations.dart';
import 'package:flutter/material.dart';
import '../../../../core/auth/auth_session.dart';
import '../../../../core/data/order_repository.dart';
import '../../../../core/data/booking_repository.dart';
import '../../../../core/data/catalog_repository.dart';
import '../../../../core/data/payment_repository.dart';
import '../../../../core/models/danasea_models.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';
import '../../../../core/utils/service_promotion_helper.dart';
import '../../../../shared/widgets/app_pill_button.dart';
import '../../../cart/presentation/screens/cart_screen.dart';
import 'payment_result_screen.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

class CheckoutScreen extends StatefulWidget {
  final List<CartItemData> selectedItems;
  final MasterOrderModel? masterOrder;
  final String? orderId;
  final String? bookingId;
  final BookingHold? hold;

  const CheckoutScreen({
    super.key,
    this.selectedItems = const [],
    this.masterOrder,
    this.orderId,
    this.bookingId,
    this.hold,
  });

  @override
  State<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends State<CheckoutScreen> {
  final OrderRepository _orderRepository = OrderRepository();
  final BookingRepository _bookingRepository = BookingRepository();
  BookingHold? _cartHold;
  bool _cartHoldUncertain = false;
  final String _cartOrderKey = OrderRepository.generateIdempotencyKey('cart');
  final PaymentRepository _paymentRepository = PaymentRepository();

  PaymentProvider _selectedProvider = PaymentProvider.vnpay;
  List<PaymentProvider> _availableProviders = const [
    PaymentProvider.vnpay,
    PaymentProvider.paypal,
  ];
  bool _waiverAccepted = false;
  final TextEditingController _discountController = TextEditingController();

  MasterOrderModel? _order;
  DiscountPreviewResult? _discountPreview;
  List<OrderPaymentRecord> _existingPayments = const [];
  bool _loadingOrder = false;
  bool _previewingDiscount = false;
  bool _acceptingWaiver = false;
  bool _submitting = false;
  final Set<PaymentProvider> _uncertainProviders = <PaymentProvider>{};
  final Map<PaymentProvider, String> _idempotencyKeys =
      <PaymentProvider, String>{};
  String? _error;
  Timer? _countdownTimer;
  Duration _holdRemaining = Duration.zero;

  String? get _targetOrderId => _order?.id ?? widget.orderId ?? widget.masterOrder?.id;
  String? get _targetBookingId => _cartHold?.id ?? widget.bookingId ?? _order?.bookingId;

  @override
  void initState() {
    super.initState();
    _cartHold = widget.hold;
    _order = widget.masterOrder;
    if (_order != null) {
      _waiverAccepted = _order!.subOrders.every(
        (s) => !s.waiverRequired || s.waiverAccepted,
      );
    }
    _initHoldCountdown();
    _loadAvailableProviders();
    if ((_targetOrderId?.isNotEmpty ?? false) ||
        (_cartHold == null && widget.selectedItems.isNotEmpty)) {
      _loadOrderAndPaymentStatus();
    }
  }

  bool _loadingProviders = false;
  bool _providerError = false;

  Future<void> _loadAvailableProviders() async {
    if (_loadingProviders) return;
    setState(() { _loadingProviders=true; _providerError=false; });
    try {
      final providers=await _paymentRepository.getAvailableProviders();
      if (!mounted) return;
      _availableProviders=providers;
      _providerError=providers.isEmpty;
      if (providers.isNotEmpty && !providers.contains(_selectedProvider)) {
        _selectedProvider=providers.first;
      }
    } catch (_) {
      _availableProviders=const [];
      _providerError=true;
    } finally {
      if(mounted)setState(()=>_loadingProviders=false);
    }
  }

  DateTime? get _deadline =>
      _order?.paymentDeadline ?? _cartHold?.expiresAt;

  bool get _expired => (_deadline?.difference(DateTime.now()).inSeconds ?? 1) <= 0;

  bool get _canCheckout => !_loadingOrder && !_previewingDiscount && !_expired &&
      (_order?.status == MasterOrderStatus.pendingPayment ||
          (_targetOrderId == null && _cartHold?.status == 'HOLD' && _cartHold!.id.isNotEmpty && _deadline != null));

  bool get _canDiscount => _canCheckout && _order == null && (_targetBookingId?.isNotEmpty ?? false);

  void _initHoldCountdown() {
    _countdownTimer?.cancel();
    final deadline = _deadline;
    if (deadline == null) return;
    void update() {
      final remaining = deadline.difference(DateTime.now());
      _holdRemaining = remaining.isNegative ? Duration.zero : remaining;
    }
    update();
    if (_expired) return;
    _countdownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (mounted) setState(update);
      if (!mounted || _expired) timer.cancel();
    });
  }

  String _formatCountdown(Duration d) {
    if (d.isNegative || d.inSeconds <= 0) return '00:00';
    final minutes = d.inMinutes;
    final seconds = d.inSeconds % 60;
    return '${minutes.toString().padLeft(2, '0')}:${seconds.toString().padLeft(2, '0')}';
  }

  @override
  void dispose() {
    _countdownTimer?.cancel();
    _discountController.dispose();
    super.dispose();
  }

  Future<void> _loadOrderAndPaymentStatus() async {
    if (_loadingOrder) return;
    if (_targetOrderId == null && widget.selectedItems.isNotEmpty) {
      await _prepareHold();
      return;
    }
    final targetId = _targetOrderId;
    if (targetId == null || targetId.isEmpty) return;
    setState(() {
      _loadingOrder = true;
      _error = null;
    });
    try {
      PaymentRepository.validateOrderId(targetId);
      final results = await Future.wait<dynamic>([
        _orderRepository.detail(targetId),
        _paymentRepository.getOrderStatus(targetId),
      ]);
      if (!mounted) return;
      final loadedOrder = results[0] as MasterOrderModel;
      final payments = results[1] as List<OrderPaymentRecord>;
      setState(() {
        _order = loadedOrder;
        _existingPayments = payments;
        _waiverAccepted = loadedOrder.subOrders.every(
          (s) => !s.waiverRequired || s.waiverAccepted,
        );
      });
      _initHoldCountdown();
    } on AuthFailure catch (e) {
      if (mounted) {
        setState(() => _error = e.message);
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => _error = 'Không tải được thông tin đơn hàng để thanh toán.',
        );
      }
    } finally {
      if (mounted) {
        setState(() => _loadingOrder = false);
      }
    }
  }

  Future<void> _prepareHold() async {
    setState(() {
      _loadingOrder = true;
      _error = null;
    });
    try {
      if (_cartHoldUncertain) {
        throw AuthFailure('Chưa xác định được kết quả giữ chỗ. Vui lòng kiểm tra mục Đặt chỗ của tôi trước khi thử lại.');
      }
      if (_cartHold == null) {
        final items = widget.selectedItems.map((item) {
          final optionId = item.optionId;
          if (optionId == null || optionId.isEmpty) {
            throw AuthFailure('Vui lòng chọn lại gói dịch vụ và khung giờ trong giỏ hàng.');
          }
          return <String, dynamic>{
            'slotId': item.slot.id,
            'optionId': optionId,
            'quantity': item.quantity,
            'participantsCount': item.quantity,
            'allowSplit': item.allowSplit,
            if (item.flashSaleId != null && item.flashSaleId!.isNotEmpty)
              'flashSaleId': item.flashSaleId,
          };
        }).toList();
        try {
          _cartHold = await _bookingRepository.holdItems(
            items,
            idempotencyKey: 'hold_${_cartOrderKey}',
          );
        } on AuthFailure catch (e) {
          _cartHoldUncertain = e is! SlotSafetyFailure && (e.status == 0 || e.status >= 500);
          rethrow;
        } catch (_) {
          _cartHoldUncertain = true;
          rethrow;
        }
      }
      if (!mounted) return;
      if (_cartHold!.status != 'HOLD' || _cartHold!.id.isEmpty || _cartHold!.expiresAt == null) {
        throw AuthFailure('Lượt đặt không còn ở trạng thái giữ chỗ.');
      }
      _initHoldCountdown();
    } on AuthFailure catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Không thể tạo đơn hàng từ giỏ hàng. Vui lòng kiểm tra mục Đặt chỗ của tôi.');
    } finally {
      if (mounted) setState(() => _loadingOrder = false);
    }
  }

  int get _flashSaleSavings {
    return widget.selectedItems.fold(0, (sum, item) {
      return sum +
          ServicePromotionHelper.computeItemFlashSaleSavings(
            service: item.service,
            effectiveUnitPrice: item.effectiveUnitPrice,
            quantity: item.quantity,
            optionId: item.optionId,
            flashSaleId: item.flashSaleId,
            originalUnitPrice: item.originalUnitPrice,
          );
    });
  }

  int get _subtotal {
    if (_discountPreview?.valid == true) {
      return _discountPreview!.originalTotalAmount.round();
    }
    if (_cartHold != null && _order == null) {
      return _cartHold!.totalAmount.round();
    }
    if (_order != null) {
      return _order!.subtotalAmount;
    }
    return widget.selectedItems.fold(0, (sum, item) => sum + item.subtotal);
  }

  int get _discountAmount {
    if (_discountPreview?.valid == true) {
      return _discountPreview!.totalDiscountAmount.round();
    }
    if (_order != null) {
      return _order!.discountAmount;
    }
    return 0;
  }

  int get _finalTotal {
    if (_discountPreview?.valid == true) {
      return _discountPreview!.finalPayableAmount.round();
    }
    if (_order != null) {
      return _order!.totalAmount;
    }
    return (_subtotal - _discountAmount).clamp(0, 999999999);
  }

  String _formatPrice(num price) {
    final str = price.round().toString();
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

  Future<List<PublicVendorPromotionModel>> _loadOrderVendorPromotions() async {
    final seen = <String>{};
    final promos = <PublicVendorPromotionModel>[];
    for (final item in widget.selectedItems) {
      for (final p in item.service.vendorPromotions) {
        if (seen.add(p.code.toUpperCase())) {
          promos.add(p);
        }
      }
    }
    if (promos.isEmpty && _order != null) {
      final catalog = CatalogRepository();
      final serviceIds = _order!.subOrders.map((s) => s.serviceId).toSet();
      for (final sid in serviceIds) {
        try {
          final srv = await catalog.detail(sid);
          for (final p in srv.vendorPromotions) {
            if (seen.add(p.code.toUpperCase())) {
              promos.add(p);
            }
          }
        } catch (_) {}
      }
    }
    return promos;
  }

  Future<void> _openVoucherWalletSheet() async {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) {
        return Container(
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 32),
          decoration: const BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: AppColors.outline.withValues(alpha: 0.3),
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  const Icon(
                    Icons.wallet_giftcard_rounded,
                    color: AppColors.secondary,
                    size: 24,
                  ),
                  const SizedBox(width: 10),
                  LocalizedText(
                    'Ví voucher của tôi',
                    style: AppTypography.headlineSm(
                      color: AppColors.onSurface,
                    ).copyWith(fontWeight: FontWeight.w700),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              LocalizedText(
                'Chọn mã giảm giá từ nhà cung cấp hoặc voucher cá nhân có sẵn để áp dụng.',
                style: AppTypography.bodySm(color: AppColors.onSurfaceVariant),
              ),
              const SizedBox(height: 16),
              FutureBuilder<List<dynamic>>(
                future: Future.wait<dynamic>([
                  _loadOrderVendorPromotions(),
                  _orderRepository.getMyDiscountCodes(),
                ]),
                builder: (context, snapshot) {
                  if (snapshot.connectionState == ConnectionState.waiting) {
                    return const Center(
                      child: Padding(
                        padding: EdgeInsets.all(24),
                        child: CircularProgressIndicator(),
                      ),
                    );
                  }
                  final shopPromos = (snapshot.data?[0]
                          as List<PublicVendorPromotionModel>?) ??
                      const [];
                  final personalList =
                      (snapshot.data?[1] as List<CustomerDiscountCode>?) ??
                          const [];
                  if (shopPromos.isEmpty && personalList.isEmpty) {
                    return Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(vertical: 24, horizontal: 16),
                      decoration: BoxDecoration(
                        color: AppColors.surfaceContainerLow,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Column(
                        children: [
                          const Icon(Icons.confirmation_number_outlined, size: 36, color: AppColors.outline),
                          const SizedBox(height: 8),
                          LocalizedText(
                            'Bạn chưa có mã ưu đãi cá nhân nào trong ví.',
                            style: AppTypography.bodySm(color: AppColors.onSurfaceVariant),
                          ),
                        ],
                      ),
                    );
                  }
                  return ConstrainedBox(
                    constraints: BoxConstraints(
                      maxHeight: MediaQuery.of(context).size.height * 0.55,
                    ),
                    child: ListView(
                      shrinkWrap: true,
                      children: [
                        if (shopPromos.isNotEmpty) ...[
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: LocalizedText(
                              'Mã giảm giá từ Nhà cung cấp',
                              style: AppTypography.labelMd(
                                color: AppColors.primary,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          for (final promo in shopPromos) ...[
                            InkWell(
                              onTap: () {
                                Navigator.pop(ctx);
                                _discountController.text = promo.code;
                                _applyDiscount();
                              },
                              borderRadius: BorderRadius.circular(12),
                              child: Container(
                                margin: const EdgeInsets.only(bottom: 10),
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: AppColors.surfaceContainerLowest,
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(
                                    color: AppColors.primary.withValues(alpha: 0.35),
                                  ),
                                ),
                                child: Row(
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.all(10),
                                      decoration: BoxDecoration(
                                        color: AppColors.primary.withValues(alpha: 0.1),
                                        borderRadius: BorderRadius.circular(8),
                                      ),
                                      child: const Icon(Icons.storefront_rounded, color: AppColors.primary, size: 22),
                                    ),
                                    const SizedBox(width: 12),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            promo.code,
                                            style: AppTypography.labelMd(
                                              color: AppColors.onSurface,
                                              fontWeight: FontWeight.w800,
                                            ),
                                          ),
                                          const SizedBox(height: 2),
                                          Text(
                                            promo.discountType == 'PERCENTAGE'
                                                ? 'Giảm ${promo.discountValue.toInt()}%${promo.maxDiscountAmount != null ? ' (tối đa ${_formatPrice(promo.maxDiscountAmount!)})' : ''}'
                                                : 'Giảm ${_formatPrice(promo.discountValue)}',
                                            style: AppTypography.bodySm(
                                              color: AppColors.primary,
                                            ).copyWith(fontSize: 11, fontWeight: FontWeight.w600),
                                          ),
                                          if (promo.minOrderAmount != null && promo.minOrderAmount! > 0)
                                            Text(
                                              'Đơn tối thiểu ${_formatPrice(promo.minOrderAmount!)}',
                                              style: AppTypography.bodySm(
                                                color: AppColors.onSurfaceVariant,
                                              ).copyWith(fontSize: 10.5),
                                            ),
                                        ],
                                      ),
                                    ),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                      decoration: BoxDecoration(
                                        color: AppColors.primary,
                                        borderRadius: BorderRadius.circular(8),
                                      ),
                                      child: const Text(
                                        'Dùng ngay',
                                        style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                          const SizedBox(height: 6),
                        ],
                        if (personalList.isNotEmpty) ...[
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: LocalizedText(
                              'Voucher cá nhân',
                              style: AppTypography.labelMd(
                                color: AppColors.secondary,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          for (final item in personalList)
                            InkWell(
                              onTap: () {
                                Navigator.pop(ctx);
                                _discountController.text = item.code;
                                _applyDiscount();
                              },
                              borderRadius: BorderRadius.circular(12),
                              child: Container(
                                margin: const EdgeInsets.only(bottom: 10),
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: AppColors.surfaceContainerLowest,
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(color: AppColors.secondary.withValues(alpha: 0.3)),
                                ),
                                child: Row(
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.all(10),
                                      decoration: BoxDecoration(
                                        color: AppColors.secondary.withValues(alpha: 0.1),
                                        borderRadius: BorderRadius.circular(8),
                                      ),
                                      child: const Icon(Icons.discount_rounded, color: AppColors.secondary, size: 22),
                                    ),
                                    const SizedBox(width: 12),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            item.code,
                                            style: AppTypography.labelMd(
                                              color: AppColors.onSurface,
                                              fontWeight: FontWeight.w800,
                                            ),
                                          ),
                                          const SizedBox(height: 2),
                                          Text(
                                            item.discountType == 'PERCENTAGE'
                                                ? 'Giảm ${item.discountValue}% (tối đa ${_formatPrice(item.maxDiscountAmount)})'
                                                : 'Giảm ${_formatPrice(item.discountValue)}',
                                            style: AppTypography.bodySm(
                                              color: AppColors.primary,
                                            ).copyWith(fontSize: 11, fontWeight: FontWeight.w600),
                                          ),
                                        ],
                                      ),
                                    ),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                      decoration: BoxDecoration(
                                        color: AppColors.secondary,
                                        borderRadius: BorderRadius.circular(8),
                                      ),
                                      child: const Text(
                                        'Dùng ngay',
                                        style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                        ],
                      ],
                    ),
                  );
                },
              ),
            ],
          ),
        );
      },
    );
  }

  String _friendlyDiscountError(String raw) {
    final upper = raw.toUpperCase();
    if (upper.contains('FLASH_SALE_VOUCHER_STACKING_NOT_ALLOWED')) {
      return 'Mã ưu đãi toàn sàn không áp dụng cộng dồn với Flash Sale. Bạn có thể dùng mã giảm giá của nhà cung cấp hoặc voucher đền bù.';
    }
    if (upper.contains('DISCOUNT_EXCEEDS_VENDOR_RECEIVABLE')) {
      return 'Giá trị mã giảm giá vượt quá giới hạn áp dụng của nhà cung cấp cho đơn Flash Sale này.';
    }
    if (upper.contains('DISCOUNT_ZERO_PAYABLE_UNSUPPORTED')) {
      return 'Mã giảm giá không thể giảm 100% giá trị đơn hàng về 0 đ.';
    }
    return raw;
  }

  Future<void> _applyDiscount() async {
    if (!_canDiscount || _previewingDiscount || _submitting) return;
    final code = _discountController.text.trim();
    if (code.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: LocalizedText('Vui lòng nhập mã giảm giá để kiểm tra.'),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }
    final bookingId = _targetBookingId;
    if (bookingId == null || bookingId.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: LocalizedText(
            'Không tìm thấy mã giữ chỗ (bookingId) để xem trước mã giảm giá.',
          ),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }
    setState(() {
      _previewingDiscount = true;
      _discountPreview = null;
      _error = null;
    });
    try {
      final preview = await _orderRepository.previewDiscount(
        bookingId: bookingId,
        code: code,
      );
      if (!mounted || _expired) return;
      setState(() {
        _discountPreview = preview;
      });
      if (preview.valid) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: LocalizedText(
              preview.message ??
                  'Áp dụng mã ${preview.code} (-${_formatPrice(preview.totalDiscountAmount)})!',
            ),
            backgroundColor: AppColors.secondary,
          ),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: LocalizedText(
              _friendlyDiscountError(
                preview.message ?? 'Mã giảm giá không hợp lệ hoặc đã hết hạn.',
              ),
            ),
            backgroundColor: AppColors.error,
          ),
        );
      }
    } on AuthFailure catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: LocalizedText(_friendlyDiscountError(e.message)),
          backgroundColor: AppColors.error,
        ),
      );
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: LocalizedText('Không thể kiểm tra mã giảm giá. Vui lòng thử lại.'),
          backgroundColor: AppColors.error,
        ),
      );
    } finally {
      if (mounted) {
        setState(() => _previewingDiscount = false);
      }
    }
  }

  Future<void> _submitCheckout() async {
    if (_submitting || !_canCheckout) return;
    if (_order == null) {
      setState(() {
        _submitting = true;
        _error = null;
      });
      try {
        final preview = _discountPreview;
        final order = await _orderRepository.createOrder(
          bookingId: _cartHold!.id,
          idempotencyKey: _cartOrderKey,
          discountCode: preview?.valid == true
              ? (preview!.code.isEmpty ? _discountController.text.trim() : preview.code)
              : null,
        );
        if (!mounted) return;
        _order = order;
        _discountPreview = null;
        _initHoldCountdown();
        final needsWaiver = order.subOrders.any(
          (s) => s.waiverRequired && !s.waiverAccepted,
        );
        if (!needsWaiver) _waiverAccepted = true;
        if (order.totalAmount != (preview?.valid == true
            ? preview!.finalPayableAmount.round()
            : _cartHold!.totalAmount.round())) {
          _error = 'Tổng tiền đã thay đổi. Vui lòng kiểm tra lại trước khi thanh toán.';
          return;
        }
      } on AuthFailure catch (e) {
        if (mounted) _error = e.message;
        return;
      } catch (_) {
        if (mounted) _error = 'Không thể tạo đơn hàng. Vui lòng kiểm tra mục Đặt chỗ của tôi.';
        return;
      } finally {
        if (mounted) setState(() => _submitting = false);
      }
    }
    if (mounted) await _processPayment();
  }

  Future<void> _processPayment() async {
    if (_submitting || !_canCheckout) return;
    if (_uncertainProviders.contains(_selectedProvider)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: LocalizedText(
            'Chưa xác định được kết quả tạo thanh toán trước đó. Vui lòng bấm làm mới trạng thái thanh toán trước khi thử lại.',
          ),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }

    final order = _order;
    if (order == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: LocalizedText(
            'Cần có đơn hàng thực tế từ giữ chỗ để khởi tạo thanh toán trên máy chủ.',
          ),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }

    if (order.status == MasterOrderStatus.paid ||
        order.status == MasterOrderStatus.partiallyCompleted ||
        order.status == MasterOrderStatus.completed) {
      Navigator.pushReplacement(
        context,
        MaterialPageRoute(
          builder: (_) => PaymentResultScreen(
            masterOrder: order,
            provider: _selectedProvider,
            isSuccess: true,
            initialPayment: _existingPayments.isNotEmpty
                ? _existingPayments.first
                : null,
          ),
        ),
      );
      return;
    }

    if (!_waiverAccepted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: LocalizedText(
            'Vui lòng xác nhận Cam kết miễn trừ trách nhiệm trước khi thanh toán.',
          ),
          backgroundColor: AppColors.primary,
        ),
      );
      return;
    }

    final idempotencyKey = _idempotencyKeys.putIfAbsent(
      _selectedProvider,
      () => PaymentRepository.generateIdempotencyKey('pay'),
    );

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      final langCode =
          Localizations.localeOf(context).languageCode.toUpperCase() == 'EN'
              ? 'EN'
              : 'VI';
      final pendingWaivers = order.subOrders
          .where((s) => s.waiverRequired && !s.waiverAccepted)
          .toList();
      if (pendingWaivers.isNotEmpty) {
        for (final sub in pendingWaivers) {
          await _orderRepository.acceptSubOrderWaiver(
            subOrderId: sub.id,
            version: sub.waiverVersion ?? 1,
            language: langCode,
          );
        }
        final refreshed = await _orderRepository.detail(order.id);
        if (mounted) {
          setState(() => _order = refreshed);
        }
      }

      final intent = await _paymentRepository.createIntent(
        orderId: order.id,
        provider: _selectedProvider,
        idempotencyKey: idempotencyKey,
      );
      OrderPaymentRecord? detail;
      try {
        detail = await _paymentRepository.getPaymentDetail(intent.paymentId);
      } catch (_) {}

      if (!mounted) return;
      final confirmedSuccess =
          detail?.status.toUpperCase() == 'SUCCESS' ||
          intent.status.toUpperCase() == 'SUCCESS';

      // Nếu là thanh toán qua link (PayPal, VNPay, v.v.), chuyển hướng trực tiếp sang Chrome và không cần hiện trang kết quả
      final redirectUrl = (detail?.paymentUrl != null && detail!.paymentUrl!.trim().isNotEmpty)
          ? detail.paymentUrl!.trim()
          : (intent.hasRedirectUrl ? intent.paymentReference.trim() : null);

      if (redirectUrl != null &&
          (redirectUrl.startsWith('http://') || redirectUrl.startsWith('https://')) &&
          !confirmedSuccess) {
        try {
          final uri = Uri.parse(redirectUrl);
          final launched = await launchUrl(
            uri,
            mode: LaunchMode.externalApplication,
          );
          if (!launched) {
            Clipboard.setData(ClipboardData(text: redirectUrl));
            if (mounted) {
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(
                  content: LocalizedText(
                    'Không thể tự mở trình duyệt. Đã sao chép liên kết thanh toán!',
                  ),
                  backgroundColor: AppColors.secondary,
                ),
              );
            }
          }
        } catch (_) {
          Clipboard.setData(ClipboardData(text: redirectUrl));
          if (mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(
                content: LocalizedText(
                  'Đã sao chép liên kết thanh toán vào bộ nhớ tạm!',
                ),
                backgroundColor: AppColors.secondary,
              ),
            );
          }
        }

        if (!mounted) return;
        // Sau khi điều hướng sang bên thứ 3 thì mở trang chờ thanh toán
        await Navigator.pushReplacement(
          context,
          MaterialPageRoute(
            builder: (_) => PaymentResultScreen(
              masterOrder: order,
              provider: _selectedProvider,
              isSuccess: false,
              paymentIntent: intent,
              initialPayment: detail,
              paymentId: intent.paymentId,
            ),
          ),
        );
        return;
      }

      await Navigator.pushReplacement(
        context,
        MaterialPageRoute(
          builder: (_) => PaymentResultScreen(
            masterOrder: order,
            provider: _selectedProvider,
            isSuccess: confirmedSuccess,
            paymentIntent: intent,
            initialPayment: detail,
            paymentId: intent.paymentId,
          ),
        ),
      );
    } on AuthFailure catch (e) {
      if (!mounted) return;
      String message = e.message;
      final payload = e.payload;
      if (payload != null &&
          payload['code']?.toString() == 'WAIVER_ACCEPTANCE_REQUIRED') {
        final missing = payload['missingSubOrders'];
        if (missing is List && missing.isNotEmpty) {
          final names = missing
              .whereType<Map<String, dynamic>>()
              .map((m) => m['serviceName']?.toString() ?? m['subOrderId']?.toString() ?? '')
              .where((s) => s.isNotEmpty)
              .join(', ');
          if (names.isNotEmpty) {
            message = '$message ($names)';
          }
        }
      }
      setState(() {
        _error = message;
        if (e.status == 0 || e.status >= 500) {
          _uncertainProviders.add(_selectedProvider);
        }
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: LocalizedText(message),
          backgroundColor: AppColors.error,
        ),
      );
    } catch (_) {
      if (!mounted) return;
      const msg =
          'Chưa xác định được kết quả khởi tạo thanh toán. Vui lòng kiểm tra trạng thái đơn hàng trước khi thử lại.';
      setState(() {
        _error = msg;
        _uncertainProviders.add(_selectedProvider);
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: LocalizedText(msg),
          backgroundColor: AppColors.error,
        ),
      );
    } finally {
      if (mounted) {
        setState(() => _submitting = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final profile = AuthSession.instance.profile;
    final fullName = (profile?['fullName']?.toString() ?? '').trim();
    final email = (profile?['email']?.toString() ?? '').trim();
    final phone = (profile?['phone']?.toString() ?? '').trim();
    final order = _order;
    final itemCount = order != null
        ? order.subOrders.length
        : widget.selectedItems.length;

    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back, color: AppColors.onSurface),
          onPressed: _submitting
              ? null
              : () {
                  FocusManager.instance.primaryFocus?.unfocus();
                  Navigator.pop(context);
                },
        ),
        title: LocalizedText(
          'Thanh toán',
          style: AppTypography.headlineSm(color: AppColors.onSurface),
        ),
        centerTitle: true,
        actions: [
          if (_targetOrderId != null || widget.selectedItems.isNotEmpty)
            IconButton(
              icon: const Icon(Icons.refresh, color: AppColors.secondary),
              onPressed: (_loadingOrder || _submitting)
                  ? null
                  : () {
                      _uncertainProviders.clear();
                      _loadOrderAndPaymentStatus();
                    },
            )
          else
            const Padding(
              padding: EdgeInsets.only(right: 16),
              child: Icon(Icons.lock_outline, color: AppColors.secondary),
            ),
        ],
      ),
      body: _loadingOrder && order == null
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              padding: const EdgeInsets.all(AppShapes.gutterMobile),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // 1. COUNTDOWN INVENTORY LOCK BANNER (Trải nghiệm FOMO trực quan, không dùng mã kỹ thuật)
                  if (_deadline != null)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 12,
                    ),
                    decoration: BoxDecoration(
                      color: _holdRemaining.inMinutes < 3
                          ? const Color(0xFFFFF3E0)
                          : const Color(0xFFE6F4F1),
                      borderRadius: AppShapes.radiusDefault,
                      border: Border.all(
                        color: _holdRemaining.inMinutes < 3
                            ? const Color(0xFFFFB74D)
                            : const Color(0xFF80CBC4).withValues(alpha: 0.6),
                        width: 1,
                      ),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.center,
                      children: [
                        Container(
                          width: 36,
                          height: 36,
                          decoration: BoxDecoration(
                            color: _holdRemaining.inMinutes < 3
                                ? const Color(0xFFFF9800)
                                : AppColors.secondary,
                            shape: BoxShape.circle,
                          ),
                          child: const Icon(
                            Icons.timer_outlined,
                            size: 20,
                            color: Colors.white,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  LocalizedText(
                                    'Thời gian giữ chỗ còn lại: ',
                                    style: AppTypography.labelMd(
                                      color: AppColors.onSurface,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  Text(
                                    _formatCountdown(_holdRemaining),
                                    style: TextStyle(
                                      color: _holdRemaining.inMinutes < 3
                                          ? const Color(0xFFD32F2F)
                                          : AppColors.secondary,
                                      fontSize: 15,
                                      fontWeight: FontWeight.w900,
                                      letterSpacing: 0.5,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 3),
                              LocalizedText(
                                _expired ? 'Đã hết thời gian giữ chỗ. Vui lòng đặt lại.' : '(Chỗ của bạn đang được ưu tiên bảo lưu. Vui lòng thanh toán trước khi hết giờ).',
                                style: AppTypography.bodySm(
                                  color: AppColors.onSurfaceVariant,
                                ).copyWith(
                                  fontSize: 11.5,
                                  fontStyle: FontStyle.italic,
                                  height: 1.25,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(AppShapes.spaceSm),
                      decoration: BoxDecoration(
                        color: AppColors.errorContainer,
                        borderRadius: AppShapes.radiusDefault,
                      ),
                      child: LocalizedText(
                        _error!,
                        style: AppTypography.bodySm(color: AppColors.error),
                      ),
                    ),
                  ],
                  const SizedBox(height: 16),

                  // 2. CUSTOMER INFO CARD
                  Container(
                    padding: const EdgeInsets.all(AppShapes.spaceSm),
                    decoration: BoxDecoration(
                      color: AppColors.surfaceContainerLowest,
                      borderRadius: AppShapes.radiusDefault,
                      border: Border.all(color: AppColors.borderSubtle),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Row(
                                children: [
                                  const Icon(
                                    Icons.badge_outlined,
                                    size: 18,
                                    color: AppColors.secondary,
                                  ),
                                  const SizedBox(width: 6),
                                  Flexible(
                                    child: LocalizedText(
                                      'Thông tin người đặt',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: AppTypography.labelLg(
                                        color: AppColors.onSurface,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
                            LocalizedText(
                              'Từ hồ sơ',
                              style: AppTypography.labelSm(
                                color: AppColors.secondary,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: AppColors.surfaceContainerLow,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Column(
                            children: [
                              _buildContactRow(
                                Icons.person,
                                fullName.isNotEmpty
                                    ? fullName
                                    : (order != null
                                          ? '#${order.customerId}'
                                          : 'Khách hàng DANASEA'),
                              ),
                              if (phone.isNotEmpty) ...[
                                const SizedBox(height: 6),
                                _buildContactRow(Icons.phone, phone),
                              ],
                              if (email.isNotEmpty) ...[
                                const SizedBox(height: 6),
                                _buildContactRow(Icons.email, email),
                              ],
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),

                  // 3. ORDER SUMMARY BY PROVIDER
                  Container(
                    padding: const EdgeInsets.all(AppShapes.spaceSm),
                    decoration: BoxDecoration(
                      color: AppColors.surfaceContainerLowest,
                      borderRadius: AppShapes.radiusDefault,
                      border: Border.all(color: AppColors.borderSubtle),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Row(
                                children: [
                                  const Icon(
                                    Icons.sailing,
                                    size: 18,
                                    color: AppColors.secondary,
                                  ),
                                  const SizedBox(width: 6),
                                  Flexible(
                                    child: LocalizedText(
                                      'Tóm tắt dịch vụ biển',
                                      overflow: TextOverflow.ellipsis,
                                      style: AppTypography.labelLg(
                                        color: AppColors.onSurface,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
                            LocalizedText(
                              '$itemCount dịch vụ',
                              style: AppTypography.labelSm(
                                color: AppColors.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        if (order != null)
                          ...order.subOrders.map((sub) {
                            return Container(
                              margin: const EdgeInsets.only(bottom: 8),
                              padding: const EdgeInsets.all(8),
                              decoration: BoxDecoration(
                                color: AppColors.surfaceContainerLow,
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Row(
                                children: [
                                  ClipRRect(
                                    borderRadius: BorderRadius.circular(6),
                                    child: SizedBox(
                                      width: 48,
                                      height: 48,
                                      child: sub.serviceImageUrl.isNotEmpty
                                          ? Image.network(
                                              sub.serviceImageUrl,
                                              fit: BoxFit.cover,
                                              errorBuilder: (_, _, _) =>
                                                  Container(
                                                    color: AppColors
                                                        .surfaceContainerHigh,
                                                    child: const Icon(
                                                      Icons.sailing,
                                                      size: 20,
                                                      color:
                                                          AppColors.secondary,
                                                    ),
                                                  ),
                                            )
                                          : Container(
                                              color: AppColors
                                                  .surfaceContainerHigh,
                                              child: const Icon(
                                                Icons.sailing,
                                                size: 20,
                                                color: AppColors.secondary,
                                              ),
                                            ),
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        LocalizedText(
                                          sub.serviceName,
                                          style: AppTypography.labelMd(
                                            color: AppColors.onSurface,
                                            fontWeight: FontWeight.w700,
                                          ),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                        LocalizedText(
                                          '${sub.vendorName} • ${sub.quantity} khách',
                                          style: AppTypography.bodySm(
                                            color: AppColors.onSurfaceVariant,
                                          ).copyWith(fontSize: 11),
                                        ),
                                        if (sub.waiverRequired) ...[
                                          const SizedBox(height: 4),
                                          InkWell(
                                            onTap: (_acceptingWaiver || _submitting)
                                                ? null
                                                : () => _openSubOrderWaiverSheet(sub),
                                            child: Row(
                                              mainAxisSize: MainAxisSize.min,
                                              children: [
                                                Icon(
                                                  sub.waiverAccepted
                                                      ? Icons.verified_user
                                                      : Icons.assignment_late_outlined,
                                                  size: 13,
                                                  color: sub.waiverAccepted
                                                      ? AppColors.secondary
                                                      : AppColors.primary,
                                                ),
                                                const SizedBox(width: 4),
                                                Flexible(
                                                  child: LocalizedText(
                                                    sub.waiverAccepted
                                                        ? 'Đã ký miễn trừ v${sub.waiverVersion ?? 1}'
                                                        : 'Xem & ký miễn trừ v${sub.waiverVersion ?? 1}',
                                                    style: AppTypography.labelSm(
                                                      color: sub.waiverAccepted
                                                          ? AppColors.secondary
                                                          : AppColors.primary,
                                                      fontWeight: FontWeight.w700,
                                                    ).copyWith(fontSize: 10),
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                  LocalizedText(
                                    _formatPrice(sub.finalAmount),
                                    style: AppTypography.labelMd(
                                      color: AppColors.primary,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ],
                              ),
                            );
                          })
                        else
                          ...widget.selectedItems.map((item) {
                            return Container(
                              margin: const EdgeInsets.only(bottom: 8),
                              padding: const EdgeInsets.all(8),
                              decoration: BoxDecoration(
                                color: AppColors.surfaceContainerLow,
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Row(
                                children: [
                                  ClipRRect(
                                    borderRadius: BorderRadius.circular(6),
                                    child: SizedBox(
                                      width: 48,
                                      height: 48,
                                      child: Image.network(
                                        item.service.imageUrls.isNotEmpty
                                            ? item.service.imageUrls.first
                                            : '',
                                        fit: BoxFit.cover,
                                        errorBuilder: (_, _, _) => const SizedBox.shrink(),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        LocalizedText(
                                          item.service.name,
                                          style: AppTypography.labelMd(
                                            color: AppColors.onSurface,
                                            fontWeight: FontWeight.w700,
                                          ),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                        LocalizedText(
                                          '${item.service.vendorName} • ${item.quantity} khách',
                                          style: AppTypography.bodySm(
                                            color: AppColors.onSurfaceVariant,
                                          ).copyWith(fontSize: 11),
                                        ),
                                      ],
                                    ),
                                  ),
                                  LocalizedText(
                                    _formatPrice(item.subtotal),
                                    style: AppTypography.labelMd(
                                      color: AppColors.primary,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ],
                              ),
                            );
                          }),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),

                  // 4. DISCOUNT CODE SECTION
                  Container(
                    padding: const EdgeInsets.all(AppShapes.spaceSm),
                    decoration: BoxDecoration(
                      color: AppColors.surfaceContainerLowest,
                      borderRadius: AppShapes.radiusDefault,
                      border: Border.all(color: AppColors.borderSubtle),
                    ),
                    child: Row(
                      children: [
                        const Icon(
                          Icons.confirmation_number_outlined,
                          size: 20,
                          color: AppColors.secondary,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            controller: _discountController,
                            enabled: _canDiscount && !_previewingDiscount && !_submitting,
                            textCapitalization: TextCapitalization.characters,
                            onTapOutside: (_) =>
                                FocusManager.instance.primaryFocus?.unfocus(),
                            onChanged: (_) {
                              if (_discountPreview != null) {
                                setState(() => _discountPreview = null);
                              }
                            },
                            decoration: InputDecoration(
                              hintText: tr(
                                context,
                                'Mã giảm giá (ví dụ DANASEA2024)',
                              ),
                              hintStyle: AppTypography.bodySm(
                                color: AppColors.outline,
                              ),
                              border: InputBorder.none,
                              isDense: true,
                            ),
                          ),
                        ),
                        IconButton(
                          tooltip: tr(context, 'Ví voucher của tôi'),
                          icon: const Icon(
                            Icons.wallet_giftcard_rounded,
                            size: 20,
                            color: AppColors.secondary,
                          ),
                          onPressed: (!_canDiscount || _previewingDiscount || _submitting)
                              ? null
                              : _openVoucherWalletSheet,
                        ),
                        ElevatedButton(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.secondary,
                            padding: const EdgeInsets.symmetric(horizontal: 14),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(16),
                            ),
                          ),
                          onPressed: (!_canDiscount || _previewingDiscount || _submitting)
                              ? null
                              : _applyDiscount,
                          child: _previewingDiscount
                              ? const SizedBox(
                                  width: 14,
                                  height: 14,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: Colors.white,
                                  ),
                                )
                              : LocalizedText(
                                  'Áp dụng',
                                  style: AppTypography.labelSm(
                                    color: Colors.white,
                                  ),
                                ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),

                  // 5. PAYMENT METHOD SELECTION (VNPAY, PAYPAL, MOMO, SEPAY)
                  Container(
                    padding: const EdgeInsets.all(AppShapes.spaceSm),
                    decoration: BoxDecoration(
                      color: AppColors.surfaceContainerLowest,
                      borderRadius: AppShapes.radiusDefault,
                      border: Border.all(color: AppColors.borderSubtle),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            const Icon(
                              Icons.payment,
                              size: 18,
                              color: AppColors.secondary,
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: LocalizedText(
                                'Phương thức thanh toán',
                                style: AppTypography.labelLg(
                                  color: AppColors.onSurface,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        if (_loadingProviders) const LinearProgressIndicator()
                        else if (_providerError) TextButton.icon(
                          icon: const Icon(Icons.refresh),
                          label: Text(Localizations.localeOf(context).languageCode=='en'?'Payment methods unavailable · Retry':'Chưa tải được cổng thanh toán · Thử lại'),
                          onPressed: _loadAvailableProviders,
                        ) else ..._availableProviders.map((p) {
                          switch (p) {
                            case PaymentProvider.vnpay:
                              return _buildPaymentRadio(
                                provider: PaymentProvider.vnpay,
                                title: 'VNPAY Cổng thanh toán',
                                subtitle:
                                    'Hỗ trợ thẻ ATM nội địa, QR Pay, Visa/Mastercard',
                                icon: Icons.credit_card,
                              );
                            case PaymentProvider.payos:
                              return _buildPaymentRadio(
                                provider: PaymentProvider.payos,
                                title: 'PayOS (VietQR)',
                                subtitle:
                                    'Quét mã VietQR chuyển khoản nhanh qua 30+ ngân hàng',
                                icon: Icons.qr_code_2,
                                badge: 'Phổ biến',
                              );
                            case PaymentProvider.zalopay:
                              return _buildPaymentRadio(
                                provider: PaymentProvider.zalopay,
                                title: 'Ví điện tử ZaloPay',
                                subtitle:
                                    'Thanh toán trực tiếp qua ví ZaloPay hoặc thẻ',
                                icon: Icons.account_balance_wallet,
                              );
                            case PaymentProvider.paypal:
                              return _buildPaymentRadio(
                                provider: PaymentProvider.paypal,
                                title: 'PayPal Quốc tế',
                                subtitle:
                                    'Thanh toán quốc tế an toàn qua tài khoản PayPal',
                                icon: Icons.public,
                              );
                            case PaymentProvider.momo:
                              return _buildPaymentRadio(
                                provider: PaymentProvider.momo,
                                title: 'Ví điện tử MoMo',
                                subtitle: 'Thanh toán tức thì qua ứng dụng MoMo',
                                icon: Icons.account_balance_wallet_outlined,
                              );
                            case PaymentProvider.sepay:
                              return _buildPaymentRadio(
                                provider: PaymentProvider.sepay,
                                title: 'VietQR (SePay)',
                                subtitle: 'Chuyển khoản VietQR tự động nhận diện',
                                icon: Icons.qr_code,
                              );
                          }
                        }),
                      ],
                    ),
                  ),

                  const SizedBox(height: 16),

                  // 6. WAIVER AGREEMENT CHECKBOX
                  Container(
                    padding: const EdgeInsets.all(AppShapes.spaceSm),
                    decoration: BoxDecoration(
                      color: AppColors.surfaceContainerLow,
                      borderRadius: AppShapes.radiusDefault,
                      border: Border.all(
                        color: _waiverAccepted
                            ? AppColors.secondary
                            : AppColors.borderSubtle,
                      ),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Checkbox(
                          value: _waiverAccepted,
                          activeColor: AppColors.secondary,
                          onChanged: (val) {
                            setState(() => _waiverAccepted = val ?? false);
                          },
                        ),
                        Expanded(
                          child: Padding(
                            padding: const EdgeInsets.only(top: 8),
                            child: LocalizedText(
                              'Tôi xác nhận đủ điều kiện sức khỏe và đồng ý với Cam kết miễn trừ trách nhiệm khi tham gia các hoạt động thể thao biển tại Đà Nẵng.',
                              style: AppTypography.bodySm(
                                color: AppColors.onSurface,
                              ).copyWith(fontSize: 12),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 20),

                  // 7. SUMMARY & CONFIRM BUTTON
                  Container(
                    padding: const EdgeInsets.all(AppShapes.spaceSm),
                    decoration: BoxDecoration(
                      color: AppColors.surfaceContainerLowest,
                      borderRadius: AppShapes.radiusDefault,
                      border: Border.all(color: AppColors.borderSubtle),
                    ),
                    child: Column(
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            LocalizedText(
                              'Tạm tính:',
                              style: AppTypography.bodySm(
                                color: AppColors.onSurfaceVariant,
                              ),
                            ),
                            LocalizedText(
                              _formatPrice(_subtotal),
                              style: AppTypography.labelMd(
                                color: AppColors.onSurface,
                              ),
                            ),
                          ],
                        ),
                        if (_flashSaleSavings > 0) ...[
                          const SizedBox(height: 6),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              LocalizedText(
                                'Sàn trợ giá Flash Sale:',
                                style: AppTypography.bodySm(
                                  color: const Color(0xFFB91C1C),
                                ),
                              ),
                              LocalizedText(
                                '- ${_formatPrice(_flashSaleSavings)} (đã trừ)',
                                style: AppTypography.labelMd(
                                  color: const Color(0xFFB91C1C),
                                ),
                              ),
                            ],
                          ),
                        ],
                        if (_discountAmount > 0) ...[
                          const SizedBox(height: 6),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              LocalizedText(
                                'Giảm thêm (${_discountPreview?.valid == true ? _discountPreview!.code : (order?.discountCode ?? 'DISCOUNT')}):',
                                style: AppTypography.bodySm(
                                  color: AppColors.secondary,
                                ),
                              ),
                              LocalizedText(
                                '- ${_formatPrice(_discountAmount)}',
                                style: AppTypography.labelMd(
                                  color: AppColors.secondary,
                                ),
                              ),
                            ],
                          ),
                        ],
                        const Divider(height: 16),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: LocalizedText(
                                'Tổng thanh toán:',
                                style: AppTypography.labelLg(
                                  color: AppColors.onSurface,
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            LocalizedText(
                              _formatPrice(_finalTotal),
                              style: AppTypography.headlineSm(
                                color: AppColors.primary,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        AppPillButton(
                          label: _submitting
                              ? 'Đang khởi tạo thanh toán...'
                              : 'Xác nhận thanh toán ${_formatPrice(_finalTotal)}',
                          variant: AppButtonVariant.primary,
                          width: double.infinity,
                          onPressed: !_canCheckout || _submitting || _loadingProviders || _providerError ? null : _submitCheckout,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
    );
  }

  Future<void> _openSubOrderWaiverSheet(SubOrderModel sub) async {
    if (_acceptingWaiver || _submitting) return;
    final confirmed = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetContext) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(AppShapes.gutterMobile),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: LocalizedText(
                        'Cam kết miễn trừ trách nhiệm (v${sub.waiverVersion ?? 1})',
                        style: AppTypography.headlineSm(
                          color: AppColors.onSurface,
                        ),
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.close),
                      onPressed: () => Navigator.pop(sheetContext, false),
                    ),
                  ],
                ),
                Text(
                  sub.serviceName,
                  style: AppTypography.labelMd(
                    color: AppColors.secondary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 12),
                Container(
                  constraints: const BoxConstraints(maxHeight: 260),
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: AppColors.surfaceContainerLow,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: AppColors.borderSubtle),
                  ),
                  child: SingleChildScrollView(
                    child: Text(
                      (sub.waiverContent != null &&
                              sub.waiverContent!.trim().isNotEmpty)
                          ? sub.waiverContent!
                          : tr(
                              context,
                              'Tôi xác nhận đủ điều kiện sức khỏe và đồng ý với Cam kết miễn trừ trách nhiệm khi tham gia các hoạt động thể thao biển tại Đà Nẵng.',
                            ),
                      style: AppTypography.bodySm(color: AppColors.onSurface),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                if (sub.waiverAccepted)
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.secondaryContainer,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: LocalizedText(
                      'Đã ký cam kết miễn trừ trách nhiệm (${sub.waiverAcceptedLanguage ?? 'VI'}).',
                      style: AppTypography.labelMd(
                        color: AppColors.onSecondaryContainer,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  )
                else
                  AppPillButton(
                    label: 'Đồng ý & Ký cam kết miễn trừ',
                    variant: AppButtonVariant.primary,
                    width: double.infinity,
                    onPressed: () => Navigator.pop(sheetContext, true),
                  ),
              ],
            ),
          ),
        );
      },
    );
    if (confirmed != true || !mounted) return;
    setState(() => _acceptingWaiver = true);
    try {
      final langCode =
          Localizations.localeOf(context).languageCode.toUpperCase() == 'EN'
              ? 'EN'
              : 'VI';
      await _orderRepository.acceptSubOrderWaiver(
        subOrderId: sub.id,
        version: sub.waiverVersion ?? 1,
        language: langCode,
      );
      await _loadOrderAndPaymentStatus();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: LocalizedText('Đã xác nhận cam kết miễn trừ trách nhiệm!'),
          backgroundColor: AppColors.secondary,
        ),
      );
    } on AuthFailure catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: LocalizedText(e.message),
            backgroundColor: AppColors.error,
          ),
        );
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: LocalizedText(
              'Không thể ghi nhận cam kết miễn trừ. Vui lòng thử lại.',
            ),
            backgroundColor: AppColors.error,
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _acceptingWaiver = false);
    }
  }

  Widget _buildContactRow(IconData icon, String text) {
    return Row(
      children: [
        Icon(icon, size: 16, color: AppColors.tertiary),
        const SizedBox(width: 8),
        Expanded(
          child: LocalizedText(
            text,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: AppTypography.bodySm(
              color: AppColors.onSurface,
              fontWeight: FontWeight.w500,
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildPaymentRadio({
    required PaymentProvider provider,
    required String title,
    required String subtitle,
    required IconData icon,
    String? badge,
  }) {
    final isSelected = _selectedProvider == provider;
    return InkWell(
      onTap: _submitting
          ? null
          : () => setState(() => _selectedProvider = provider),
      borderRadius: BorderRadius.circular(8),
      child: Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.all(8),
        decoration: BoxDecoration(
          color: isSelected
              ? AppColors.secondaryContainer.withValues(alpha: 0.3)
              : AppColors.surfaceContainerLow,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: isSelected ? AppColors.secondary : Colors.transparent,
            width: 1.2,
          ),
        ),
        child: Row(
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              child: Container(
                width: 20,
                height: 20,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  border: Border.all(
                    color: isSelected ? AppColors.secondary : AppColors.outline,
                    width: 2,
                  ),
                ),
                child: isSelected
                    ? Center(
                        child: Container(
                          width: 10,
                          height: 10,
                          decoration: const BoxDecoration(
                            shape: BoxShape.circle,
                            color: AppColors.secondary,
                          ),
                        ),
                      )
                    : null,
              ),
            ),
            Icon(icon, size: 20, color: AppColors.secondary),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: LocalizedText(
                          title,
                          style: AppTypography.labelMd(
                            color: AppColors.onSurface,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      if (badge != null) ...[
                        const SizedBox(width: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 1.5,
                          ),
                          decoration: BoxDecoration(
                            color: AppColors.secondary.withValues(alpha: 0.15),
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: Text(
                            badge,
                            style: AppTypography.bodySm(
                              color: AppColors.secondary,
                            ).copyWith(fontSize: 9, fontWeight: FontWeight.bold),
                          ),
                        ),
                      ],
                    ],
                  ),
                  LocalizedText(
                    subtitle,
                    style: AppTypography.bodySm(
                      color: AppColors.onSurfaceVariant,
                    ).copyWith(fontSize: 10),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
