import '../models/danasea_models.dart';

class ServicePromotionSummary {
  final int basePrice;
  final int effectivePrice;
  final int? strikethroughPrice;
  final int? discountPercent;
  final FlashSaleModel? bestFlashSale;
  final bool flashSaleUserExhausted;
  final FlashSaleModel? exhaustedFlashSale;
  final PublicVendorPromotionModel? bestVendorVoucher;
  final int? estimatedAfterVoucherPrice;
  final String? voucherBadgeLabel;
  final String? voucherConditionLabel;

  const ServicePromotionSummary({
    required this.basePrice,
    required this.effectivePrice,
    this.strikethroughPrice,
    this.discountPercent,
    this.bestFlashSale,
    this.flashSaleUserExhausted = false,
    this.exhaustedFlashSale,
    this.bestVendorVoucher,
    this.estimatedAfterVoucherPrice,
    this.voucherBadgeLabel,
    this.voucherConditionLabel,
  });

  bool get hasFlashSale =>
      bestFlashSale != null &&
      strikethroughPrice != null &&
      discountPercent != null &&
      discountPercent! > 0;
}

class ServicePromotionHelper {
  static FlashSaleModel? resolveOptionFlashSale(
    List<FlashSaleModel> flashSales,
    String? optionId,
  ) {
    final active = flashSales.where(
      (fs) =>
          fs.remainingQuota > 0 &&
          fs.availability.toUpperCase() == 'AVAILABLE' &&
          !fs.isUserLimitExhausted,
    );
    if (optionId != null && optionId.trim().isNotEmpty) {
      final exact = active.where((fs) => fs.serviceOptionId == optionId);
      if (exact.isNotEmpty) {
        return exact.reduce((a, b) => a.salePrice <= b.salePrice ? a : b);
      }
      // Option explicitly selected has no active flash sale -> do NOT reuse another option's flashSaleId.
      return null;
    }
    if (active.isEmpty) return null;
    return active.reduce((a, b) => a.salePrice <= b.salePrice ? a : b);
  }

  static FlashSaleModel? _resolveExhaustedFlashSale(
    List<FlashSaleModel> flashSales,
    String? optionId,
  ) {
    final exhausted = flashSales.where(
      (fs) =>
          fs.remainingQuota > 0 &&
          fs.availability.toUpperCase() == 'AVAILABLE' &&
          fs.isUserLimitExhausted,
    );
    if (optionId != null && optionId.trim().isNotEmpty) {
      final exact = exhausted.where((fs) => fs.serviceOptionId == optionId);
      if (exact.isNotEmpty) {
        return exact.reduce((a, b) => a.salePrice <= b.salePrice ? a : b);
      }
      return null;
    }
    if (exhausted.isEmpty) return null;
    return exhausted.reduce((a, b) => a.salePrice <= b.salePrice ? a : b);
  }

  static ServicePromotionSummary summarize(
    ServiceModel service, {
    String? optionId,
    int? overrideBasePrice,
  }) {
    final int basePrice = overrideBasePrice ??
        (service.basePrice > 0 ? service.basePrice : service.price);
    final hasExplicitOption = optionId != null && optionId.trim().isNotEmpty;
    final FlashSaleModel? bestFs =
        resolveOptionFlashSale(service.flashSales, optionId);
    final FlashSaleModel? exhaustedFs = bestFs == null
        ? _resolveExhaustedFlashSale(service.flashSales, optionId)
        : null;
    final bool flashSaleUserExhausted = exhaustedFs != null;

    int effectivePrice = basePrice;
    int? strikethroughPrice;
    int? discountPercent;

    if (bestFs != null && bestFs.salePrice > 0) {
      final fsOriginal = bestFs.originalPrice > 0
          ? bestFs.originalPrice.round()
          : basePrice;
      final fsSale = bestFs.salePrice.round();
      final beatsComparisonPrice =
          hasExplicitOption ? fsSale < fsOriginal : fsSale < basePrice;
      if (fsSale < fsOriginal && beatsComparisonPrice) {
        effectivePrice = fsSale;
        strikethroughPrice = fsOriginal;
        discountPercent = bestFs.actualDiscountPercent > 0
            ? bestFs.actualDiscountPercent.round()
            : ((fsOriginal - fsSale) * 100 / fsOriginal).round();
      }
    }

    PublicVendorPromotionModel? bestVoucher;
    int? bestAfterVoucher;
    double bestSavings = -1;

    for (final promo in service.vendorPromotions) {
      final minOrder = promo.minOrderAmount ?? 0;
      if (effectivePrice >= minOrder) {
        double savings = 0;
        if (promo.discountType.toUpperCase() == 'PERCENTAGE') {
          savings = effectivePrice * promo.discountValue / 100.0;
          if (promo.maxDiscountAmount != null && promo.maxDiscountAmount! > 0) {
            if (savings > promo.maxDiscountAmount!) {
              savings = promo.maxDiscountAmount!;
            }
          }
        } else {
          savings = promo.discountValue;
        }
        final after = effectivePrice - savings.round();
        if (after > 0 && savings > bestSavings) {
          bestSavings = savings;
          bestVoucher = promo;
          bestAfterVoucher = after;
        }
      }
    }

    // If no voucher currently meets minOrderAmount, still pick the first valid promo to show condition
    bestVoucher ??= service.vendorPromotions.isNotEmpty
        ? service.vendorPromotions.first
        : null;

    String? voucherBadgeLabel;
    String? voucherConditionLabel;
    if (bestVoucher != null) {
      final isPct = bestVoucher.discountType.toUpperCase() == 'PERCENTAGE';
      final amountText = isPct
          ? '-${bestVoucher.discountValue.toStringAsFixed(0)}%'
          : '-${_formatCompactVnd(bestVoucher.discountValue)}';
      voucherBadgeLabel = 'Mã ${bestVoucher.code} $amountText';
      final minOrder = bestVoucher.minOrderAmount ?? 0;
      if (effectivePrice < minOrder && minOrder > 0) {
        voucherConditionLabel = 'Đơn từ ${_formatCompactVnd(minOrder)}';
      }
    }

    return ServicePromotionSummary(
      basePrice: basePrice,
      effectivePrice: effectivePrice,
      strikethroughPrice: strikethroughPrice,
      discountPercent: discountPercent,
      bestFlashSale: bestFs,
      flashSaleUserExhausted: flashSaleUserExhausted,
      exhaustedFlashSale: exhaustedFs,
      bestVendorVoucher: bestVoucher,
      estimatedAfterVoucherPrice: bestAfterVoucher,
      voucherBadgeLabel: voucherBadgeLabel,
      voucherConditionLabel: voucherConditionLabel,
    );
  }

  static int computeItemFlashSaleSavings({
    required ServiceModel service,
    required int effectiveUnitPrice,
    required int quantity,
    String? optionId,
    String? flashSaleId,
    int? originalUnitPrice,
  }) {
    if (flashSaleId == null || flashSaleId.isEmpty) return 0;
    final baseOriginal = originalUnitPrice ??
        summarize(service, optionId: optionId).strikethroughPrice ??
        service.basePrice;
    if (baseOriginal > effectiveUnitPrice) {
      return (baseOriginal - effectiveUnitPrice) * quantity;
    }
    return 0;
  }

  static String _formatCompactVnd(double amount) {
    final val = amount.round();
    if (val >= 1000000 && val % 1000000 == 0) {
      return '${val ~/ 1000000}tr';
    }
    if (val >= 1000) {
      return '${val ~/ 1000}K';
    }
    return '${val}đ';
  }
}
