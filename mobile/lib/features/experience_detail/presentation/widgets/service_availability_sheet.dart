import 'package:mobile/features/chat/presentation/screens/assistant_insights.dart';
import 'package:mobile/core/widgets/feedback_dialog.dart';
import 'package:flutter/material.dart';
import 'package:mobile/shared/widgets/app_pill_button.dart';
import 'package:mobile/shared/widgets/missing_service_image.dart';
import 'package:intl/intl.dart';
import '../../../../core/auth/auth_session.dart';
import '../../../../core/data/catalog_repository.dart';
import '../../../../core/l10n/app_localizations.dart';
import '../../../../core/models/danasea_models.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';
import '../../../../core/utils/service_promotion_helper.dart';
import '../../../checkout/presentation/screens/checkout_screen.dart';
import '../../../cart/data/cart_manager.dart';
import '../../../cart/presentation/screens/cart_screen.dart';

/// Bottom sheet chọn ngày, khung giờ & số lượng người trải nghiệm biển Danasea
class ServiceAvailabilitySheet extends StatefulWidget {
  const ServiceAvailabilitySheet({
    super.key,
    required this.service,
    this.isCartEdit = false,
    this.initialQuantity = 1,
    this.initialAllowSplit = false,
    this.onSaveSplit,
    this.initialUnits = 1,
    this.initialRegularPrice = false,
    this.initialDate,
    this.initialSlotId,
    this.initialOptionId,
    this.editingId,
    this.onUpdateCart,
  });

  final ServiceModel service;
  final bool isCartEdit;
  final int initialQuantity;
  final bool initialAllowSplit;
  final ValueChanged<bool>? onSaveSplit;
  final int initialUnits;
  final bool initialRegularPrice;
  final DateTime? initialDate;
  final String? initialSlotId;
  final String? initialOptionId;
  final String? editingId;
  final void Function(
    CatalogSlot slot,
    int quantity,
    int units, {
    required int unitPrice,
    required String? flashSaleId,
    required int? originalUnitPrice,
  })? onUpdateCart;

  @override
  State<ServiceAvailabilitySheet> createState() =>
      _ServiceAvailabilitySheetState();
}

class _ServiceAvailabilitySheetState extends State<ServiceAvailabilitySheet> {

  String? _optionId;
  late List<CatalogSlot> _slots;
  CatalogSlot? _selectedSlot;
  DateTime _selectedDate = DateTime.now();

  int _quantity = 1;
  int _packages = 1;
  int get _units => _selectedSlot?.pricingUnit == 'PER_PACKAGE' ? _packages : _quantity;
  bool _allowSplit = false;
  late bool _useRegularPriceOverride;

  bool _refreshing = false;
  bool _holding = false;
  String? _errorMessage;

  @override
  void initState() {
    super.initState();
    _useRegularPriceOverride = widget.initialRegularPrice;
    _optionId = widget.initialOptionId ?? widget.service.options.firstOrNull?.id;
    _slots = List.of(widget.service.catalogSlots);
    _quantity = widget.initialQuantity;
    _allowSplit = widget.initialAllowSplit;

    if (widget.initialDate != null) {
      _selectedDate = DateTime(
        widget.initialDate!.year,
        widget.initialDate!.month,
        widget.initialDate!.day,
      );
    } else {
      final now = DateTime.now();
      _selectedDate = DateTime(now.year, now.month, now.day);
    }

    if (widget.isCartEdit ? _getFilteredSlots().isEmpty : _slots.isEmpty) {
      _refresh();
    } else {
      _autoSelectFirstAvailableSlot();
    }
  }

  int _remaining(CatalogSlot slot) {
    final cart = CartManager.instance;
    final capacity = cart.remainingFor(widget.service.id, slot.id,
        slot.availableCapacity ?? 0, editingId: widget.editingId);
    if (_useRegularPriceOverride) {
      return capacity * slot.guestsPerUnit;
    }
    final sale = ServicePromotionHelper.resolveOptionFlashSale(widget.service.flashSales,
        slot.optionId ?? _optionId ?? widget.service.options.firstOrNull?.id);
    return cart.availableUnits(capacity, sale, editingId: widget.editingId) * slot.guestsPerUnit;
  }

