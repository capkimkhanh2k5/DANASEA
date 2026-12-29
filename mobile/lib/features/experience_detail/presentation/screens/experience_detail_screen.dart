import 'package:mobile/core/widgets/app_dialog.dart';
import 'package:mobile/core/widgets/feedback_dialog.dart';
import 'package:mobile/shared/widgets/missing_service_image.dart';
import 'package:mobile/core/l10n/app_localizations.dart';
import 'package:mobile/features/chat/presentation/screens/assistant_insights.dart';
import 'package:flutter/material.dart';
import 'slot_selection.dart';
import '../../../auth/presentation/account_access.dart';
import 'package:flutter/services.dart';
import '../../../../core/auth/auth_session.dart';
import '../../../../core/data/assistant_repository.dart';
import '../../../../core/data/catalog_repository.dart';
import '../../../../core/data/review_repository.dart';
import '../../../../core/models/danasea_models.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';
import '../../../../shared/widgets/app_pill_button.dart';
import '../../../../core/utils/service_promotion_helper.dart';
import '../../../cart/data/cart_manager.dart';
import '../../../cart/presentation/screens/cart_screen.dart';
import '../../../checkout/presentation/screens/checkout_screen.dart';
import '../widgets/alarm_wheel_date_picker.dart';
import '../widgets/fly_to_cart_animator.dart';

class ExperienceDetailScreen extends StatefulWidget {
  final DateTime? initialDate;
  final int? initialGuests;
  final ServiceModel service;
  final VoidCallback? onAddToCart;
  final Future<void> Function()? onToggleFavorite;
  final bool favoriteBusy;
  final VoidCallback? onOpenVendor;
  final VoidCallback? onOpenBooking;
  final Function(ServiceModel service, ServiceSlotModel slot, int guests)?
      onBookNow;
  final CatalogRepository? catalogRepository;

  const ExperienceDetailScreen({
    super.key,
    required this.service,
    this.initialDate,
    this.initialGuests,
    this.onAddToCart,
    this.onToggleFavorite,
    this.favoriteBusy = false,
    this.onOpenVendor,
    this.onOpenBooking,
    this.onBookNow,
    this.catalogRepository,
  });

  @override
  State<ExperienceDetailScreen> createState() => _ExperienceDetailScreenState();
}

class _ExperienceDetailScreenState extends State<ExperienceDetailScreen>
    with TickerProviderStateMixin {
  // Soft pale cyan background matching coastal aesthetic & reference
  static const Color _screenBgColor = Color(0xFFF8FAFA);
  final GlobalKey _cartTopNavKey = GlobalKey();
  final GlobalKey _addToCartButtonKey = GlobalKey();
  late AnimationController _cartBounceController;
  late Animation<double> _cartBounceAnimation;
  final ReviewRepository _reviewRepository = ReviewRepository();
  late bool _isFavorite;
  int _currentImageIndex = 0;
  bool _isDescriptionExpanded = false;
  List<ReviewModel> _reviews = [];
  int _reviewPage = 0;
  int _reviewTotalPages = 1;
  int _reviewTotalElements = 0;
  bool _loadingReviews = true;
  bool _loadingMoreReviews = false;
  bool _reviewActionBusy = false;
  String? _reviewsError;
  Map<String, dynamic>? _aiReviewSummary;
  bool _loadingAiSummary = false;
  String? _aiSummaryError;


  late final ScrollController _scrollController;
  bool _isScrolled = false;

  // Inline Schedule & Booking State
  DateTime _selectedDate = DateTime.now();

  bool _datePickedManually = false;
  bool _useRegularPriceOverride = false;

  String _formatWeekdayFull(DateTime dt) {
    const days = [
      'Thứ 2',
      'Thứ 3',
      'Thứ 4',
      'Thứ 5',
      'Thứ 6',
      'Thứ 7',
      'Chủ Nhật',
    ];
    return days[dt.weekday - 1];
  }

  List<ServiceSlotModel> _getDisplaySlots() => _availableSlots;

  Widget _buildTimePill(ServiceSlotModel slot) {
    final isSelected = _selectedSlot != null &&
        (_selectedSlot!.id == slot.id && _selectedSlot!.optionId == slot.optionId);

    return Expanded(
      child: InkWell(
        onTap: !slot.isAvailable ? null : () {
          HapticFeedback.selectionClick();
          setState(() {
            _selectSlot(slot);
          });
        },
        borderRadius: BorderRadius.circular(12),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 150),
          height: 38,
          decoration: BoxDecoration(
            color: isSelected
                ? AppColors.secondary
                : Colors.white,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: isSelected
                  ? AppColors.secondary
                  : AppColors.borderSubtle,
              width: isSelected ? 1.4 : 0.8,
            ),
            boxShadow: [
              BoxShadow(
                color: isSelected
                    ? AppColors.secondary.withValues(alpha: 0.22)
                    : Colors.black.withValues(alpha: 0.025),
                blurRadius: 6,
                offset: const Offset(0, 1),
              ),
            ],
          ),
          alignment: Alignment.center,
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              widget.service.options.length > 1
                  ? '${_formatSlotTime(slot)} · ${widget.service.options.where((option)=>option.id==slot.optionId).firstOrNull?.name ?? ""}'
                  : _formatSlotTime(slot),
              style: TextStyle(
                fontSize: 12,
                fontWeight: isSelected ? FontWeight.w800 : FontWeight.w600,
                color: isSelected ? Colors.white : AppColors.onSurface,
                letterSpacing: -0.2,
              ),
            ),
          ),
        ),
      ),
    );
  }
  List<CatalogSlot> _catalogSlots = [];
  List<ServiceSlotModel> _availableSlots = [];
  ServiceSlotModel? _selectedSlot;
  int _guestCount = 1;
  int _packages = 1;
  int get _units => _selectedSlot?.perPackage == true ? _packages : _guestCount;
  bool _isBookingSubmitting = false;
  final GlobalKey _scheduleSectionKey = GlobalKey();

  @override
  void initState() {
    super.initState();
    _selectedDate = widget.initialDate ?? _selectedDate;
    if ((widget.initialGuests ?? 0) > 0) _guestCount = widget.initialGuests!;
    _isFavorite = widget.service.isFavorite;
    _reviewTotalElements = widget.service.ratingCount;
    _catalogSlots = List.from(widget.service.catalogSlots);
    _scrollController = ScrollController();
    _scrollController.addListener(() {
      final scrolled = _scrollController.hasClients && _scrollController.offset > 80;
      if (scrolled != _isScrolled) {
        setState(() => _isScrolled = scrolled);
      }
    });

    _cartBounceController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 320),
    );
    _cartBounceAnimation = TweenSequence<double>([
      TweenSequenceItem(
        tween: Tween<double>(begin: 1.0, end: 1.35)
            .chain(CurveTween(curve: Curves.easeOut)),
        weight: 45,
      ),
      TweenSequenceItem(
        tween: Tween<double>(begin: 1.35, end: 0.92)
            .chain(CurveTween(curve: Curves.easeInOut)),
        weight: 30,
      ),
      TweenSequenceItem(
        tween: Tween<double>(begin: 0.92, end: 1.0)
            .chain(CurveTween(curve: Curves.easeOutBack)),
        weight: 25,
      ),
    ]).animate(_cartBounceController);
    if (_catalogSlots.isEmpty) {
      _fetchLiveCatalogSlots();
    } else {
      _showInitialSlots();
    }
    _loadReviews();
    if (hasCustomerAccount) _loadAiReviewSummary();
  }

  Future<void> _loadAiReviewSummary() async {
    if (widget.service.id.trim().isEmpty) return;
    setState(() {
      _loadingAiSummary = true;
      _aiSummaryError = null;
    });
    try {
      final summary = await AssistantRepository.instance.getReviewSummary(
        widget.service.id,
      );
      if (!mounted) return;
      setState(() {
        _aiReviewSummary = summary.isNotEmpty ? summary : null;
      });
    } on AuthFailure catch (e) {
      if (mounted) {
        setState(() => _aiSummaryError = e.message);
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => _aiSummaryError = 'Không thể tải tóm tắt đánh giá AI.',
        );
      }
    } finally {
      if (mounted) {
        setState(() => _loadingAiSummary = false);
      }
    }
  }

  @override
  void dispose() {
    _cartBounceController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _loadReviews({bool loadMore = false}) async {
    if (loadMore) {
      if (_loadingMoreReviews || _reviewPage + 1 >= _reviewTotalPages) return;
      setState(() => _loadingMoreReviews = true);
    } else {
      setState(() {
        _loadingReviews = true;
        _reviewsError = null;
      });
    }
    try {
      final targetPage = loadMore ? _reviewPage + 1 : 0;
      final page = await _reviewRepository.getServiceReviews(
        widget.service.id,
        page: targetPage,
        size: 10,
      );
      if (!mounted) return;
      setState(() {
        if (loadMore) {
          _reviews = [..._reviews, ...page.content];
        } else {
          _reviews = page.content;
        }
        _reviewPage = page.page;
        _reviewTotalPages = page.totalPages;
        _reviewTotalElements = page.totalElements;
      });
    } on AuthFailure catch (e) {
      if (mounted && !loadMore) {
        setState(() => _reviewsError = e.message);
      }
    } catch (_) {
      if (mounted && !loadMore) {
        setState(
          () => _reviewsError =
              'Không thể tải danh sách đánh giá. Vui lòng thử lại.',
        );
      }
    } finally {
      if (mounted) {
        setState(() {
          _loadingReviews = false;
          _loadingMoreReviews = false;
        });
      }
    }
  }

  Future<void> _openEditReviewDialog(ReviewModel rev) async {
    if (_reviewActionBusy) return;
    int selectedRating = rev.rating;
    final commentCtrl = TextEditingController(text: rev.comment);
    final updated = await showAppDialog<bool>(
      context: context,
      backgroundColor: _screenBgColor,
      showCloseButton: false,
      builder: (sheetContext) {
        return StatefulBuilder(
          builder: (sheetContext, setSheetState) {
            return Padding(
              padding: const EdgeInsets.only(
                left: AppShapes.gutterMobile,
                right: AppShapes.gutterMobile,
                top: AppShapes.gutterMobile,
                bottom: AppShapes.gutterMobile,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: LocalizedText(
                          'Chỉnh sửa đánh giá',
                          style: AppTypography.headlineSm(
                            color: AppColors.onSurface,
                          ),
                        ),
                      ),
                      IconButton(
                        icon: const Icon(Icons.close_rounded, color: AppColors.tertiary),
                        onPressed: () => Navigator.pop(sheetContext, false),
                      ),
                    ],
                  ),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: List.generate(5, (idx) {
                      final star = idx + 1;
                      return IconButton(
                        icon: Icon(
                          star <= selectedRating
                              ? Icons.star_rounded
                              : Icons.star_border_rounded,
                          color: AppColors.iconRating,
                          size: 24,
                        ),
                        onPressed: () =>
                            setSheetState(() => selectedRating = star),
                      );
                    }),
                  ),
                  const SizedBox(height: 8),
                  Container(
                    decoration: BoxDecoration(
                      color: AppColors.surfaceContainerLow,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: AppColors.borderSubtle),
                    ),
                    child: TextField(
                      controller: commentCtrl,
                      maxLines: 3,
                      decoration: InputDecoration(
                        hintText: tr(sheetContext, 'Nội dung đánh giá...'),
                        contentPadding: const EdgeInsets.all(10),
                        border: InputBorder.none,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  AppPillButton(
                    label: 'Lưu thay đổi',
                    variant: AppButtonVariant.primary,
                    width: double.infinity,
                    onPressed: () => Navigator.pop(sheetContext, true),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
    if (updated != true || !mounted) return;
    final newComment = commentCtrl.text.trim();
    if (newComment.isEmpty) return;

    setState(() => _reviewActionBusy = true);
    try {
      await _reviewRepository.updateReview(
        reviewId: rev.id,
        rating: selectedRating,
        comment: newComment,
        images: rev.images,
      );
      if (!mounted) return;
      FeedbackDialog.success.show(context, 'Đã cập nhật đánh giá trải nghiệm biển!');
      _loadReviews();
    } on AuthFailure catch (e) {
      if (mounted) {
        FeedbackDialog.error.show(context, e.message);
      }
    } catch (_) {
      if (mounted) {
        FeedbackDialog.error.show(context, 'Không thể cập nhật đánh giá. Vui lòng thử lại.');
      }
    } finally {
      if (mounted) setState(() => _reviewActionBusy = false);
    }
  }

  Future<void> _openFlagReviewDialog(ReviewModel rev) async {
    if (!requireCustomerAccount(context)) return;
    if (_reviewActionBusy) return;
    final reasonCtrl = TextEditingController();
    final submitted = await showDialog<bool>(
      context: context,
      builder: (dialogContext) {
        return AppAlertDialog(
          title: const LocalizedText('Báo cáo đánh giá vi phạm'),
          content: TextField(
            controller: reasonCtrl,
            maxLines: 3,
            decoration: InputDecoration(
              hintText: tr(
                dialogContext,
                'Nhập lý do báo cáo (ngôn từ không phù hợp, spam...)',
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const LocalizedText('Hủy'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.error,
              ),
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const LocalizedText(
                'Gửi báo cáo',
                style: TextStyle(color: Colors.white),
              ),
            ),
          ],
        );
      },
    );
    if (submitted != true || !mounted) return;
    final reason = reasonCtrl.text.trim();
    if (reason.isEmpty) {
      FeedbackDialog.warning.show(context, 'Vui lòng nhập lý do báo cáo đánh giá.');
      return;
    }

    setState(() => _reviewActionBusy = true);
    try {
      await _reviewRepository.flagReview(reviewId: rev.id, reason: reason);
      if (!mounted) return;
      FeedbackDialog.success.show(context, 'Đã gửi báo cáo đánh giá cho bộ phận kiểm duyệt.');
      _loadReviews();
    } on AuthFailure catch (e) {
      if (mounted) {
        FeedbackDialog.error.show(context, e.message);
      }
    } catch (_) {
      if (mounted) {
        FeedbackDialog.error.show(context, 'Không thể gửi báo cáo đánh giá. Vui lòng thử lại.');
      }
    } finally {
      if (mounted) setState(() => _reviewActionBusy = false);
    }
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

  String _formatSlotTime(ServiceSlotModel slot) {
    String clean(String s) {
      final parts = s.split(':');
      if (parts.length >= 2) {
        return '${parts[0].padLeft(2, '0')}:${parts[1].padLeft(2, '0')}';
      }
      return s;
    }
    final start = clean(slot.startTime);
    final end = clean(slot.endTime);
    if (end.isNotEmpty && end != start) {
      return '$start - $end';
    }
    return start;
  }

  int? _resolveSlotPrice(ServiceSlotModel slot) {
    return _catalogSlots
        .where((s) => s.id == slot.id && s.optionId == slot.optionId)
        .firstOrNull
        ?.price
        ?.round();
  }

  Future<void> _fetchLiveCatalogSlots() async {
    try {
      final repo = widget.catalogRepository ?? CatalogRepository();
      final liveSlots = await repo.slotsForService(widget.service);
      if (!mounted) return;
      _catalogSlots = liveSlots;
      _showInitialSlots();
    } catch (_) {}
  }

  void _showInitialSlots() {
    if (!_datePickedManually && widget.initialDate == null && _catalogSlots.isNotEmpty) {
      final first = _catalogSlots.where((s) => s.bookable &&
          (s.availableCapacity ?? widget.service.capacityPerSlot) > 0).firstOrNull;
      _selectedDate = DateTime.tryParse((first ?? _catalogSlots.first).date) ??
          _selectedDate;
    }
    _loadSlotsForDate(_selectedDate);
  }

  void _loadSlotsForDate(DateTime date) {
    final dateStr =
        '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';
    final matchingSlots =
        _catalogSlots.where((s) => s.date == dateStr).toList();

    List<ServiceSlotModel> slots = [];
    if (matchingSlots.isNotEmpty) {
      slots = matchingSlots.map((cs) {
        final cap = cs.availableCapacity ?? widget.service.capacityPerSlot;
        return ServiceSlotModel(
          id: cs.id,
          pricingUnit: cs.pricingUnit,
          maxPaxPerPackage: cs.maxPaxPerPackage,
          optionId: cs.optionId,
          serviceId: widget.service.id,
          date: date,
          startTime: cs.startTime,
          endTime: cs.endTime,
          capacity: cap,
          bookedCount: cs.bookable ? 0 : cap,
          status: cs.bookable ? SlotStatus.open : SlotStatus.closed,
        );
      }).toList();
    }

    setState(() {
      _availableSlots = slots;
      _selectSlot(selectAvailableSlot(slots, _selectedSlot));
    });
  }

  int _guestLimit(ServiceSlotModel slot) {
    final cart = CartManager.instance;
    final left = cart.remainingFor(widget.service.id, slot.id, slot.remainingSlots);
    if (_useRegularPriceOverride) {
      return left * slot.guestsPerUnit;
    }
    final sale = ServicePromotionHelper.resolveOptionFlashSale(
      widget.service.flashSales, slot.optionId ?? widget.service.options.firstOrNull?.id);
    return cart.availableUnits(left, sale) * slot.guestsPerUnit;
  }

  void _selectSlot(ServiceSlotModel? slot) {
    _selectedSlot = slot;
    if (slot == null) return;
    final limit = _guestLimit(slot);
    _packages = slot.unitsFor(_guestCount.clamp(1, limit > 0 ? limit : 1));
    if (limit == 0 || _guestCount <= limit) return;
    _guestCount = limit;
    final count = _guestCount;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _notify(Localizations.localeOf(context).languageCode == 'en'
        ? 'Only $count spots left. Guest count adjusted to $count.'
        : 'Ca này chỉ còn $count chỗ. Đã điều chỉnh số khách xuống $count.');
    });
  }

  void _notify(String text) {
    FeedbackDialog.warning.show(context, text);
  }

  bool get _canBook => _selectedSlot?.isAvailable == true &&
      _units * _selectedSlot!.guestsPerUnit <= _guestLimit(_selectedSlot!);

  void _cartLimit() => _notify(Localizations.localeOf(context).languageCode == 'en'
      ? 'Cart quantity exceeds the remaining spots for this slot.'
      : 'Tổng số khách trong giỏ vượt quá số chỗ còn lại của ca này.');

  Future<void> _handleBookNow({bool isInstantCheckout = true}) async {
    if (!requireCustomerAccount(context)) return;
    final slot = _selectedSlot;
    if (slot == null) {
      FeedbackDialog.warning.show(context, 'Vui lòng chọn suất biển trước khi đặt!');
      if (_scheduleSectionKey.currentContext != null) {
        Scrollable.ensureVisible(
          _scheduleSectionKey.currentContext!,
          duration: const Duration(milliseconds: 500),
          curve: Curves.easeInOutCubic,
          alignment: 0.5,
        );
      }
      return;
    }

    if (!_canBook) return;
    if (!isInstantCheckout) {
      if (widget.onAddToCart != null) {
        widget.onAddToCart!();
      } else {
        final catalogSlot = CatalogSlot(
          id: slot.id,
          pricingUnit: slot.pricingUnit,
          maxPaxPerPackage: slot.maxPaxPerPackage,
          optionId: slot.optionId,
          date:
              '${slot.date.year}-${slot.date.month.toString().padLeft(2, '0')}-${slot.date.day.toString().padLeft(2, '0')}',
          startTime: slot.startTime,
          endTime: slot.endTime,
          availableCapacity: slot.capacity,
          bookable: true,
        );
        final optId = slot.optionId ??
            (widget.service.options.length == 1
                ? widget.service.options.first.id
                : null);
        final promo = ServicePromotionHelper.summarize(
          widget.service,
          optionId: optId,
          overrideBasePrice: _resolveSlotPrice(slot),
        );
        final useRegular = _useRegularPriceOverride || promo.flashSaleUserExhausted;
        final added = CartManager.instance.addItem(
          service: widget.service,
          slot: catalogSlot,
          quantity: _guestCount,
          packageCount: _packages,
          optionId: optId,
          flashSaleId: useRegular ? null : promo.bestFlashSale?.flashSaleId,
          unitPrice: useRegular ? promo.basePrice : promo.effectivePrice,
          originalUnitPrice: useRegular ? promo.basePrice : (promo.strikethroughPrice ?? promo.basePrice),
        );
        if (!added) { _cartLimit(); return; }
      }
      FeedbackDialog.success.show(context, 'Đã thêm ${widget.service.name} ($_guestCount khách) vào giỏ hàng!');
      return;
    }

    if (widget.onBookNow != null) {
      widget.onBookNow!(widget.service, slot, _guestCount);
      return;
    }

    setState(() => _isBookingSubmitting = true);
    try {
      final optId = slot.optionId ?? (widget.service.options.length == 1
          ? widget.service.options.first.id
          : null);
      if (optId == null) {
        throw AuthFailure('Vui lòng chọn gói dịch vụ trước khi đặt chỗ.');
      }
      final promo = ServicePromotionHelper.summarize(
        widget.service,
        optionId: optId,
        overrideBasePrice: _resolveSlotPrice(slot),
      );
      final useRegular = _useRegularPriceOverride || promo.flashSaleUserExhausted;
      final flashSaleId = useRegular ? null : promo.bestFlashSale?.flashSaleId;
      if (!mounted) return;
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => CheckoutScreen(
            selectedItems: [
              CartItemData(
                id: 'direct:${slot.id}:$optId',
                service: widget.service,
                slot: slot,
                quantity: _guestCount,
                packageCount: _packages,
                optionId: optId,
                flashSaleId: flashSaleId,
                unitPrice: useRegular ? promo.basePrice : promo.effectivePrice,
                originalUnitPrice: promo.basePrice,
              ),
            ],
          ),
        ),
      );
    } on AuthFailure catch (e) {
      if (!mounted) return;
      FeedbackDialog.error.show(context, e.message);
    } catch (_) {
      if (!mounted) return;
      FeedbackDialog.warning.show(context, 'Không thể mở thông tin đặt chỗ.');
    } finally {
      if (mounted) setState(() => _isBookingSubmitting = false);
    }
  }

  void _handleAddToCartWithFlyAnimation() {
    if (!requireCustomerAccount(context)) return;
    final slot = _selectedSlot;
    if (slot == null) {
      FeedbackDialog.warning.show(context, 'Vui lòng chọn suất biển trước khi thêm vào giỏ!');
      if (_scheduleSectionKey.currentContext != null) {
        Scrollable.ensureVisible(
          _scheduleSectionKey.currentContext!,
          duration: const Duration(milliseconds: 500),
          curve: Curves.easeInOutCubic,
          alignment: 0.5,
        );
      }
      return;
    }

    if (!_canBook) return;
    final quantity = _guestCount;
    final packages = _packages;
    if (quantity > _guestLimit(slot)) {
      _cartLimit();
      return;
    }
    HapticFeedback.lightImpact();

    final imageUrl = widget.service.imageUrls.isNotEmpty
        ? widget.service.imageUrls.first
        : null;

    FlyToCartAnimator.run(
      context: context,
      startKey: _addToCartButtonKey,
      endKey: _cartTopNavKey,
      imageUrl: imageUrl,
      onComplete: () {
        if (!mounted) return;

        final catalogSlot = CatalogSlot(
          id: slot.id,
          pricingUnit: slot.pricingUnit,
          maxPaxPerPackage: slot.maxPaxPerPackage,
          optionId: slot.optionId,
          date:
              '${slot.date.year}-${slot.date.month.toString().padLeft(2, '0')}-${slot.date.day.toString().padLeft(2, '0')}',
          startTime: slot.startTime,
          endTime: slot.endTime,
          availableCapacity: slot.capacity,
          bookable: true,
        );

        final optId = slot.optionId ??
            (widget.service.options.length == 1
                ? widget.service.options.first.id
                : null);
        final promo = ServicePromotionHelper.summarize(
          widget.service,
          optionId: optId,
          overrideBasePrice: _resolveSlotPrice(slot),
        );
        final useRegular = _useRegularPriceOverride || promo.flashSaleUserExhausted;
        final added = CartManager.instance.addItem(
          service: widget.service,
          slot: catalogSlot,
          quantity: quantity,
          packageCount: packages,
          optionId: optId,
          flashSaleId: useRegular ? null : promo.bestFlashSale?.flashSaleId,
          unitPrice: useRegular ? promo.basePrice : promo.effectivePrice,
          originalUnitPrice: useRegular ? promo.basePrice : (promo.strikethroughPrice ?? promo.basePrice),
        );

        HapticFeedback.selectionClick();
        if (!added) { _cartLimit(); return; }
        _cartBounceController.forward(from: 0.0);
      },
    );
  }

  Widget _buildCounterButton({
    required IconData icon,
    required bool enabled,
    required VoidCallback onTap,
  }) {
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: enabled ? onTap : null,
        borderRadius: BorderRadius.circular(20),
        child: Container(
          width: 32,
          height: 32,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: enabled
                ? Colors.white
                : AppColors.surfaceContainerHigh.withValues(alpha: 0.5),
            border: Border.all(
              color: enabled
                  ? AppColors.borderSubtle
                  : AppColors.borderSubtle.withValues(alpha: 0.3),
              width: 0.8,
            ),
          ),
          child: Icon(
            icon,
            size: 22,
            color: enabled ? AppColors.secondary : AppColors.tertiary,
          ),
        ),
      ),
    );
  }

  Widget _buildConnectedMetricsBar(ServiceModel service) {
    final durationText = service.durationMinutes >= 60
        ? '${(service.durationMinutes / 60).toStringAsFixed(service.durationMinutes % 60 == 0 ? 0 : 1)} giờ'
        : '${service.durationMinutes} phút';
    final capacity = service.capacityPerSlot > 0
        ? service.capacityPerSlot
        : _selectedSlot == null ? null : _guestLimit(_selectedSlot!);
    final guestsText = capacity == null ? '—' : '$capacity khách';
    final cancellationText = service.cancellationPolicy.trim();

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: AppColors.borderSubtle.withValues(alpha: 0.85),
          width: 0.8,
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.03),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: IntrinsicHeight(
        child: Row(
          children: [
            Expanded(
              child: _buildMetricCell(
                icon: Icons.timer_rounded,
                value: durationText,
              ),
            ),
            _buildMetricDivider(),
            Expanded(
              child: _buildMetricCell(
                icon: Icons.groups_rounded,
                value: guestsText,
              ),
            ),
            if (service.weatherSensitive != null) ...[
              _buildMetricDivider(),
              Expanded(
                child: _buildMetricCell(
                  icon: Icons.health_and_safety_rounded,
                  value: tr(context, service.weatherSensitive! ? 'An toàn biển' : 'Tiêu chuẩn'),
                ),
              ),
            ],
            if (cancellationText.isNotEmpty) ...[
              _buildMetricDivider(),
              Expanded(
                child: _buildMetricCell(
                  icon: Icons.verified_user_rounded,
                  value: cancellationText,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildMetricDivider() {
    return Container(
      width: 0.8,
      margin: const EdgeInsets.symmetric(vertical: 10),
      color: AppColors.borderSubtle.withValues(alpha: 0.7),
    );
  }

  Widget _buildMetricCell({
    required IconData icon,
    required String value,
  }) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 13, horizontal: 4),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(
            icon,
            size: 22,
            color: AppColors.secondary,
          ),
          const SizedBox(height: 6),
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: Color(0xFF1F2937),
              letterSpacing: -0.2,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildInlineScheduleSection() {
    final slot = _selectedSlot;
    final options = widget.service.options;
    final optionId = slot?.optionId ?? (options.length == 1 ? options.single.id : null);
    final optionName = options.where((o) => o.id == optionId).firstOrNull?.name.trim();
    final english = Localizations.localeOf(context).languageCode == 'en';
    final available = slot == null ? 0 : _guestLimit(slot);
    final sale = slot == null ? null : ServicePromotionHelper.resolveOptionFlashSale(
        widget.service.flashSales, slot.optionId ?? widget.service.options.firstOrNull?.id);
    final maxAllowed = slot?.perPackage == true
        ? (_packages * slot!.guestsPerUnit).clamp(0, available) : available;

    return Container(
      key: _scheduleSectionKey,
      margin: const EdgeInsets.only(top: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Section Title
          LocalizedText(
            'Lịch khởi hành & Suất biển',
            style: AppTypography.headlineSm(
              color: AppColors.onSurface,
              fontWeight: FontWeight.w700,
            ).copyWith(fontSize: 16),
          ),
          const SizedBox(height: 10),

          // ROW: BÊN TRÁI (THỨ & NGÀY) & BÊN PHẢI (4 KHUNG GIỜ 2 HÀNG)
          Builder(
            builder: (context) {
              final displaySlots = _getDisplaySlots();

              return Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // BÊN TRÁI: NGÀY KHỞI HÀNH (Thứ 6 \n 30/10) - Bấm mở bảng cuộn giữa màn hình
                  InkWell(
                    onTap: () async {
                      HapticFeedback.selectionClick();
                      final picked = await AlarmWheelDateDialog.show(
                        context,
                        initialDate: _selectedDate,
                      );
                      if (picked != null && mounted) {
                        setState(() {
                          _datePickedManually = true;
                          _selectedDate = picked;
                          _loadSlotsForDate(picked);
                        });
                      }
                    },
                    borderRadius: BorderRadius.circular(14),
                    child: Container(
                      width: 96,
                      height: 84,
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: AppColors.secondary.withValues(alpha: 0.45),
                          width: 1.2,
                        ),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.03),
                            blurRadius: 6,
                            offset: const Offset(0, 1),
                          ),
                        ],
                      ),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(
                            _formatWeekdayFull(_selectedDate),
                            style: const TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w500,
                              color: AppColors.secondary,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${_selectedDate.day.toString().padLeft(2, '0')}/${_selectedDate.month.toString().padLeft(2, '0')}',
                            style: const TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.w600,
                              color: AppColors.secondary,
                              letterSpacing: -0.2,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),

                  Expanded(
                    child: displaySlots.isEmpty
                        ? const LocalizedText('Không có khung giờ khả dụng cho ngày này.')
                        : Column(
                            children: [
                              for (var i = 0; i < displaySlots.length; i += 2)
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 8),
                                  child: Row(
                                    children: [
                                      _buildTimePill(displaySlots[i]),
                                      const SizedBox(width: 8),
                                      if (i + 1 < displaySlots.length)
                                        _buildTimePill(displaySlots[i + 1])
                                      else
                                        const Expanded(child: SizedBox()),
                                    ],
                                  ),
                                ),
                            ],
                          ),
                  ),
                ],
              );
            },
          ),


          const SizedBox(height: 2),

          if (slot != null)
            SlotWeatherButton(slotId: slot.id, serviceId: widget.service.id),
          if (optionName != null && optionName.isNotEmpty)
            Container(
              width: double.infinity,
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.secondary.withValues(alpha: 0.07),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(english ? 'Service package' : 'Gói dịch vụ',
                      style: AppTypography.bodySm(color: AppColors.onSurfaceVariant)),
                  const SizedBox(height: 4),
                  Text(optionName, style: AppTypography.labelLg(
                    color: AppColors.onSurface, fontWeight: FontWeight.w700,
                  )),
                  if (slot != null && slot.perPackage) ...[
                    const SizedBox(height: 4),
                    Text(
                      _formatPrice(ServicePromotionHelper.summarize(
                        widget.service,
                        optionId: slot.optionId,
                        overrideBasePrice: _resolveSlotPrice(slot),
                      ).effectivePrice) + (english
                          ? '/package · ${available ~/ slot.guestsPerUnit} available'
                          : '/gói · Còn ${available ~/ slot.guestsPerUnit} gói'),
                      style: AppTypography.bodySm(color: AppColors.secondary),
                    ),
                  ],
                ],
              ),
            ),

          if (slot != null && slot.perPackage)
            Row(children: [
              const Expanded(child: LocalizedText('Số gói')),
              _buildCounterButton(icon: Icons.remove_rounded, enabled: _packages > 1,
                onTap: () => setState(() {
                  _packages--;
                  _guestCount = _guestCount.clamp(1, _packages * slot.guestsPerUnit);
                })),
              Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: Text('$_packages')),
              _buildCounterButton(icon: Icons.add_rounded,
                enabled: _packages * slot.guestsPerUnit < available,
                onTap: () => setState(() {
                  _packages++;
                  if (_guestCount < _packages) _guestCount = _packages;
                })),
            ]),
          if (sale != null && !_useRegularPriceOverride) ...[
            LocalizedText('Flash Sale • Còn ${sale.remainingQuota} suất'
                '${sale.userRemaining != null ? " • Bạn còn ${sale.userRemaining} suất" : (sale.maxPerUser == null ? "" : " • Tối đa ${sale.maxPerUser} suất/tài khoản")}',
                style: AppTypography.bodySm(color: AppColors.primary)),
            if (slot != null && sale.purchaseLimit < CartManager.instance.remainingFor(widget.service.id, slot.id, slot.remainingSlots))
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  style: TextButton.styleFrom(padding: EdgeInsets.zero, minimumSize: const Size(0, 28)),
                  onPressed: () => setState(() => _useRegularPriceOverride = true),
                  child: const LocalizedText('Đặt nhiều hơn với giá gốc', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                ),
              ),
          ] else if (_useRegularPriceOverride && sale != null) ...[
            Row(
              children: [
                const Expanded(
                  child: LocalizedText('Đang áp dụng giá gốc (không giới hạn Flash Sale)', style: TextStyle(fontSize: 12)),
                ),
                TextButton(
                  style: TextButton.styleFrom(padding: EdgeInsets.zero, minimumSize: const Size(0, 28)),
                  onPressed: () => setState(() {
                    _useRegularPriceOverride = false;
                    if (_selectedSlot != null) _selectSlot(_selectedSlot);
                  }),
                  child: const LocalizedText('Dùng Flash Sale', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                ),
              ],
            ),
          ] else if (ServicePromotionHelper.summarize(widget.service, optionId: slot?.optionId).flashSaleUserExhausted)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: LocalizedText(
                'Bạn đã dùng hết lượt Flash Sale cho gói này — áp dụng giá thường.',
                style: AppTypography.bodySm(color: AppColors.onSurfaceVariant),
              ),
            ),
          // 3. GUEST COUNTER ROW
          Container(
            margin: const EdgeInsets.only(top: 10),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: AppColors.borderSubtle,
                width: 0.8,
              ),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.03),
                  blurRadius: 6,
                  offset: const Offset(0, 1),
                ),
              ],
            ),
            child: Row(
              children: [
                const Icon(
                  Icons.people_rounded,
                  size: 22,
                  color: AppColors.tertiary,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      LocalizedText(
                        'Số lượng khách',
                        style: AppTypography.labelMd(
                          color: AppColors.onSurface,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      if (_selectedSlot != null)
                        LocalizedText(
                          _selectedSlot!.perPackage
                              ? 'Tối đa ${_selectedSlot!.guestsPerUnit} khách/gói'
                              : 'Tối đa $maxAllowed khách',
                          style: AppTypography.bodySm(
                            color: AppColors.onSurfaceVariant,
                          ).copyWith(fontSize: 11),
                        ),
                    ],
                  ),
                ),
                _buildCounterButton(
                  icon: Icons.remove_rounded,
                  enabled: _guestCount > (_selectedSlot?.perPackage == true ? _packages : 1),
                  onTap: () {
                    if (_guestCount > (_selectedSlot?.perPackage == true ? _packages : 1)) {
                      setState(() => _guestCount--);
                    }
                  },
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Text(
                    '$_guestCount',
                    style: AppTypography.labelLg(
                      color: AppColors.onSurface,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                _buildCounterButton(
                  icon: Icons.add_rounded,
                  enabled: _guestCount < maxAllowed,
                  onTap: () {
                    if (_guestCount < maxAllowed) {
                      setState(() => _guestCount++);
                    }
                  },
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final service = widget.service;
    final favorite = widget.onToggleFavorite != null ? service.isFavorite : _isFavorite;
    final images = service.imageUrls.where((url) => url.trim().isNotEmpty).toList();

    return Scaffold(
      backgroundColor: AppColors.surface,
      body: Stack(
        children: [
          // MAIN SCROLL CONTENT
          SingleChildScrollView(
            controller: _scrollController,
            padding: EdgeInsets.zero,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // 1. HERO IMAGE CAROUSEL
                Stack(
                  children: [
                    SizedBox(
                      height: 350,
                      width: double.infinity,
                      child: images.isEmpty ? const MissingServiceImage() : PageView.builder(
                        itemCount: images.length,
                        onPageChanged: (idx) {
                          setState(() => _currentImageIndex = idx);
                        },
                        itemBuilder: (context, index) {
                          return Image.network(
                            images[index],
                            fit: BoxFit.cover,
                            errorBuilder: (context, error, stackTrace) =>
                                Container(
                              color: AppColors.secondaryContainer,
                              child: const Center(
                                child: Icon(Icons.beach_access_rounded,
                                    size: 24, color: Colors.white),
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                    if (images.isNotEmpty)
                    Positioned(
                      bottom: 38,
                      right: 20,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: Colors.black.withValues(alpha: 0.6),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Text(
                          '${_currentImageIndex + 1}/${images.length}',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),

                // 2. OVERLAPPING CARD BODY (soft pale cyan background matching reference)
                Transform.translate(
                  offset: const Offset(0, -26),
                  child: Container(
                    decoration: BoxDecoration(
                      color: _screenBgColor,
                      borderRadius: const BorderRadius.vertical(
                          top: Radius.circular(30)),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withValues(alpha: 0.06),
                          blurRadius: 12,
                          offset: const Offset(0, -4),
                        ),
                      ],
                    ),
                    padding: const EdgeInsets.fromLTRB(20, 20, 20, 140),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        // ROW 1: TITLE & RATING (Danasea Coastal Avant-Garde)
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(
                              child: LocalizedText(
                                service.name,
                                style: AppTypography.headlineSm(
                                  color: AppColors.onSurface,
                                ).copyWith(
                                  fontSize: 17.5,
                                  fontWeight: FontWeight.w700,
                                  height: 1.25,
                                  letterSpacing: -0.2,
                                ),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 9, vertical: 5),
                              decoration: BoxDecoration(
                                color: Colors.white,
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(
                                  color: AppColors.borderSubtle.withValues(alpha: 0.8),
                                  width: 0.8,
                                ),
                                boxShadow: [
                                  BoxShadow(
                                    color: Colors.black.withValues(alpha: 0.03),
                                    blurRadius: 6,
                                    offset: const Offset(0, 1),
                                  ),
                                ],
                              ),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                crossAxisAlignment: CrossAxisAlignment.center,
                                children: [
                                  Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Text(
                                        service.avgRating.toStringAsFixed(1),
                                        style: AppTypography.labelMd(
                                          color: AppColors.onSurface,
                                          fontWeight: FontWeight.w700,
                                        ).copyWith(fontSize: 13.5),
                                      ),
                                      const SizedBox(width: 3),
                                      const Icon(Icons.star_rounded,
                                          color: AppColors.iconRating, size: 22),
                                    ],
                                  ),
                                  const SizedBox(height: 2),
                                  LocalizedText(
                                    '($_reviewTotalElements đánh giá)',
                                    style: AppTypography.labelSm(
                                      color: AppColors.onSurfaceVariant,
                                    ).copyWith(fontSize: 9.5),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 6),

                        // ROW 2: LOCATION
                        Row(
                          children: [
                            const Icon(
                              Icons.location_on_rounded,
                              size: 22,
                              color: AppColors.tertiary,
                            ),
                            const SizedBox(width: 4),
                            Expanded(
                              child: LocalizedText(
                                service.locationName,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: AppTypography.bodySm(
                                  color: AppColors.onSurfaceVariant,
                                ).copyWith(fontSize: 12),
                              ),
                            ),
                          ],
                        ),

                        // VENDOR / ĐƠN VỊ TỔ CHỨC & BADGE
                        if (service.vendorName.isNotEmpty) ...[
                          const SizedBox(height: 6),
                          InkWell(
                            onTap: widget.onOpenVendor,
                            borderRadius: BorderRadius.circular(8),
                            child: Row(
                              children: [
                                const Icon(
                                  Icons.storefront_rounded,
                                  size: 22,
                                  color: AppColors.secondary,
                                ),
                                const SizedBox(width: 4),
                                Flexible(
                                  child: Text(
                                    service.vendorName,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: AppTypography.bodySm(
                                      color: AppColors.onSurface,
                                      fontWeight: FontWeight.w600,
                                    ).copyWith(fontSize: 12),
                                  ),
                                ),
                                if (service.vendorBadge != VendorBadgeTier.none) ...[
                                  const SizedBox(width: 6),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                    decoration: BoxDecoration(
                                      color: service.vendorBadge == VendorBadgeTier.topRated
                                          ? const Color(0xFFFEF3C7)
                                          : const Color(0xFFD1FAE5),
                                      borderRadius: BorderRadius.circular(6),
                                      border: Border.all(
                                        color: service.vendorBadge == VendorBadgeTier.topRated
                                            ? const Color(0xFFF59E0B)
                                            : const Color(0xFF10B981),
                                        width: 0.8,
                                      ),
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Icon(
                                          service.vendorBadge == VendorBadgeTier.topRated
                                              ? Icons.workspace_premium_rounded
                                              : Icons.verified_rounded,
                                          size: 22,
                                          color: service.vendorBadge == VendorBadgeTier.topRated
                                              ? AppColors.iconRating
                                              : AppColors.secondary,
                                        ),
                                        const SizedBox(width: 3),
                                        LocalizedText(
                                          service.vendorBadge == VendorBadgeTier.topRated
                                              ? 'Đối tác hàng đầu'
                                              : 'Đã xác minh',
                                          style: TextStyle(
                                            fontSize: 10,
                                            fontWeight: FontWeight.w700,
                                            color: service.vendorBadge == VendorBadgeTier.topRated
                                                ? const Color(0xFFB45309)
                                                : const Color(0xFF047857),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ],

                        // ROW 3: 4 KEY SPEC METRIC BOXES (CONNECTED WHITE BAR MATCHING REFERENCE)
                        const SizedBox(height: 16),
                        _buildConnectedMetricsBar(service),

                        // ROW 4: PRICE & QUICK CTA ROW
                        const SizedBox(height: 20),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: [
                            Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                LocalizedText(
                                  'Giá trải nghiệm từ',
                                  style: AppTypography.labelSm(
                                    color: AppColors.onSurfaceVariant,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                RichText(
                                  text: TextSpan(
                                    children: [
                                      TextSpan(
                                        text: _formatPrice(
                                          ServicePromotionHelper.summarize(service).effectivePrice,
                                        ),
                                        style: AppTypography.headlineSm(
                                          color: AppColors.primary,
                                          fontWeight: FontWeight.w800,
                                        ).copyWith(fontSize: 20),
                                      ),
                                      TextSpan(
                                        text: _selectedSlot?.perPackage == true ? ' /gói' : ' /khách',
                                        style: AppTypography.bodySm(
                                          color: AppColors.onSurfaceVariant,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                            InkWell(
                              onTap: () {
                                if (_scheduleSectionKey.currentContext != null) {
                                  Scrollable.ensureVisible(
                                    _scheduleSectionKey.currentContext!,
                                    duration: const Duration(milliseconds: 500),
                                    curve: Curves.easeInOutCubic,
                                    alignment: 0.5,
                                  );
                                }
                              },
                              borderRadius: BorderRadius.circular(20),
                              child: Container(
                                height: 40,
                                padding: const EdgeInsets.symmetric(horizontal: 18),
                                decoration: BoxDecoration(
                                  color: AppColors.secondary,
                                  borderRadius: BorderRadius.circular(20),
                                  boxShadow: [
                                    BoxShadow(
                                      color: AppColors.secondary.withValues(alpha: 0.22),
                                      blurRadius: 8,
                                      offset: const Offset(0, 3),
                                    ),
                                  ],
                                ),
                                alignment: Alignment.center,
                                child: const Text(
                                  'Chọn suất biển',
                                  style: TextStyle(
                                    color: Colors.white,
                                    fontSize: 13,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),

                        // ROW 5: ABOUT EXPERIENCE & READ MORE
                        const SizedBox(height: 20),
                        LocalizedText(
                          'Về trải nghiệm',
                          style: AppTypography.headlineSm(
                            color: AppColors.onSurface,
                            fontWeight: FontWeight.w700,
                          ).copyWith(fontSize: 16),
                        ),
                        const SizedBox(height: 6),
                        LocalizedText(
                          service.description,
                          style: AppTypography.bodyMd(
                            color: AppColors.onSurfaceVariant,
                          ).copyWith(fontSize: 13, height: 1.5),
                          maxLines: _isDescriptionExpanded ? null : 3,
                          overflow: _isDescriptionExpanded
                              ? TextOverflow.visible
                              : TextOverflow.ellipsis,
                        ),
                        const SizedBox(height: 6),
                        Center(
                          child: InkWell(
                            onTap: () {
                              setState(() {
                                _isDescriptionExpanded = !_isDescriptionExpanded;
                              });
                            },
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 12, vertical: 6),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  LocalizedText(
                                    _isDescriptionExpanded
                                        ? 'Thu gọn'
                                        : 'Xem thêm',
                                    style: AppTypography.labelMd(
                                      color: AppColors.secondary,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  const SizedBox(width: 4),
                                  Icon(
                                    _isDescriptionExpanded
                                        ? Icons.keyboard_arrow_up_rounded
                                        : Icons.keyboard_arrow_down_rounded,
                                    size: 22,
                                    color: AppColors.tertiary,
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 14),
                        Divider(
                          color: AppColors.borderSubtle.withValues(alpha: 0.5),
                          height: 1,
                        ),

                        // 6. INCLUSIONS & HIGHLIGHTS CHECKLIST (DỮ LIỆU TỪ SERVER)
                        if (service.options.isNotEmpty ||
                            service.safetyRules.trim().isNotEmpty ||
                            service.participantConditions.trim().isNotEmpty ||
                            service.cancellationPolicy.trim().isNotEmpty ||
                            service.refundPolicy.trim().isNotEmpty) ...[
                          const SizedBox(height: 22),
                          LocalizedText(
                            'Dịch vụ bao gồm & Quy định',
                            style: AppTypography.headlineSm(
                              color: AppColors.onSurface,
                            ).copyWith(fontWeight: FontWeight.w700),
                          ),
                          const SizedBox(height: 14),
                          ...service.options.map(
                            (opt) => _buildInclusionCheckItem(
                              title: opt.name,
                              subtitle: 'Gói dịch vụ chính thức từ đối tác ${service.vendorName}',
                            ),
                          ),
                          if (service.safetyRules.trim().isNotEmpty)
                            _buildInclusionCheckItem(
                              title: 'Quy chuẩn an toàn biển',
                              subtitle: service.safetyRules.trim(),
                            ),
                          if (service.participantConditions.trim().isNotEmpty)
                            _buildInclusionCheckItem(
                              title: 'Điều kiện tham gia',
                              subtitle: service.participantConditions.trim(),
                            ),
                          if (service.cancellationPolicy.trim().isNotEmpty ||
                              service.refundPolicy.trim().isNotEmpty)
                            _buildInclusionCheckItem(
                              title: 'Chính sách hoàn hủy',
                              subtitle: service.cancellationPolicy.trim().isNotEmpty
                                  ? service.cancellationPolicy.trim()
                                  : service.refundPolicy.trim(),
                            ),
                          const SizedBox(height: 22),
                          Divider(
                            color: AppColors.borderSubtle.withValues(alpha: 0.5),
                            height: 1,
                          ),
                        ],

                        // 7. LỊCH KHỞI HÀNH & SUẤT BIỂN
                        _buildInlineScheduleSection(),


                        const SizedBox(height: 24),
                      // 7. REVIEWS PREVIEW & AI REVIEW SUMMARY
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: LocalizedText(
                              'Đánh giá từ khách hàng ($_reviewTotalElements)',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: AppTypography.headlineSm(
                                color: AppColors.onSurface,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(Icons.star_rounded,
                                  color: AppColors.iconRating, size: 22),
                              const SizedBox(width: 4),
                              LocalizedText(
                                service.avgRating.toStringAsFixed(1),
                                style: AppTypography.labelMd(
                                  color: AppColors.onSurface,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      if (hasCustomerAccount) _buildAiReviewSummarySection(),
                      const SizedBox(height: 12),

                      if (_loadingReviews)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 16),
                          child: Center(child: CircularProgressIndicator()),
                        )
                      else if (_reviewsError != null)
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(AppShapes.spaceSm),
                          decoration: BoxDecoration(
                            color: AppColors.surfaceContainerLowest,
                            borderRadius: AppShapes.radiusDefault,
                            border: Border.all(color: AppColors.borderSubtle),
                          ),
                          child: Column(
                            children: [
                              LocalizedText(
                                _reviewsError!,
                                textAlign: TextAlign.center,
                                style: AppTypography.bodySm(
                                  color: AppColors.error,
                                ),
                              ),
                              const SizedBox(height: 8),
                              TextButton.icon(
                                onPressed: _loadReviews,
                                icon: const Icon(Icons.refresh_rounded, size: 22),
                                label: const LocalizedText('Thử lại'),
                              ),
                            ],
                          ),
                        )
                      else if (_reviews.isEmpty)
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(AppShapes.spaceSm),
                          decoration: BoxDecoration(
                            color: AppColors.surfaceContainerLowest,
                            borderRadius: AppShapes.radiusDefault,
                            border: Border.all(color: AppColors.borderSubtle),
                          ),
                          child: LocalizedText(
                            'Chưa có đánh giá nào cho dịch vụ này.',
                            style: AppTypography.bodySm(
                              color: AppColors.onSurfaceVariant,
                            ),
                          ),
                        )
                      else ...[
                        ..._reviews.map((rev) {
                          final currentUserId =
                              AuthSession.instance.profile?['id']?.toString() ??
                              '';
                          final isOwnReview =
                              currentUserId.isNotEmpty &&
                              rev.customerId == currentUserId;
                          final initialChar = rev.customerName.trim().isNotEmpty
                              ? rev.customerName.trim()[0].toUpperCase()
                              : 'K';
                          return Container(
                            margin: const EdgeInsets.only(bottom: 12),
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
                                    CircleAvatar(
                                      radius: 16,
                                      backgroundColor:
                                          AppColors.secondaryContainer,
                                      child: Text(
                                        initialChar,
                                        style: AppTypography.labelSm(
                                          color: AppColors.onSecondaryContainer,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            rev.customerName,
                                            style: AppTypography.labelMd(
                                              color: AppColors.onSurface,
                                              fontWeight: FontWeight.w700,
                                            ),
                                          ),
                                          Text(
                                            '${rev.createdAt.day.toString().padLeft(2, '0')}/${rev.createdAt.month.toString().padLeft(2, '0')}/${rev.createdAt.year}',
                                            style: AppTypography.bodySm(
                                              color: AppColors.outline,
                                            ).copyWith(fontSize: 11),
                                          ),
                                        ],
                                      ),
                                    ),
                                    Row(
                                      children: List.generate(
                                        rev.rating,
                                        (_) => const Icon(
                                          Icons.star_rounded,
                                          size: 22,
                                          color: AppColors.iconRating,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 8),
                                Text(
                                  rev.comment,
                                  style: AppTypography.bodySm(
                                    color: AppColors.onSurface,
                                  ),
                                ),
                                if (rev.images.isNotEmpty) ...[
                                  const SizedBox(height: 8),
                                  Wrap(
                                    spacing: 6,
                                    runSpacing: 6,
                                    children: rev.images.map((imgUrl) {
                                      return ClipRRect(
                                        borderRadius: BorderRadius.circular(6),
                                        child: Image.network(
                                          imgUrl,
                                          width: 56,
                                          height: 56,
                                          fit: BoxFit.cover,
                                          errorBuilder: (_, _, _) => Container(
                                            width: 56,
                                            height: 56,
                                            color:
                                                AppColors.surfaceContainerHigh,
                                            child: const Icon(
                                              Icons.image_rounded,
                                              size: 22,
                                            ),
                                          ),
                                        ),
                                      );
                                    }).toList(),
                                  ),
                                ],
                                if (rev.vendorReply != null &&
                                    rev.vendorReply!.trim().isNotEmpty) ...[
                                  const SizedBox(height: 8),
                                  Container(
                                    width: double.infinity,
                                    padding: const EdgeInsets.all(8),
                                    decoration: BoxDecoration(
                                      color: AppColors.surfaceContainerLow,
                                      borderRadius: BorderRadius.circular(8),
                                    ),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        LocalizedText(
                                          'Phản hồi từ đối tác',
                                          style: AppTypography.labelSm(
                                            color: AppColors.secondary,
                                            fontWeight: FontWeight.w700,
                                          ),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          rev.vendorReply!,
                                          style: AppTypography.bodySm(
                                            color: AppColors.onSurfaceVariant,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                                const SizedBox(height: 6),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.end,
                                  children: [
                                    if (isOwnReview)
                                      TextButton.icon(
                                        style: TextButton.styleFrom(
                                          visualDensity: VisualDensity.compact,
                                        ),
                                        onPressed: _reviewActionBusy
                                            ? null
                                            : () => _openEditReviewDialog(rev),
                                        icon: const Icon(
                                          Icons.edit_rounded,
                                          size: 22,
                                          color: AppColors.secondary,
                                        ),
                                        label: LocalizedText(
                                          'Chỉnh sửa',
                                          style: AppTypography.labelSm(
                                            color: AppColors.secondary,
                                          ),
                                        ),
                                      ),
                                    TextButton.icon(
                                      style: TextButton.styleFrom(
                                        visualDensity: VisualDensity.compact,
                                      ),
                                      onPressed:
                                          (_reviewActionBusy || rev.isFlagged)
                                          ? null
                                          : () => _openFlagReviewDialog(rev),
                                      icon: Icon(
                                        Icons.flag_rounded,
                                        size: 22,
                                        color: rev.isFlagged
                                            ? AppColors.error
                                            : AppColors.tertiary,
                                      ),
                                      label: LocalizedText(
                                        rev.isFlagged
                                            ? 'Đã báo cáo'
                                            : 'Báo cáo',
                                        style: AppTypography.labelSm(
                                          color: rev.isFlagged
                                              ? AppColors.error
                                              : AppColors.onSurfaceVariant,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          );
                        }),
                        if (_reviewPage + 1 < _reviewTotalPages)
                          Center(
                            child: OutlinedButton(
                              onPressed: _loadingMoreReviews
                                  ? null
                                  : () => _loadReviews(loadMore: true),
                              child: LocalizedText(
                                _loadingMoreReviews
                                    ? 'Đang tải...'
                                    : 'Tải thêm đánh giá',
                              ),
                            ),
                          ),
                      ],
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),

          // TOP NAVIGATION BAR (OVERLAY WITH SMOOTH SCROLL TRANSITION)
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 200),
              decoration: BoxDecoration(
                color: _isScrolled
                    ? _screenBgColor.withValues(alpha: 0.96)
                    : Colors.transparent,
                boxShadow: _isScrolled
                    ? [
                        BoxShadow(
                          color: Colors.black.withValues(alpha: 0.06),
                          blurRadius: 8,
                          offset: const Offset(0, 2),
                        ),
                      ]
                    : null,
                border: _isScrolled
                    ? Border(
                        bottom: BorderSide(
                          color: AppColors.borderSubtle.withValues(alpha: 0.7),
                          width: 0.8,
                        ),
                      )
                    : null,
              ),
              child: SafeArea(
                bottom: false,
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                      horizontal: 16, vertical: 8),
                  child: Row(
                    children: [
                      _buildTopNavButton(
                        icon: Icons.arrow_back_rounded,
                        onTap: () => Navigator.pop(context),
                      ),
                      if (_isScrolled) ...[
                        const SizedBox(width: 10),
                        Expanded(
                          child: LocalizedText(
                            service.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: AppTypography.headlineSm(
                              color: AppColors.onSurface,
                            ).copyWith(
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                      ] else
                        const Spacer(),
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          _buildTopCartButton(),
                          const SizedBox(width: 8),
                          _buildTopNavButton(
                            icon: Icons.share_rounded,
                            onTap: () async {
                              const web = String.fromEnvironment('WEB_BASE_URL');
                              final base = web.isEmpty ? AuthSession.instance.baseUrl : web;
                              final url = Uri.parse(base).resolve('/experience/${Uri.encodeComponent(widget.service.id)}');
                              try {
                                await Clipboard.setData(ClipboardData(text: url.toString()));
                                if (context.mounted) FeedbackDialog.success.show(context, 'Đã sao chép liên kết chia sẻ!');
                              } catch (_) {
                                if (context.mounted) FeedbackDialog.error.show(context, 'Không thể sao chép liên kết.');
                              }
                            },
                          ),
                          const SizedBox(width: 8),
                          _buildTopNavButton(
                            icon: favorite
                                ? Icons.favorite_rounded
                                : Icons.favorite_border_rounded,
                            iconColor: favorite
                                ? AppColors.iconFavorite
                                : AppColors.iconFavoriteOutline,
                            onTap: widget.favoriteBusy
                                ? null
                                : () async {
                                    if (!requireCustomerAccount(context)) return;
                                    if (widget.onToggleFavorite != null) {
                                      await widget.onToggleFavorite!();
                                    } else {
                                      setState(
                                          () => _isFavorite = !_isFavorite);
                                    }
                                  },
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),

          // STICKY BOTTOM BAR (FLOATING ROUNDED DOCK - BO TRÒN)
          Positioned(
            bottom: MediaQuery.of(context).padding.bottom > 0
                ? MediaQuery.of(context).padding.bottom + 6
                : 14,
            left: 16,
            right: 16,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(28),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.08),
                    blurRadius: 18,
                    spreadRadius: 1,
                    offset: const Offset(0, 4),
                  ),
                ],
                border: Border.all(
                  color: AppColors.borderSubtle,
                  width: 0.8,
                ),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        LocalizedText(
                          'Tổng chi phí',
                          style: const TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w500,
                            color: Color(0xFF6B7280),
                          ),
                        ),
                        const SizedBox(height: 1),
                        LocalizedText(
                          _formatPrice((_useRegularPriceOverride
                                  ? ServicePromotionHelper.summarize(
                                      service,
                                      optionId: _selectedSlot?.optionId,
                                      overrideBasePrice: _selectedSlot == null ? null : _resolveSlotPrice(_selectedSlot!),
                                    ).basePrice
                                  : ServicePromotionHelper.summarize(
                                      service,
                                      optionId: _selectedSlot?.optionId,
                                      overrideBasePrice: _selectedSlot == null ? null : _resolveSlotPrice(_selectedSlot!),
                                    ).effectivePrice) *
                              _units),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 19,
                            fontWeight: FontWeight.w800,
                            color: Color(0xFF111827),
                            letterSpacing: -0.3,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 10),
                  // NÚT 1: THÊM VÀO GIỎ HÀNG (🛒+) CÓ HIỆU ỨNG FLY-TO-CART
                  InkWell(
                    key: _addToCartButtonKey,
                    onTap: _canBook ? _handleAddToCartWithFlyAnimation : null,
                    borderRadius: BorderRadius.circular(14),
                    child: Container(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        color: AppColors.secondary.withValues(alpha: 0.10),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: AppColors.secondary.withValues(alpha: 0.35),
                          width: 1.2,
                        ),
                      ),
                      alignment: Alignment.center,
                      child: const Icon(
                        Icons.add_shopping_cart_rounded,
                        size: 22,
                        color: AppColors.secondary,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),

                  // NÚT 2: ĐẶT CHỖ NGAY (PRIMARY CTA)
                  InkWell(
                    onTap: !_canBook || _isBookingSubmitting
                        ? null
                        : () => _handleBookNow(isInstantCheckout: true),
                    borderRadius: BorderRadius.circular(22),
                    child: Container(
                      height: 44,
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      decoration: BoxDecoration(
                        color: _canBook ? AppColors.secondary : AppColors.outline,
                        borderRadius: BorderRadius.circular(22),
                        boxShadow: [
                          BoxShadow(
                            color: AppColors.secondary.withValues(alpha: 0.25),
                            blurRadius: 8,
                            offset: const Offset(0, 3),
                          ),
                        ],
                      ),
                      alignment: Alignment.center,
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          LocalizedText(
                            _isBookingSubmitting ? 'Đang xử lý...' : _canBook ? 'Đặt chỗ ngay' : 'Chọn ca',
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 13.5,
                              fontWeight: FontWeight.w700,
                              letterSpacing: 0.1,
                            ),
                          ),
                          const SizedBox(width: 6),
                          const Icon(Icons.arrow_forward_rounded, size: 22, color: Colors.white),
                        ],
                      ),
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

  Widget _buildAiReviewSummarySection() {
    if (_loadingAiSummary) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: AppColors.surfaceContainerLowest,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: AppColors.secondary.withValues(alpha: 0.25),
          ),
        ),
        child: Row(
          children: [
            const SizedBox(
              width: 18,
              height: 18,
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: LocalizedText(
                'AI đang tổng hợp nhận xét từ đánh giá thực tế...',
                style: AppTypography.bodySm(color: AppColors.onSurfaceVariant),
              ),
            ),
          ],
        ),
      );
    }

    if (_aiSummaryError != null && _aiReviewSummary == null) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: AppColors.surfaceContainerLowest,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: AppColors.borderSubtle),
        ),
        child: Row(
          children: [
            const Icon(
              Icons.smart_toy_rounded,
              size: 22,
              color: AppColors.secondary,
            ),
            const SizedBox(width: 8),
            Expanded(
              child: LocalizedText(
                _aiSummaryError!,
                style: AppTypography.bodySm(color: AppColors.onSurfaceVariant),
              ),
            ),
            TextButton(
              onPressed: _loadAiReviewSummary,
              child: const LocalizedText('Tải lại'),
            ),
          ],
        ),
      );
    }

    final summary = _aiReviewSummary;
    if (summary == null || summary.isEmpty) {
      return const SizedBox.shrink();
    }

    final status = summary['status']?.toString() ?? 'AVAILABLE';
    final totalPublic =
        (summary['totalPublicReviews'] as num?)?.toInt() ?? _reviewTotalElements;
    final positiveCount = (summary['positiveRatingCount'] as num?)?.toInt() ?? 0;
    final negativeCount = (summary['negativeRatingCount'] as num?)?.toInt() ?? 0;
    final avgRating =
        (summary['publicAverageRating'] as num?)?.toDouble() ??
        (summary['sampledAverageRating'] as num?)?.toDouble() ??
        widget.service.avgRating;

    final highlightsRaw = summary['highlights'];
    final posRaw = summary['positiveExamples'];
    final negRaw = summary['negativeExamples'];
    final aspectsRaw = summary['aspectEvidence'];

    final positiveQuotes = <String>[];
    if (posRaw is List) {
      for (final item in posRaw.whereType<Map>()) {
        final comment = item['comment']?.toString().trim() ?? '';
        if (comment.isNotEmpty) positiveQuotes.add(comment);
      }
    }
    if (positiveQuotes.isEmpty && highlightsRaw is List) {
      for (final item in highlightsRaw.whereType<Map>()) {
        final comment = item['comment']?.toString().trim() ?? '';
        if (comment.isNotEmpty) positiveQuotes.add(comment);
      }
    }

    final negativeQuotes = <String>[];
    if (negRaw is List) {
      for (final item in negRaw.whereType<Map>()) {
        final comment = item['comment']?.toString().trim() ?? '';
        if (comment.isNotEmpty) negativeQuotes.add(comment);
      }
    }

    final aspectCounts = <String, int>{};
    if (aspectsRaw is List) {
      for (final item in aspectsRaw.whereType<Map>()) {
        final aspect = item['aspect']?.toString() ?? '';
        if (aspect.isNotEmpty) {
          aspectCounts[aspect] = (aspectCounts[aspect] ?? 0) + 1;
        }
      }
    }

    String aspectLabel(String key) {
      switch (key.toUpperCase()) {
        case 'GUIDE':
          return 'Hướng dẫn viên';
        case 'SAFETY':
          return 'An toàn & Thiết bị';
        case 'PUNCTUALITY':
          return 'Đúng giờ';
        case 'VALUE':
          return 'Đáng giá tiền';
        default:
          return key;
      }
    }

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          colors: [
            AppColors.secondary.withValues(alpha: 0.08),
            Colors.white,
          ],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: AppColors.secondary.withValues(alpha: 0.3),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Padding(
                padding: const EdgeInsets.all(6),
                child: const Icon(
                  Icons.smart_toy_rounded,
                  size: 22,
                  color: AppColors.secondary,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: LocalizedText(
                  'AI Tóm tắt đánh giá dịch vụ',
                  style: AppTypography.labelMd(
                    color: AppColors.onSurface,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: AppColors.secondary.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  status == 'NO_REVIEWS'
                      ? 'Chưa có dữ liệu'
                      : '${avgRating.toStringAsFixed(1)}★ • $totalPublic nhận xét',
                  style: const TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w700,
                    color: AppColors.secondary,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: const Color(0xFFECFDF5),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Row(
                    children: [
                      const Icon(
                        Icons.thumb_up_alt_rounded,
                        size: 22,
                        color: AppColors.secondary,
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          'Tích cực: $positiveCount',
                          style: const TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF059669),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFFFBEB),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Row(
                    children: [
                      const Icon(
                        Icons.info_rounded,
                        size: 22,
                        color: AppColors.tertiary,
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          'Cần lưu ý: $negativeCount',
                          style: const TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFFD97706),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
          if (aspectCounts.isNotEmpty) ...[
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: aspectCounts.entries.map((entry) {
                return Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: AppColors.borderSubtle),
                  ),
                  child: Text(
                    '${aspectLabel(entry.key)} (${entry.value})',
                    style: const TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: AppColors.onSurface,
                    ),
                  ),
                );
              }).toList(),
            ),
          ],
          if (positiveQuotes.isNotEmpty) ...[
            const SizedBox(height: 10),
            LocalizedText(
              'Điểm cộng khách hàng nhắc nhiều:',
              style: AppTypography.labelSm(
                color: const Color(0xFF059669),
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 4),
            ...positiveQuotes.take(2).map(
              (quote) => Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Padding(
                      padding: EdgeInsets.only(top: 2),
                      child: Icon(
                        Icons.check_circle_rounded,
                        size: 22,
                        color: AppColors.secondary,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        '"$quote"',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: AppTypography.bodySm(
                          color: AppColors.onSurface,
                        ).copyWith(fontSize: 12),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
          if (negativeQuotes.isNotEmpty) ...[
            const SizedBox(height: 6),
            LocalizedText(
              'Lưu ý thực tế từ khách trước:',
              style: AppTypography.labelSm(
                color: const Color(0xFFD97706),
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 4),
            ...negativeQuotes.take(2).map(
              (quote) => Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Padding(
                      padding: EdgeInsets.only(top: 2),
                      child: Icon(
                        Icons.warning_rounded,
                        size: 22,
                        color: AppColors.iconWarning,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        '"$quote"',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: AppTypography.bodySm(
                          color: AppColors.onSurface,
                        ).copyWith(fontSize: 12),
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

  Widget _buildInclusionCheckItem({
    required String title,
    required String subtitle,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            margin: const EdgeInsets.only(top: 2),
            padding: const EdgeInsets.all(4),
            child: const Icon(Icons.check_rounded, size: 22, color: AppColors.secondary),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                LocalizedText(
                  title,
                  style: AppTypography.labelMd(
                    color: AppColors.onSurface,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 2),
                LocalizedText(
                  subtitle,
                  style: AppTypography.bodySm(
                    color: AppColors.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildTopCartButton() {
    return ListenableBuilder(
      listenable: CartManager.instance,
      builder: (context, _) {
        final count = hasCustomerAccount ? CartManager.instance.count : 0;
        return ScaleTransition(
          scale: _cartBounceAnimation,
          child: SizedBox(
            key: _cartTopNavKey,
            width: 38,
            height: 38,
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                _buildTopNavButton(
                  icon: Icons.shopping_bag_rounded,
                  onTap: () {
                    if (!requireCustomerAccount(context)) return;
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                          builder: (_) => const CartScreen()),
                    );
                  },
                ),
                if (count > 0)
                  Positioned(
                    top: -2,
                    right: -2,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 4.5, vertical: 1.5),
                      constraints: const BoxConstraints(
                        minWidth: 17,
                        minHeight: 17,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEF4444),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: Colors.white, width: 1.5),
                        boxShadow: [
                          BoxShadow(
                            color: const Color(0xFFEF4444).withValues(alpha: 0.4),
                            blurRadius: 4,
                            offset: const Offset(0, 1),
                          ),
                        ],
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        count > 99 ? '99+' : '$count',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 9.5,
                          fontWeight: FontWeight.w800,
                          height: 1.0,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildTopNavButton({
    required IconData icon,
    VoidCallback? onTap,
    Color? iconColor,
  }) {
    return Container(
      width: 38,
      height: 38,
      decoration: BoxDecoration(
        color: Colors.white,
        shape: BoxShape.circle,
        boxShadow: _isScrolled
            ? null
            : [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.12),
                  blurRadius: 8,
                  offset: const Offset(0, 2),
                ),
              ],
        border: _isScrolled
            ? Border.all(
                color: AppColors.borderSubtle.withValues(alpha: 0.6),
                width: 0.8,
              )
            : null,
      ),
      child: IconButton(
        padding: EdgeInsets.zero,
        icon: Icon(icon, color: iconColor ?? AppColors.secondary, size: 22),
        onPressed: onTap,
      ),
    );
  }
}