  void _select(CatalogSlot? slot) {
    _selectedSlot=slot;
    if(slot==null)return;
    final available = _remaining(slot);
    _packages = slot.pricingUnit != 'PER_PACKAGE' ? 1 :
        (slot.id == widget.initialSlotId ? widget.initialUnits : slot.unitsFor(_quantity))
        .clamp(1, available > 0 ? available ~/ slot.guestsPerUnit : 1);
    if (slot.pricingUnit == 'PER_PACKAGE' && available > 0) {
      _quantity = _quantity.clamp(_packages, _packages * slot.guestsPerUnit);
    }
    if(available<=0 || _quantity<=available)return;
    _quantity=available;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if(!mounted)return;
      FeedbackDialog.warning.show(context, Localizations.localeOf(context).languageCode=='en' ? 'Guest count reduced to $available.' : 'Đã giảm số khách xuống $available theo số chỗ còn lại.');
    });
  }

  void _autoSelectFirstAvailableSlot() {
    _selectedSlot = null;
    final daySlots = _getSlotsForDate(_selectedDate);
    if (widget.initialSlotId != null) {
      final matched = daySlots
          .where((s) => s.id == widget.initialSlotId)
          .firstOrNull;
      if (matched != null && matched.bookable && (matched.availableCapacity ?? 0)>0 &&
          (!widget.isCartEdit || _remaining(matched) > 0)) {
        _select(matched);
        return;
      }
    }

    final bookableSlots = daySlots.where(
      (s) => s.bookable && (s.availableCapacity ?? 0) > 0 &&
          (!widget.isCartEdit || _remaining(s) > 0),
    );
    if (widget.isCartEdit && bookableSlots.isEmpty) {
      return;
    }
    if (bookableSlots.isNotEmpty) {
      _select(bookableSlots.first);
    } else {
      final tomorrow = DateTime.now().add(const Duration(days: 1));
      final tomorrowClean = DateTime(
        tomorrow.year,
        tomorrow.month,
        tomorrow.day,
      );
      final tomorrowSlots = _getSlotsForDate(tomorrowClean).where(
        (s) => s.bookable && (s.availableCapacity ?? 0) > 0,
      );
      if (tomorrowSlots.isNotEmpty) {
        _selectedDate = tomorrowClean;
        _select(tomorrowSlots.first);
      }
    }
  }

  List<CatalogSlot> _getFilteredSlots() {
    return _slots
        .where((slot) => _optionId == null || slot.optionId == _optionId)
        .toList();
  }

  List<CatalogSlot> _getSlotsForDate(DateTime date) {
    final dateStr = DateFormat('yyyy-MM-dd').format(date);
    return _getFilteredSlots().where((s) => s.date == dateStr).toList()
      ..sort((a, b) => a.startTime.compareTo(b.startTime));
  }

  Future<void> _refresh() async {
    if (_refreshing) return;
    final optionId = _optionId;
    setState(() {
      _refreshing = true;
      _errorMessage = null;
      _slots.removeWhere(
        (slot) => optionId == null || slot.optionId == optionId,
      );
    });
    try {
      final slots = await CatalogRepository().slots(
        widget.service.id,
        optionId: optionId,
      );
      if (mounted) {
        setState(() {
          _slots.addAll(slots);
          _autoSelectFirstAvailableSlot();
        });
      }
    } catch (error) {
      if (mounted) setState(() => _errorMessage = error.toString());
    } finally {
      if (mounted) setState(() => _refreshing = false);
    }
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final firstDate = DateTime(now.year, now.month, now.day);
    final lastDate = firstDate.add(const Duration(days: 30));

    final picked = await showDatePicker(
      context: context,
      initialDate: _selectedDate.isBefore(firstDate)
          ? firstDate
          : _selectedDate.isAfter(lastDate) ? lastDate : _selectedDate,
      firstDate: firstDate,
      lastDate: lastDate,
      helpText: 'CHỌN NGÀY TRẢI NGHIỆM',
      cancelText: 'HUỶ',
      confirmText: 'CHỌN',
      builder: (context, child) {
        return Theme(
          data: Theme.of(context).copyWith(
            colorScheme: const ColorScheme.light(
              primary: AppColors.secondary,
              onPrimary: AppColors.onSecondary,
              surface: AppColors.surfaceContainerLowest,
              onSurface: AppColors.onSurface,
            ),
            datePickerTheme: const DatePickerThemeData(
              headerBackgroundColor: AppColors.secondary,
              headerForegroundColor: AppColors.onSecondary,
            ),
          ),
          child: child!,
        );
      },
    );

    if (mounted && picked != null && picked != _selectedDate) {
      setState(() {
        _selectedDate = picked;
        final previous = _selectedSlot;
        _selectedSlot = null;
        final available = _getSlotsForDate(picked).where(
          (s) => s.bookable && (s.availableCapacity ?? 0) > 0 &&
              (!widget.isCartEdit || _remaining(s) > 0),
        );
        if (available.isNotEmpty) {
          _select(available.where((s)=>s.optionId==previous?.optionId && s.startTime==previous?.startTime).firstOrNull ?? available.first);
        }
      });
    }
  }

  Future<void> _submitBooking() async {
    final slot = _selectedSlot;
    if (slot == null || _holding || _quantity > _remaining(slot)) return;

    final optId = slot.optionId ?? _optionId ?? widget.service.options.firstOrNull?.id;
    if (optId == null) {
      setState(() => _errorMessage = 'Vui lòng chọn gói dịch vụ.');
      return;
    }

    setState(() {
      _holding = true;
      _errorMessage = null;
    });

    try {
      final promo = ServicePromotionHelper.summarize(
        widget.service,
        optionId: optId,
        overrideBasePrice: slot.price?.round(),
      );
      final useRegular = _useRegularPriceOverride || promo.flashSaleUserExhausted;
      final flashSaleId = useRegular ? null : promo.bestFlashSale?.flashSaleId;
      final effectivePrice = useRegular ? promo.basePrice : promo.effectivePrice;
      final originalPrice = useRegular
          ? promo.basePrice
          : (promo.strikethroughPrice ?? promo.basePrice);
      if (!mounted) return;
      Navigator.of(context).pop();
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => CheckoutScreen(
            selectedItems: [
              CartItemData(
                id: 'direct:${slot.id}:$optId',
                service: widget.service,
                slot: ServiceSlotModel(
                  id: slot.id,
                  pricingUnit: slot.pricingUnit,
                  maxPaxPerPackage: slot.maxPaxPerPackage,
                  serviceId: widget.service.id,
                  date: DateTime.parse(slot.date),
                  startTime: slot.startTime,
                  endTime: slot.endTime,
                  capacity: slot.availableCapacity ?? widget.service.capacityPerSlot,
                  bookedCount: 0,
                ),
                quantity: _quantity,
                packageCount: _packages,
                optionId: optId,
                allowSplit: _allowSplit,
                flashSaleId: flashSaleId,
                unitPrice: effectivePrice,
                originalUnitPrice: originalPrice,
              ),
            ],
          ),
        ),
      );
    } on AuthFailure catch (e) {
      if (mounted) setState(() => _errorMessage = _friendlyErrorMessage(e.message));
    } catch (_) {
      if (mounted) {
        setState(
          () => _errorMessage = 'Không thể mở thông tin đặt chỗ.',
        );
      }
    } finally {
      if (mounted) setState(() => _holding = false);
    }
  }

  String _friendlyErrorMessage(String raw) {
    if (raw.contains('COMMISSION_POLICY_MISSING')) {
      return 'Chính sách dịch vụ đang được cập nhật. Vui lòng thử lại.';
    }
    if (raw.contains('INSUFFICIENT_CAPACITY') || raw.contains('SLOT_FULL')) {
      return 'Khung giờ này không đủ chỗ cho số lượng bạn chọn.';
    }
    if (raw.contains('HOLD_EXPIRED') || raw.contains('EXPIRED')) {
      return 'Phiên giữ chỗ đã hết hạn, vui lòng thử lại.';
    }
    return raw;
  }

  void _addToCart() {
    final slot = _selectedSlot;
    if (slot == null || _holding || _quantity > _remaining(slot)) return;

    final optId = slot.optionId ?? _optionId ?? widget.service.options.firstOrNull?.id;
    final promo = ServicePromotionHelper.summarize(
      widget.service,
      optionId: optId,
      overrideBasePrice: slot.price?.round(),
    );
    final useRegular = _useRegularPriceOverride || promo.flashSaleUserExhausted;
    final added = CartManager.instance.addItem(
      service: widget.service,
      slot: slot,
      quantity: _quantity,
      packageCount: _packages,
      optionId: optId,
      allowSplit: _allowSplit,
      flashSaleId: useRegular ? null : promo.bestFlashSale?.flashSaleId,
      unitPrice: useRegular ? promo.basePrice : promo.effectivePrice,
      originalUnitPrice: useRegular ? promo.basePrice : (promo.strikethroughPrice ?? promo.basePrice),
    );

    if(!added){
      setState(()=>_errorMessage=Localizations.localeOf(context).languageCode=='en' ? 'Not enough spots left after items in your cart.' : 'Không đủ chỗ sau khi tính các vé đã có trong giỏ.');
      return;
    }
    FeedbackDialog.success.show(context, 'Đã thêm vào giỏ hàng');
  }

  String _formatPrice(num price) {
    return '${NumberFormat('#,###', 'vi').format(price.toInt())} ₫';
  }

  String _formatFullDateDisplay(DateTime date) {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final target = DateTime(date.year, date.month, date.day);
    final diff = target.difference(today).inDays;

    String prefix;
    if (diff == 0) {
      prefix = 'Hôm nay';
    } else if (diff == 1) {
      prefix = 'Ngày mai';
    } else {
      prefix = switch (date.weekday) {
        DateTime.monday => 'Thứ Hai',
        DateTime.tuesday => 'Thứ Ba',
        DateTime.wednesday => 'Thứ Tư',
        DateTime.thursday => 'Thứ Năm',
        DateTime.friday => 'Thứ Sáu',
        DateTime.saturday => 'Thứ Bảy',
        DateTime.sunday => 'Chủ Nhật',
        _ => '',
      };
    }
    return '$prefix, ${DateFormat('dd/MM/yyyy').format(date)}';
  }

  int _getHour(String timeStr) {
    final parts = timeStr.split(':');
    return int.tryParse(parts.first) ?? 0;
  }

  @override
  Widget build(BuildContext context) {
    final daySlots = _getSlotsForDate(_selectedDate);
    if (widget.isCartEdit) return _cartEditor(daySlots);

    // Phân loại ca
    final morningSlots =
        daySlots.where((s) => _getHour(s.startTime) < 12).toList();
    final afternoonSlots = daySlots.where((s) {
      final h = _getHour(s.startTime);
      return h >= 12 && h < 17;
    }).toList();
    final eveningSlots =
        daySlots.where((s) => _getHour(s.startTime) >= 17).toList();

    return Container(
      height: MediaQuery.sizeOf(context).height * 0.85,
      decoration: const BoxDecoration(
        color: AppColors.surfaceContainerLowest,
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(AppShapes.radiusMdValue),
        ),
      ),
      child: Column(
        children: [
          // 1. THANH TIÊU ĐỀ
          _buildHeader(),

          const Divider(height: 1, color: AppColors.surfaceVariant),

          // 2. NỘI DUNG CUỘN CHÍNH
          Expanded(
            child: _refreshing
                ? const Center(
                    child: CircularProgressIndicator(
                      color: AppColors.secondary,
                    ),
                  )
                : SingleChildScrollView(
                    padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (_errorMessage != null) _buildErrorBanner(),

                        // A. GÓI DỊCH VỤ
                        if (widget.service.options.length > 1) ...[
                          _buildOptionSelector(),
                          const SizedBox(height: 18),
                        ] else if (widget.service.options.length == 1 &&
                            widget.service.options.single.name.trim().isNotEmpty) ...[
                          Text(widget.service.options.single.name.trim(),
                              style: AppTypography.labelLg(
                                color: AppColors.navyAnchor,
                                fontWeight: FontWeight.w700,
                              )),
                          const SizedBox(height: 18),
                        ],

                        // B. Ô CHỌN NGÀY THÁNG NĂM KÈM MŨI TÊN (MỞ LỊCH DATEPICKER)
                        LocalizedText(
                          'Ngày trải nghiệm',
                          style: AppTypography.labelLg(
                            color: AppColors.navyAnchor,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 8),
                        _buildDatePickerField(),

                        const SizedBox(height: 20),

                        // C. SỐ LƯỢNG NGƯỜI & CHIA NHÓM (TÍCH HỢP TRỰC TIẾP TẠI ĐÂY)
                        _buildQuantitySection(),

                        const SizedBox(height: 20),

                        // D. DANH SÁCH KHUNG GIỜ THEO CA
                        _buildShowtimeSection(
                          daySlots: daySlots,
                          morningSlots: morningSlots,
                          afternoonSlots: afternoonSlots,
                          eveningSlots: eveningSlots,
                        ),
                      ],
                    ),
                  ),
          ),

          // 3. THANH CHỐT GIỮ CHỖ & THANH TOÁN
          _buildBottomBar(),
        ],
      ),
    );
  }

  Widget _cartEditor(List<CatalogSlot> slots) {
    final slot = _selectedSlot;
    final image = widget.service.imageUrls.firstOrNull;
    final option = widget.service.options
        .where((o) => o.id == _optionId)
        .firstOrNull;
    final heading = AppTypography.labelLg(fontWeight: FontWeight.w700);
    return ColoredBox(
      color: AppColors.surfaceContainerLowest,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 8, 6, 4),
            child: Row(
              children: [
                Expanded(
                  child: LocalizedText(
                    'Chỉnh sửa đặt chỗ',
                    style: AppTypography.headlineSm(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                CloseButton(onPressed: () => Navigator.pop(context)),
              ],
            ),
          ),
          Flexible(
            child: _refreshing
                ? const Center(
                    child: CircularProgressIndicator(
                      color: AppColors.secondary,
                    ),
                  )
                : SingleChildScrollView(
                    padding: const EdgeInsets.symmetric(horizontal: 18),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          children: [
                            ClipRRect(
                              borderRadius: AppShapes.radiusDefault,
                              child: SizedBox.square(
                                dimension: 60,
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
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(widget.service.name, style: heading),
                                  if (option != null && option.name.isNotEmpty)
                                    Text(
                                      option.name,
                                      style: AppTypography.bodySm(),
                                    ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const Divider(
                          height: 28,
                          color: AppColors.borderSubtle,
                        ),
                        if (_errorMessage != null) _buildErrorBanner(),
                        if (widget.service.options.length > 1) ...[
                          _buildOptionSelector(),
                          const SizedBox(height: 12),
                        ],
                        LocalizedText('Ngày sử dụng', style: heading),
                        const SizedBox(height: 8),
                        OutlinedButton.icon(
                          onPressed: _pickDate,
                          style: OutlinedButton.styleFrom(
                            foregroundColor: AppColors.onSurface,
                            side: const BorderSide(
                              color: AppColors.borderSubtle,
                            ),
                            minimumSize: const Size.fromHeight(48),
                          ),
                          icon: const Icon(
                            Icons.calendar_today_outlined,
                            size: 18,
                          ),
                          label: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  DateFormat(
                                    'dd/MM/yyyy',
                                  ).format(_selectedDate),
                                ),
                              ),
                              const Icon(
                                Icons.expand_more,
                                color: AppColors.outline,
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 18),
                        LocalizedText('Khung giờ', style: heading),
                        if (slots.isEmpty)
                          const Padding(
                            padding: EdgeInsets.symmetric(vertical: 12),
                            child: LocalizedText(
                              'Không có khung giờ trong ngày này',
                            ),
                          ),
                        for (final time in slots) _editTime(time),
                        if (slot != null) ...[
                          const SizedBox(height: 8),
                          _buildQuantitySection(),
                        ],
                        const SizedBox(height: 16),
                      ],
                    ),
                  ),
          ),
          _buildBottomBar(),
        ],
      ),
    );
  }

  Widget _editTime(CatalogSlot time) {
    final enabled = time.bookable && _remaining(time) > 0;
    final selected = enabled && time.id == _selectedSlot?.id;
    String shortTime(String value) =>
        value.length > 5 ? value.substring(0, 5) : value;
    return InkWell(
      onTap: enabled ? () => setState(() => _select(time)) : null,
      child: Semantics(
        checked: selected,
        inMutuallyExclusiveGroup: true,
        enabled: enabled,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Row(
            children: [
              Icon(
                selected
                    ? Icons.radio_button_checked
                    : Icons.radio_button_unchecked,
                size: 22,
                color: selected ? AppColors.secondary : AppColors.outline,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  '${shortTime(time.startTime)} – ${shortTime(time.endTime)}'
                  '${enabled ? '' : ' · ${tr(context, 'Hết chỗ')}'}',
                  style: AppTypography.bodyMd(
                    color: enabled ? AppColors.onSurface : AppColors.outline,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _editTotal(CatalogSlot? slot, {
    required int unitPrice,
    required String? flashSaleId,
    required int? originalUnitPrice,
  }) {
    final valid =
        slot != null &&
        slot.bookable &&
        !_refreshing &&
        _units * slot.guestsPerUnit <= _remaining(slot);
    return Container(
      padding: const EdgeInsets.fromLTRB(18, 12, 18, 16),
      decoration: const BoxDecoration(
        border: Border(top: BorderSide(color: AppColors.borderSubtle)),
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
                slot?.pricingUnit == 'PER_PACKAGE'
                    ? 'Tổng tiền · $_packages gói'
                    : 'Tổng tiền · $_quantity khách',
              ),
              Text(
                valid ? _formatPrice(unitPrice * _units) : '—',
                style: AppTypography.headlineSm(color: AppColors.primary),
              ),
            ],
          ),
          const SizedBox(height: 12),
          AppPillButton(
            label: 'Cập nhật đặt chỗ',
            trailingIcon: Icons.check_rounded,
            onPressed: valid
                ? () {
                    widget.onSaveSplit?.call(
                      slot.pricingUnit != 'PER_PACKAGE' &&
                          _quantity > 1 &&
                          _allowSplit,
                    );
                    widget.onUpdateCart?.call(
                      slot,
                      _quantity,
                      _units,
                      unitPrice: unitPrice,
                      flashSaleId: flashSaleId,
                      originalUnitPrice: originalUnitPrice,
                    );
                    Navigator.pop(context);
                  }
                : null,
          ),
        ],
      ),
    );
  }

  Widget _buildHeader() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 10, 12, 12),
      child: Column(
        children: [
          Container(
            width: 40,
            height: 4,
            margin: const EdgeInsets.only(bottom: 12),
            decoration: BoxDecoration(
              color: AppColors.surfaceVariant,
              borderRadius: BorderRadius.circular(2),
            ),
          ),
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    LocalizedText(
                      'Đặt chỗ trải nghiệm',
                      style: AppTypography.headlineSm(
                        color: AppColors.navyAnchor,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      widget.service.name,
                      style: AppTypography.bodySm(
                        color: AppColors.onSurfaceVariant,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
              IconButton(
                onPressed: () => Navigator.pop(context),
                icon: Padding(
                  padding: const EdgeInsets.all(5),
                  child: const Icon(
                    Icons.close_rounded,
                    size: 22,
                    color: AppColors.tertiary,
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildErrorBanner() {
    return Container(
      margin: const EdgeInsets.only(bottom: 16),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.primaryContainer.withValues(alpha: 0.2),
        borderRadius: AppShapes.radiusSm,
        border: Border.all(color: AppColors.primary),
      ),
      child: Row(
        children: [
          const Icon(Icons.error_rounded, color: AppColors.error, size: 22),
          const SizedBox(width: 8),
          Expanded(child: LocalizedText(_errorMessage!)),
          TextButton(
            onPressed: () => setState(() => _errorMessage = null),
            child: const LocalizedText('Đóng'),
          ),
        ],
      ),
    );
  }

  Widget _buildOptionSelector() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        LocalizedText(
          'Gói dịch vụ',
          style: AppTypography.labelLg(
            color: AppColors.navyAnchor,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 8),
        SizedBox(
          height: 42,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: widget.service.options.length,
            separatorBuilder: (_, _) => const SizedBox(width: 8),
            itemBuilder: (context, index) {
              final opt = widget.service.options[index];
              final isSelected = opt.id == _optionId;
              return InkWell(
                onTap: _refreshing
                    ? null
                    : () {
                        setState(() {
                          _optionId = opt.id;
                          _selectedSlot = null;
                          _useRegularPriceOverride = false;
                        });
                        _refresh();
                      },
                borderRadius: AppShapes.radiusFull,
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 180),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: isSelected
                        ? AppColors.secondary.withValues(alpha: 0.10)
                        : AppColors.surfaceContainerLowest,
                    borderRadius: AppShapes.radiusFull,
                    border: Border.all(
                      color: isSelected
                          ? AppColors.secondary
                          : AppColors.surfaceVariant,
                      width: isSelected ? 1.8 : 1.0,
                    ),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (isSelected) ...[
                        const Icon(
                          Icons.check_circle_rounded,
                          size: 22,
                          color: AppColors.secondary,
                        ),
                        const SizedBox(width: 6),
                      ],
                      Text(
                        opt.name,
                        style: AppTypography.labelMd(
                          color: isSelected
                              ? AppColors.secondary
                              : AppColors.onSurface,
                          fontWeight:
                              isSelected ? FontWeight.w700 : FontWeight.w500,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  /// Ô chọn ngày tháng năm kèm icon mũi tên xuống, bấm vào mở Lịch DatePicker
  Widget _buildDatePickerField() {
    final availableCount = _getSlotsForDate(_selectedDate)
        .where((s) => s.bookable && (s.availableCapacity ?? 0) > 0)
        .length;

    return InkWell(
      onTap: _pickDate,
      borderRadius: AppShapes.radiusDefault,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
        decoration: BoxDecoration(
          color: AppColors.surfaceContainerLowest,
          borderRadius: AppShapes.radiusDefault,
          border: Border.all(
            color: AppColors.secondary.withValues(alpha: 0.35),
            width: 1.2,
          ),
          boxShadow: AppShapes.shadowLevel1,
        ),
        child: Row(
          children: [
            Padding(
              padding: const EdgeInsets.all(8),
              child: const Icon(
                Icons.calendar_month_rounded,
                size: 22,
                color: AppColors.secondary,
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    _formatFullDateDisplay(_selectedDate),
                    style: AppTypography.labelLg(
                      color: AppColors.navyAnchor,
                      fontWeight: FontWeight.w700,
                    ).copyWith(fontSize: 15),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    availableCount > 0
                        ? '$availableCount khung giờ có sẵn'
                        : 'Đã hết ca trong ngày này',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: availableCount > 0
                          ? AppColors.secondary
                          : AppColors.outline,
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(5),
              child: const Icon(
                Icons.keyboard_arrow_down_rounded,
                size: 22,
                color: AppColors.tertiary,
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Bộ chọn số lượng vé / số người tham gia và tùy chọn chia nhóm
  Widget _buildQuantitySection() {
    final slot = _selectedSlot;
    final limit = slot == null ? 0 : _remaining(slot);
    final maxCapacity = slot?.pricingUnit == 'PER_PACKAGE' ? _packages * slot!.guestsPerUnit : limit;
    final optId = slot?.optionId ?? _optionId ?? widget.service.options.firstOrNull?.id;
    final sale = ServicePromotionHelper.resolveOptionFlashSale(widget.service.flashSales, optId);
    final slotCap = slot == null
        ? 0
        : CartManager.instance.remainingFor(
            widget.service.id,
            slot.id,
            slot.availableCapacity ?? 0,
            editingId: widget.editingId,
          );
    final canSwitchRegularPrice =
        slot != null && sale != null && sale.purchaseLimit < slotCap;

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surfaceContainerLowest,
        borderRadius: AppShapes.radiusDefault,
        border: Border.all(
          color: AppColors.surfaceVariant.withValues(alpha: 0.9),
          width: 1.0,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (slot != null)
            SlotWeatherButton(slotId: slot.id, serviceId: widget.service.id),
          if (slot != null && slot.pricingUnit == 'PER_PACKAGE')
            Row(children: [
              const Expanded(child: LocalizedText('Số gói')),
              IconButton(icon: const Icon(Icons.remove_rounded), onPressed: _packages <= 1 ? null : () => setState(() {
                _packages--;
                _quantity = _quantity.clamp(1, _packages * slot.guestsPerUnit);
              })),
              Text('$_packages'),
              IconButton(icon: const Icon(Icons.add_rounded), onPressed: _packages * slot.guestsPerUnit >= limit
                  ? null : () => setState(() {
                _packages++;
                if (_quantity < _packages) _quantity = _packages;
              })),
            ]),
          if (widget.isCartEdit) ...[
            Row(
              children: [
                const Expanded(child: LocalizedText('Số khách')),
                IconButton(
                  icon: const Icon(Icons.remove_rounded),
                  onPressed: _quantity > _packages
                      ? () => setState(() => _quantity--)
                      : null,
                ),
                Text('$_quantity'),
                IconButton(
                  icon: const Icon(Icons.add_rounded),
                  onPressed: _quantity < maxCapacity
                      ? () => setState(() => _quantity++)
                      : null,
                ),
              ],
            ),
            Text(tr(context, 'Tối đa $maxCapacity khách'), style: AppTypography.bodySm()),
          ] else Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  LocalizedText(
                    'Số khách tham gia',
                    style: AppTypography.labelLg(
                      color: AppColors.navyAnchor,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Tối đa $maxCapacity khách',
                    style: const TextStyle(
                      fontSize: 11.5,
                      color: AppColors.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
              // Bộ đếm [-] [1] [+]
              Container(
                decoration: BoxDecoration(
                  color: AppColors.surfaceContainerLow,
                  borderRadius: AppShapes.radiusFull,
                  border: Border.all(color: AppColors.surfaceVariant),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    IconButton(
                      icon: const Icon(Icons.remove_rounded, size: 22),
                      color: _quantity > _packages ? AppColors.secondary : AppColors.outline,
                      onPressed: _quantity > _packages
                          ? () => setState(() => _quantity--)
                          : null,
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 10),
                      child: Text(
                        '$_quantity',
                        style: AppTypography.headlineSm(
                          color: AppColors.navyAnchor,
                        ).copyWith(fontWeight: FontWeight.w800, fontSize: 16),
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.add_rounded, size: 22),
                      color: _quantity < maxCapacity ? AppColors.secondary : AppColors.outline,
                      onPressed: _quantity < maxCapacity
                          ? () => setState(() => _quantity++)
                          : null,
                    ),
                  ],
                ),
              ),
            ],
          ),

          // Tùy chọn chuyển sang giá gốc khi muốn đặt nhiều hơn giới hạn Flash Sale
          if (canSwitchRegularPrice) ...[
            const SizedBox(height: 10),
            if (!_useRegularPriceOverride)
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  style: TextButton.styleFrom(
                    padding: EdgeInsets.zero,
                    minimumSize: const Size(0, 28),
                  ),
                  onPressed: () => setState(() => _useRegularPriceOverride = true),
                  child: const LocalizedText(
                    'Đặt nhiều hơn với giá gốc',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                ),
              )
            else
              Row(
                children: [
                  const Expanded(
                    child: LocalizedText(
                      'Đang áp dụng giá gốc (không giới hạn Flash Sale)',
                      style: TextStyle(fontSize: 12),
                    ),
                  ),
                  TextButton(
                    style: TextButton.styleFrom(
                      padding: EdgeInsets.zero,
                      minimumSize: const Size(0, 28),
                    ),
                    onPressed: () => setState(() {
                      _useRegularPriceOverride = false;
                      _select(_selectedSlot);
                    }),
                    child: const LocalizedText(
                      'Dùng Flash Sale',
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
          ],

          // Tùy chọn chia nhóm (chỉ hiện khi đi nhóm từ 2 người trở lên)
          if (_quantity > 1 && slot?.pricingUnit != 'PER_PACKAGE') ...[
            const SizedBox(height: 12),
            const Divider(height: 1, color: AppColors.surfaceVariant),
            const SizedBox(height: 10),
            InkWell(
              onTap: () => setState(() => _allowSplit = !_allowSplit),
              borderRadius: AppShapes.radiusSm,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(
                  children: [
                    Checkbox(
                      value: _allowSplit,
                      activeColor: AppColors.secondary,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(4),
                      ),
                      onChanged: (val) => setState(() => _allowSplit = val ?? false),
                    ),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          LocalizedText(
                            'Cho phép chia nhóm thuyền/cano',
                            style: AppTypography.labelMd(
                              color: AppColors.navyAnchor,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: 2),
                          const Text(
                            'Đồng ý tách đoàn lên các thuyền/cano khác nhau nếu không đủ chỗ cùng 1 thuyền.',
                            style: TextStyle(
                              fontSize: 11,
                              color: AppColors.onSurfaceVariant,
                            ),
                          ),
                        ],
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
  }

  Widget _buildShowtimeSection({
    required List<CatalogSlot> daySlots,
    required List<CatalogSlot> morningSlots,
    required List<CatalogSlot> afternoonSlots,
    required List<CatalogSlot> eveningSlots,
  }) {
    if (daySlots.isEmpty) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(vertical: 36),
        child: Column(
          children: [
            Icon(
              Icons.event_busy_rounded,
              size: 24,
              color: AppColors.iconWarning,
            ),
            const SizedBox(height: 10),
            LocalizedText(
              'Không có khung giờ trong ngày này.',
              style: AppTypography.bodyMd(color: AppColors.onSurfaceVariant),
            ),
            const SizedBox(height: 6),
            InkWell(
              onTap: _pickDate,
              borderRadius: AppShapes.radiusFull,
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 8,
                ),
                decoration: BoxDecoration(
                  color: AppColors.secondary.withValues(alpha: 0.1),
                  borderRadius: AppShapes.radiusFull,
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.calendar_today_rounded,
                      size: 22,
                      color: AppColors.tertiary,
                    ),
                    const SizedBox(width: 6),
                    LocalizedText(
                      'Bấm để chọn ngày khác',
                      style: AppTypography.labelSm(
                        color: AppColors.secondary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        LocalizedText(
          'Khung giờ xuất phát',
          style: AppTypography.labelLg(
            color: AppColors.navyAnchor,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 12),
        if (morningSlots.isNotEmpty)
          _buildSessionGroup(
            title: 'Buổi sáng',
            icon: Icons.wb_sunny_rounded,
            slots: morningSlots,
          ),
        if (afternoonSlots.isNotEmpty) ...[
          const SizedBox(height: 18),
          _buildSessionGroup(
            title: 'Buổi chiều',
            icon: Icons.wb_twilight_rounded,
            slots: afternoonSlots,
          ),
        ],
        if (eveningSlots.isNotEmpty) ...[
          const SizedBox(height: 18),
          _buildSessionGroup(
            title: 'Hoàng hôn & Tối',
            icon: Icons.nights_stay_rounded,
            slots: eveningSlots,
          ),
        ],
      ],
    );
  }

  Widget _buildSessionGroup({
    required String title,
    required IconData icon,
    required List<CatalogSlot> slots,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Icon(icon, size: 22, color: AppColors.secondary),
            const SizedBox(width: 6),
            Text(
              title,
              style: AppTypography.labelMd(
                color: AppColors.navyAnchor,
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Wrap(
          spacing: 10,
          runSpacing: 10,
          children: slots.map((s) => _buildSlotCard(s)).toList(),
        ),
      ],
    );
  }

  Widget _buildSlotCard(CatalogSlot slot) {
    final isSelected = _selectedSlot?.id == slot.id;
    final isBookable = slot.bookable && (_remaining(slot)) > 0;
    final capacity = slot.availableCapacity ?? 0;
    final startDisplay = slot.startTime.length >= 5
        ? slot.startTime.substring(0, 5)
        : slot.startTime;
    final endDisplay = slot.endTime.length >= 5
        ? slot.endTime.substring(0, 5)
        : slot.endTime;

    final cardWidth = (MediaQuery.sizeOf(context).width - 40 - 10) / 2;

    return InkWell(
      onTap: isBookable
          ? () {
              setState(() {
                _select(slot);
              });
            }
          : null,
      borderRadius: AppShapes.radiusDefault,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        width: cardWidth,
        padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 12),
        decoration: BoxDecoration(
          color: !isBookable
              ? AppColors.surfaceContainerHigh.withValues(alpha: 0.35)
              : isSelected
                  ? AppColors.secondary.withValues(alpha: 0.08)
                  : AppColors.surfaceContainerLowest,
          borderRadius: AppShapes.radiusDefault,
          border: Border.all(
            color: !isBookable
                ? AppColors.surfaceVariant
                : isSelected
                    ? AppColors.secondary
                    : AppColors.surfaceVariant.withValues(alpha: 0.8),
            width: isSelected ? 1.8 : 1.0,
          ),
          boxShadow: isSelected ? AppShapes.shadowLevel1 : null,
        ),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    children: [
                      Text(
                        startDisplay,
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                          color: !isBookable
                              ? AppColors.outline
                              : isSelected
                                  ? AppColors.secondary
                                  : AppColors.onSurface,
                        ),
                      ),
                      const SizedBox(width: 4),
                      Text(
                        '~ $endDisplay',
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w500,
                          color: AppColors.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 3),
                  if (slot.price != null)
                    Text(
                      _formatPrice(slot.price!),
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                        color: !isBookable
                            ? AppColors.outline
                            : AppColors.primary,
                      ),
                    ),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
              decoration: BoxDecoration(
                color: !isBookable
                    ? AppColors.surfaceVariant
                    : capacity <= 5
                        ? const Color(0xFFFFF3E0)
                        : const Color(0xFFE0F2F1),
                borderRadius: AppShapes.radiusFull,
              ),
              child: Text(
                Localizations.localeOf(context).languageCode == 'en'
                    ? (isBookable ? '$capacity left' : 'Unavailable')
                    : (isBookable ? 'Còn $capacity' : 'Hết ca'),
                style: TextStyle(
                  fontSize: 10,
                  fontWeight: FontWeight.w700,
                  color: !isBookable
                      ? AppColors.outline
                      : capacity <= 5
                          ? const Color(0xFFE65100)
                          : AppColors.secondary,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildBottomBar() {
    final slot = _selectedSlot;
    final hasSelection = slot != null && slot.bookable &&
        _units * slot.guestsPerUnit <= _remaining(slot);
    final optId = slot?.optionId ?? _optionId ?? widget.service.options.firstOrNull?.id;
    final promo = ServicePromotionHelper.summarize(
      widget.service,
      optionId: optId,
      overrideBasePrice: slot?.price?.round(),
    );
    final useRegular = _useRegularPriceOverride || promo.flashSaleUserExhausted;
    final unitPrice = useRegular ? promo.basePrice : promo.effectivePrice;
    final totalPrice = unitPrice * _units;
    final strikePrice = useRegular ? null : promo.strikethroughPrice;
    if (widget.isCartEdit) {
      return _editTotal(
        slot,
        unitPrice: unitPrice,
        flashSaleId: useRegular ? null : promo.bestFlashSale?.flashSaleId,
        originalUnitPrice: strikePrice,
      );
    }

    return Container(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 18),
      decoration: BoxDecoration(
        color: AppColors.surfaceContainerLowest,
        boxShadow: [
          BoxShadow(
            color: AppColors.navyAnchor.withValues(alpha: 0.08),
            blurRadius: 16,
            offset: const Offset(0, -4),
          ),
        ],
        border: Border(
          top: BorderSide(
            color: AppColors.surfaceVariant.withValues(alpha: 0.8),
            width: 0.8,
          ),
        ),
      ),
      child: SafeArea(
        top: false,
        child: Row(
          children: [
            Expanded(
              child: hasSelection
                  ? Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.baseline,
                          textBaseline: TextBaseline.alphabetic,
                          children: [
                            Text(
                              _formatPrice(totalPrice),
                              style: AppTypography.headlineSm(
                                color: AppColors.primary,
                                fontWeight: FontWeight.w800,
                              ).copyWith(fontSize: 20),
                            ),
                            if (strikePrice != null) ...[
                              const SizedBox(width: 6),
                              Text(
                                _formatPrice(strikePrice * _units),
                                style: AppTypography.bodySm(
                                  color: AppColors.outline,
                                ).copyWith(
                                  decoration: TextDecoration.lineThrough,
                                ),
                              ),
                            ],
                          ],
                        ),
                        if (promo.flashSaleUserExhausted)
                          Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: LocalizedText(
                              'Đã hết lượt Flash Sale cá nhân • Áp dụng giá thường',
                              style: AppTypography.labelSm(
                                color: AppColors.onSurfaceVariant,
                                fontWeight: FontWeight.w600,
                              ).copyWith(fontSize: 10.5),
                            ),
                          )
                        else if (!useRegular && promo.hasFlashSale)
                          Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: LocalizedText(
                              'Flash Sale -${promo.discountPercent}% • Còn ${promo.bestFlashSale!.remainingQuota} suất'
                              '${promo.bestFlashSale!.userRemaining != null ? ' (bạn còn ${promo.bestFlashSale!.userRemaining})' : ''}',
                              style: AppTypography.labelSm(
                                color: const Color(0xFFB91C1C),
                                fontWeight: FontWeight.w700,
                              ).copyWith(fontSize: 10.5),
                            ),
                          ),
                      ],
                    )
                  : LocalizedText(
                      'Chưa chọn khung giờ',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w500,
                        color: AppColors.outline,
                      ),
                    ),
            ),
            const SizedBox(width: 12),
              // Nút Thêm vào giỏ hàng (Icon Button)
              InkWell(
                onTap: hasSelection && !_holding ? _addToCart : null,
                borderRadius: AppShapes.radiusFull,
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 200),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: hasSelection && !_holding
                        ? AppColors.secondary.withValues(alpha: 0.12)
                        : AppColors.surfaceVariant.withValues(alpha: 0.5),
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: hasSelection && !_holding
                          ? AppColors.secondary.withValues(alpha: 0.35)
                          : Colors.transparent,
                      width: 1.2,
                    ),
                  ),
                  child: Icon(
                    Icons.add_shopping_cart_rounded,
                    size: 22,
                    color: hasSelection && !_holding
                        ? AppColors.secondary
                        : AppColors.tertiary,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              // Nút Giữ chỗ ngay (Primary CTA)
              InkWell(
                onTap: hasSelection && !_holding ? _submitBooking : null,
                borderRadius: AppShapes.radiusFull,
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 200),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 20,
                    vertical: 13,
                  ),
                  decoration: BoxDecoration(
                    color: hasSelection && !_holding
                        ? AppColors.secondary
                        : AppColors.surfaceVariant,
                    borderRadius: AppShapes.radiusFull,
                    boxShadow: hasSelection ? AppShapes.shadowLevel1 : null,
                  ),
                  child: _holding
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: AppColors.onSecondary,
                          ),
                        )
                      : Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            LocalizedText(
                              'Đặt ngay',
                              style: AppTypography.labelLg(
                                color: hasSelection
                                    ? AppColors.onSecondary
                                    : AppColors.outline,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(width: 6),
                            Icon(
                              Icons.arrow_forward_rounded,
                              size: 22,
                              color: hasSelection
                                  ? AppColors.onSecondary
                                  : AppColors.tertiary,
                            ),
                          ],
                        ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
