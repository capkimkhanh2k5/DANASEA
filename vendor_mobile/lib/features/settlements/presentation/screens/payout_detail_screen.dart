import 'package:vendor_mobile/core/widgets/feedback_dialog.dart';
import 'package:vendor_mobile/core/l10n/app_localizations.dart';
import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';
import '../../../../core/widgets/status_badge.dart';
import '../../../../core/utils/display_code.dart';
import '../../../../core/models/vendor_models.dart';
import '../../../../core/data/vendor_store.dart';
import '../../../../core/data/vendor_repositories.dart';
import '../../../profile/presentation/screens/edit_profile_bank_screen.dart';
import '../../../orders/presentation/screens/sub_order_detail_screen.dart';

class PayoutDetailScreen extends StatefulWidget {
  final String? initialSettlementId;

  const PayoutDetailScreen({super.key, this.initialSettlementId});

  @override
  State<PayoutDetailScreen> createState() => _PayoutDetailScreenState();
}

class _PayoutDetailScreenState extends State<PayoutDetailScreen> {
  final VendorSettlementRepository _settlementRepo = VendorSettlementRepository();
  final VendorStore _db = VendorStore.instance;

  late String _currentSettlementId;
  SettlementModel? _detail;
  bool _eligible = false;
  bool _fetchingDetail = false;
  Future<void> _loadDetail() async {
    if (_currentSettlementId.isEmpty || _fetchingDetail) return;
    _fetchingDetail = true;
    try {
      final detail = await _settlementRepo.getSettlementById(_currentSettlementId);
      if (mounted && detail?.id == _currentSettlementId) _detail = detail;
      if (detail != null && detail.status == SettlementStatus.finalized) {
        final eligible = await _settlementRepo.getEligibleSettlements();
        _eligible = eligible.any((row) => row['settlementId'] == detail.id &&
            (row['remainingEligibleBalance'] as num?) == detail.netPayableAmount);
      }
    } catch (_) {
      // Keep the summary available if line items cannot be loaded.
    } finally {
      if (mounted) setState(() => _fetchingDetail = false);
    }
  }

  bool _isSubmitting = false;

  @override
  void initState() {
    super.initState();
    _currentSettlementId = widget.initialSettlementId ??
        (_db.settlements.isNotEmpty ? _db.settlements.first.id : '');
    _db.addListener(_onDbChanged);
    _loadDetail();
    _settlementRepo.getSettlements();
    _settlementRepo.getPayoutRequests();
  }

  @override
  void dispose() {
    _db.removeListener(_onDbChanged);
    super.dispose();
  }

  void _onDbChanged() {
    if (!mounted) return;
    if (_currentSettlementId.isEmpty && _db.settlements.isNotEmpty) {
      _currentSettlementId = _db.settlements.first.id;
      _loadDetail();
    }
    setState(() {});
  }

  String _formatVnd(double amount) {
    final intVal = amount.toInt();
    final str = intVal.toString();
    final buffer = StringBuffer();
    int count = 0;
    for (int i = str.length - 1; i >= 0; i--) {
      buffer.write(str[i]);
      count++;
      if (count % 3 == 0 && i != 0) {
        buffer.write('.');
      }
    }
    return '${buffer.toString().split('').reversed.join()} đ';
  }

  String _formatShortCode(String raw, {String prefix = DisplayCodePrefix.payout}) {
    return formatDisplayCodeWithHash(raw, prefix: prefix);
  }

  void _openPayoutRequestSheet(SettlementModel settlement) {
    final noteController = TextEditingController();
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (sheetCtx) {
        final vendor = _db.currentVendor;
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            return Container(
              decoration: const BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
              ),
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 14,
                bottom: MediaQuery.of(ctx).padding.bottom + 20,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Center(
                    child: Container(
                      width: 44,
                      height: 4,
                      margin: const EdgeInsets.only(bottom: 16),
                      decoration: BoxDecoration(
                        color: AppColors.outlineVariant,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        'Yêu cầu nhận tiền',
                        style: TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.bold,
                          color: AppColors.navyAnchor,
                        ),
                      ),
                      IconButton(
                        icon: const Icon(Icons.close_rounded, size: 22, color: AppColors.tertiary),
                        onPressed: () => Navigator.pop(sheetCtx),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),

                  // Settlement Info pill
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    decoration: BoxDecoration(
                      color: AppColors.surfaceContainerLow,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            'Kỳ ${_formatShortCode(settlement.id, prefix: 'STL')}',
                            style: const TextStyle(fontSize: 12, color: AppColors.tertiary, fontWeight: FontWeight.bold),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          '${settlement.periodStart.day}/${settlement.periodStart.month} - ${settlement.periodEnd.day}/${settlement.periodEnd.month}/${settlement.periodEnd.year}',
                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.onSurface),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),

                  // Amount Card
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: AppColors.secondaryContainer.withOpacity(0.35),
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: AppColors.secondary.withOpacity(0.3)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'SỐ TIỀN THỰC NHẬN KỲ NÀY',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.bold,
                            color: AppColors.secondary,
                            letterSpacing: 0.5,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          _formatVnd(settlement.netPayableAmount),
                          style: const TextStyle(
                            fontSize: 26,
                            fontWeight: FontWeight.bold,
                            color: AppColors.secondary,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),

                  // Bank Beneficiary Card
                  InkWell(
                    onTap: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => const EditProfileBankScreen()),
                      ).then((_) {
                        if (mounted) setState(() {});
                        setSheetState(() {});
                      });
                    },
                    borderRadius: BorderRadius.circular(14),
                    child: Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: AppColors.surfaceContainerLow,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: AppColors.outlineVariant),
                      ),
                      child: Row(
                        children: [
                          Container(
                            width: 38,
                            height: 38,
                            decoration: const BoxDecoration(
                              color: AppColors.surfaceContainerHighest,
                              shape: BoxShape.circle,
                            ),
                            alignment: Alignment.center,
                            child: Text(
                              (vendor.bankName != null && vendor.bankName!.isNotEmpty)
                                  ? vendor.bankName!.substring(0, vendor.bankName!.length >= 3 ? 3 : vendor.bankName!.length).toUpperCase()
                                  : 'BANK',
                              style: const TextStyle(
                                color: AppColors.secondary,
                                fontWeight: FontWeight.bold,
                                fontSize: 13,
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  (vendor.bankAccountNumber != null && vendor.bankAccountNumber!.isNotEmpty)
                                      ? vendor.bankAccountNumber!
                                      : 'Chưa cấu hình số tài khoản',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.bold,
                                    fontSize: 14,
                                    color: AppColors.onSurface,
                                  ),
                                ),
                                Text(
                                  '${(vendor.bankAccountHolder != null && vendor.bankAccountHolder!.isNotEmpty) ? vendor.bankAccountHolder : "Chưa nhập chủ TK"} • ${(vendor.bankName != null && vendor.bankName!.isNotEmpty) ? vendor.bankName : "Chưa chọn ngân hàng"}',
                                  style: const TextStyle(fontSize: 11, color: AppColors.tertiary),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ],
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            decoration: BoxDecoration(
                              color: AppColors.secondary.withOpacity(0.1),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: const Text(
                              'Thay đổi',
                              style: TextStyle(fontSize: 11, color: AppColors.secondary, fontWeight: FontWeight.bold),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),

                  // Optional Note Field
                  TextField(
                    controller: noteController,
                    decoration: InputDecoration(
                      hintText: 'Ghi chú gửi kế toán DANASEA (tùy chọn)',
                      hintStyle: const TextStyle(fontSize: 12, color: AppColors.tertiary),
                      filled: true,
                      fillColor: AppColors.surfaceContainerLow,
                      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                        borderSide: const BorderSide(color: AppColors.outlineVariant),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                        borderSide: const BorderSide(color: AppColors.outlineVariant),
                      ),
                    ),
                    style: const TextStyle(fontSize: 13),
                  ),
                  const SizedBox(height: 12),

                  // Notice
                  const Text(
                    'Ban tài chính DANASEA sẽ rà soát tính hợp lệ của tour và chuyển khoản theo số tài khoản thụ hưởng trong vòng 24–48h làm việc.',
                    style: TextStyle(fontSize: 11, color: AppColors.tertiary, height: 1.4),
                  ),
                  const SizedBox(height: 18),

                  // Submit Button
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: ElevatedButton(
                      onPressed: _isSubmitting
                          ? null
                          : () async {
                              setSheetState(() => _isSubmitting = true);
                              setState(() => _isSubmitting = true);
                              try {
                                await _settlementRepo.requestPayout(
                                  settlementId: settlement.id,
                                  amount: settlement.netPayableAmount,
                                  note: noteController.text.trim().isEmpty ? null : noteController.text.trim(),
                                );
                                if (mounted) {
                                  Navigator.pop(sheetCtx);
                                  setState(() { _isSubmitting = false; _eligible = false; });
                                  FeedbackDialog.success.show(context, 'Yêu cầu nhận tiền ${_formatVnd(settlement.netPayableAmount)} đã được gửi thành công!');
                                }
                              } catch (e) {
                                if (mounted) {
                                  setSheetState(() => _isSubmitting = false);
                                  setState(() => _isSubmitting = false);
                                  FeedbackDialog.error.show(context, 'Lỗi: $e');
                                }
                              }
                            },
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.primary,
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
                        elevation: 0,
                      ),
                      child: _isSubmitting
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                            )
                          : Text(
                              'Xác nhận nhận tiền (${_formatVnd(settlement.netPayableAmount)})',
                              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                            ),
                    ),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  void _openPayoutHistorySheet() {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) {
        final payoutRequests = _db.payoutRequests;
        return Container(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.of(ctx).size.height * 0.75,
          ),
          decoration: const BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
          ),
          padding: EdgeInsets.only(
            left: 20,
            right: 20,
            top: 14,
            bottom: MediaQuery.of(ctx).padding.bottom + 16,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 44,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: 16),
                  decoration: BoxDecoration(
                    color: AppColors.outlineVariant,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Lịch sử yêu cầu nhận tiền',
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.bold,
                      color: AppColors.navyAnchor,
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close_rounded, size: 22, color: AppColors.tertiary),
                    onPressed: () => Navigator.pop(ctx),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              if (payoutRequests.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 32),
                  child: Center(
                    child: Text(
                      'Chưa có yêu cầu nhận tiền nào.',
                      style: TextStyle(fontSize: 13, color: AppColors.tertiary),
                    ),
                  ),
                )
              else
                Expanded(
                  child: ListView.separated(
                    itemCount: payoutRequests.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (context, idx) {
                      final p = payoutRequests[idx];
                      return Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: AppColors.surfaceContainerLow,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: AppColors.outlineVariant),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    resolveEntityDisplayCodeWithHash(
                                      p.payoutCode,
                                      p.id,
                                      prefix: DisplayCodePrefix.payout,
                                    ),
                                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: AppColors.onSurface),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                StatusBadge(status: p.status.toBadgeStatus()),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  'Yêu cầu rút: ${_formatVnd(p.amount)}',
                                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: AppColors.secondary),
                                ),
                                Text(
                                  '${p.createdAt.day}/${p.createdAt.month}/${p.createdAt.year}',
                                  style: const TextStyle(fontSize: 11, color: AppColors.tertiary),
                                ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Tài khoản: ${p.bankName} ${p.bankAccountNumber}',
                              style: const TextStyle(fontSize: 11, color: AppColors.tertiary),
                            ),
                            if (p.note != null && p.note!.isNotEmpty) ...[
                              const SizedBox(height: 4),
                              Text(
                                'Ghi chú: ${p.note}',
                                style: const TextStyle(fontSize: 11, fontStyle: FontStyle.italic, color: AppColors.tertiary),
                              ),
                            ],
                            if (p.bankReference != null && p.bankReference!.isNotEmpty) ...[
                              const SizedBox(height: 6),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFECFDF5),
                                  borderRadius: BorderRadius.circular(6),
                                ),
                                child: Text(
                                  'Mã GD ngân hàng: ${p.bankReference}',
                                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: Color(0xFF059669)),
                                ),
                              ),
                            ],
                            if (p.rejectionReason != null && p.rejectionReason!.isNotEmpty) ...[
                              const SizedBox(height: 6),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFFEF2F2),
                                  borderRadius: BorderRadius.circular(6),
                                ),
                                child: Text(
                                  'Lý do từ chối: ${p.rejectionReason}',
                                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: Color(0xFFDC2626)),
                                ),
                              ),
                            ],
                          ],
                        ),
                      );
                    },
                  ),
                ),
            ],
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    if (!_db.settlements.any((s) => s.id == _currentSettlementId)) {
      return Scaffold(appBar: AppBar(title: const Text('Chi tiết kỳ đối soát')), body: const Center(child: Text('Chưa có dữ liệu kỳ đối soát.')));
    }
    final currentSettlement = _db.settlements.firstWhere(
      (s) => s.id == _currentSettlementId,
      orElse: () => _db.settlements.first,
    );
    final settlementOrders = _detail?.includedOrders;
    final count = _detail?.orderCount ?? currentSettlement.orderCount;
    final canRequest = _eligible && currentSettlement.status == SettlementStatus.finalized &&
        !_db.payoutRequests.any((p) => p.settlementId == currentSettlement.id &&
            p.status != PayoutRequestStatus.rejected);

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const LocalizedText('Chi tiết kỳ đối soát'),
        backgroundColor: AppColors.surface,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded, color: AppColors.tertiary),
          onPressed: () => Navigator.maybePop(context),
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.history_rounded, color: AppColors.tertiary),
            tooltip: 'Lịch sử nhận tiền',
            onPressed: _openPayoutHistorySheet,
          ),
        ],
      ),
      bottomNavigationBar: canRequest
          ? SafeArea(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16.0, vertical: 10.0),
                child: SizedBox(
                  width: double.infinity,
                  height: 48,
                  child: ElevatedButton.icon(
                    onPressed: () => _openPayoutRequestSheet(currentSettlement),
                    icon: const Icon(Icons.payments_rounded, size: 22),
                    label: Text(
                      'Yêu cầu nhận tiền: ${_formatVnd(currentSettlement.netPayableAmount)}',
                      style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      foregroundColor: Colors.white,
                      elevation: 0,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
                    ),
                  ),
                ),
              ),
            )
          : null,
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Cycle Meta Capsule
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: AppColors.surfaceContainerLowest,
                borderRadius: BorderRadius.circular(AppShapes.rLg),
                boxShadow: const [
                  BoxShadow(color: Color(0x08000000), blurRadius: 6, offset: Offset(0, 2)),
                ],
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: AppColors.surfaceContainer,
                            borderRadius: BorderRadius.circular(AppShapes.rFull),
                          ),
                          child: LocalizedText(
                            'KỲ ĐỐI SOÁT ${_formatShortCode(currentSettlement.id, prefix: 'STL')}',
                            style: AppTypography.labelSm.copyWith(color: AppColors.onSurfaceVariant),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(height: 6),
                        LocalizedText(
                          '${currentSettlement.periodStart.day}/${currentSettlement.periodStart.month} - ${currentSettlement.periodEnd.day}/${currentSettlement.periodEnd.month}/${currentSettlement.periodEnd.year}',
                          style: AppTypography.headlineSm.copyWith(
                            color: AppColors.onSurface,
                            fontWeight: FontWeight.bold,
                          ),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  StatusBadge(status: currentSettlement.status.toBadgeStatus()),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Financial Summary Hero Card
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [AppColors.surfaceContainerLow, AppColors.surfaceContainer],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(AppShapes.rXl),
                boxShadow: const [
                  BoxShadow(color: Color(0x0A000000), blurRadius: 8, offset: Offset(0, 2)),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            LocalizedText(
                              'THỰC NHẬN KỲ NÀY',
                              style: AppTypography.labelSm.copyWith(color: AppColors.tertiary),
                            ),
                            const SizedBox(height: 2),
                            LocalizedText(
                              _formatVnd(currentSettlement.netPayableAmount),
                              style: AppTypography.headlineLgMobile.copyWith(
                                color: AppColors.primary,
                                fontWeight: FontWeight.bold,
                              ),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      SizedBox(
                        width: 44,
                        height: 44,
                        child: const Icon(Icons.account_balance_wallet_rounded, color: AppColors.secondary, size: 24),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),

                  // Metrics Bento
                  Row(
                    children: [
                      Expanded(
                        child: Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: AppColors.surfaceContainerLowest.withAlpha(220),
                            borderRadius: BorderRadius.circular(AppShapes.rMd),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              LocalizedText(
                                count == null ? 'Doanh thu' : 'Doanh thu ($count đơn)',
                                style: AppTypography.labelSm.copyWith(color: AppColors.tertiary),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                              const SizedBox(height: 2),
                              LocalizedText(
                                _formatVnd(currentSettlement.grossAmount),
                                style: AppTypography.labelLg.copyWith(
                                  color: AppColors.onSurface,
                                  fontWeight: FontWeight.bold,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: AppColors.surfaceContainerLowest.withAlpha(220),
                            borderRadius: BorderRadius.circular(AppShapes.rMd),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              LocalizedText(
                                'Phí sàn',
                                style: AppTypography.labelSm.copyWith(color: AppColors.tertiary),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                              const SizedBox(height: 2),
                              LocalizedText(
                                '-${_formatVnd(currentSettlement.commissionAmount)}',
                                style: AppTypography.labelLg.copyWith(
                                  color: AppColors.primary,
                                  fontWeight: FontWeight.bold,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),

                  // Safety Rebate Box (+2%)
                  Container(
                    margin: const EdgeInsets.only(bottom: 12),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: currentSettlement.safetyRebateQualified
                          ? const Color(0xFFECFDF5)
                          : const Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: currentSettlement.safetyRebateQualified
                            ? const Color(0xFFA7F3D0)
                            : const Color(0xFFE2E8F0),
                      ),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          currentSettlement.safetyRebateQualified
                              ? Icons.verified_rounded
                              : Icons.info_rounded,
                          size: 22,
                          color: currentSettlement.safetyRebateQualified
                              ? AppColors.secondary
                              : AppColors.tertiary,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                currentSettlement.safetyRebateQualified
                                    ? 'Đạt thưởng An toàn Biển (+2%)'
                                    : 'Quỹ thưởng An toàn Biển (+2%)',
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.bold,
                                  color: currentSettlement.safetyRebateQualified
                                      ? const Color(0xFF065F46)
                                      : const Color(0xFF334155),
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                currentSettlement.safetyRebateNote != null && currentSettlement.safetyRebateNote!.isNotEmpty
                                    ? currentSettlement.safetyRebateNote!
                                    : (currentSettlement.safetyRebateQualified
                                        ? 'Đạt đủ điều kiện: Đối tác hàng đầu (TOP_RATED) & không vi phạm an toàn.'
                                        : 'Yêu cầu: Đạt huy hiệu Đối tác hàng đầu (TOP_RATED), rating ≥ 4.80 và 0 lỗi an toàn.'),
                                style: TextStyle(
                                  fontSize: 11,
                                  color: currentSettlement.safetyRebateQualified
                                      ? const Color(0xFF047857)
                                      : const Color(0xFF64748B),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),

                  // Distribution Gauge
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Flexible(
                        child: LocalizedText(
                          'Tỷ lệ phân phối sàn & đối tác',
                          style: AppTypography.labelSm.copyWith(color: AppColors.tertiary),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Flexible(
                        child: LocalizedText(
                          currentSettlement.grossAmount > 0
                              ? '${(currentSettlement.netPayableAmount / currentSettlement.grossAmount * 100).round()}% Đối tác • ${(currentSettlement.commissionAmount / currentSettlement.grossAmount * 100).round()}% Phí sàn'
                              : 'Đối tác • Phí sàn',
                          style: AppTypography.labelSm.copyWith(color: AppColors.secondary, fontWeight: FontWeight.bold),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(AppShapes.rFull),
                    child: SizedBox(
                      height: 8,
                      child: Row(
                        children: [
                          if (currentSettlement.netPayableAmount > 0)
                            Expanded(flex: (currentSettlement.netPayableAmount * 100).ceil(), child: Container(color: AppColors.secondary)),
                          if (currentSettlement.commissionAmount > 0)
                            Expanded(flex: (currentSettlement.commissionAmount * 100).ceil(), child: Container(color: AppColors.primaryContainer)),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Payout Lifecycle Stepper 3 Bước (Chốt số kỳ -> Kế toán duyệt -> Đã chuyển khoản)
            _buildPayoutProgressStepper(currentSettlement),

            // Settlement Status info if paid
            if (currentSettlement.paid) ...[
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: AppColors.secondaryContainer.withOpacity(0.35),
                  borderRadius: BorderRadius.circular(AppShapes.rMd),
                  border: Border.all(color: AppColors.secondary.withOpacity(0.3)),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.check_circle_rounded, color: AppColors.secondary, size: 22),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        'Kỳ đối soát này đã được thanh toán.',
                        style: const TextStyle(fontSize: 12, color: AppColors.onSurface, fontWeight: FontWeight.w500),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),
            ],

            // Detailed Service Bookings in Cycle
            LocalizedText('Đơn dịch vụ trong kỳ', style: AppTypography.headlineSm.copyWith(color: AppColors.onSurface)),
            const SizedBox(height: 4),
            LocalizedText('Các đơn đã hoàn thành thực tế được chốt đối soát', style: AppTypography.bodySm.copyWith(color: AppColors.tertiary)),
            const SizedBox(height: 10),

            if (_fetchingDetail)
              const LinearProgressIndicator()
            else if (settlementOrders == null)
              TextButton(
                onPressed: () => setState(() { _loadDetail(); }),
                child: const Text('Chưa tải được danh sách đơn. Thử lại'),
              )
            else if (settlementOrders.isEmpty)
              const Text('Không có đơn được tính vào kỳ này.')
            else
              for (final line in settlementOrders)
                Builder(builder: (context) {
                  final order = _db.subOrders.where((o) => o.id == line.id).firstOrNull;
                  return ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(_formatShortCode(line.id, prefix: 'SUB')),
                    subtitle: order == null ? null : Text(order.serviceName),
                    trailing: Text(line.net == null ? '—' : _formatVnd(line.net!)),
                    onTap: order == null ? null : () => Navigator.push(context,
                      MaterialPageRoute(builder: (_) => SubOrderDetailScreen(subOrder: order))),
                  );
                }),
            const SizedBox(height: 32),
          ],
        ),
      ),
    );
  }

  Widget _buildPayoutProgressStepper(SettlementModel settlement) {
    final isPaid = settlement.status == SettlementStatus.paid;
    // Step 0: Chốt số kỳ (done)
    // Step 1: Đang chờ kế toán duyệt (done if paid, current if pending)
    // Step 2: Đã chuyển khoản ngân hàng (done if paid, next if pending)
    final currentStep = isPaid ? 2 : settlement.status == SettlementStatus.finalized ? 1 : 0;

    final steps = [
      {
        'title': 'Chốt số kỳ',
        'desc': 'Ngày ${settlement.periodEnd.day}/${settlement.periodEnd.month}',
        'icon': Icons.rule_folder_rounded,
      },
      {
        'title': 'Kế toán duyệt',
        'desc': isPaid ? 'Đã phê duyệt' : 'Đang rà soát',
        'icon': Icons.verified_user_rounded,
      },
      {
        'title': 'Chuyển khoản NH',
        'desc': isPaid ? 'Đã giải ngân' : '24-48h làm việc',
        'icon': Icons.account_balance_rounded,
      },
    ];

    return Container(
      margin: const EdgeInsets.only(bottom: 18),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFE2E8F0)),
        boxShadow: const [
          BoxShadow(color: Color(0x06000000), blurRadius: 6, offset: Offset(0, 2)),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Row(
                children: [
                  Icon(Icons.timeline_rounded, size: 22, color: AppColors.secondary),
                  SizedBox(width: 6),
                  Text(
                    'Tiến trình giải ngân',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.bold,
                      color: AppColors.navyAnchor,
                    ),
                  ),
                ],
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: isPaid ? const Color(0xFFECFDF5) : const Color(0xFFFFFBEB),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: isPaid ? const Color(0xFFA7F3D0) : const Color(0xFFFDE68A)),
                ),
                child: Text(
                  isPaid ? 'ĐÃ GIẢI NGÂN' : 'ĐANG XỬ LÝ',
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.bold,
                    color: isPaid ? const Color(0xFF059669) : const Color(0xFFD97706),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Row(
            children: List.generate(steps.length * 2 - 1, (index) {
              if (index.isOdd) {
                final stepIndex = index ~/ 2;
                final isDone = currentStep > stepIndex;
                return Expanded(
                  child: Container(
                    height: 2.5,
                    color: isDone ? const Color(0xFF10B981) : const Color(0xFFE2E8F0),
                  ),
                );
              }
              final stepIndex = index ~/ 2;
              final isDone = currentStep > stepIndex;
              final isCurrent = currentStep == stepIndex;
              final step = steps[stepIndex];

              final Color iconColor = isDone || isCurrent ? AppColors.secondary : AppColors.tertiary;
              final Color textColor = isCurrent
                  ? AppColors.secondary
                  : (isDone ? AppColors.navyAnchor : const Color(0xFF94A3B8));

              return Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  SizedBox(
                    width: 34,
                    height: 34,
                    child: Icon(
                      isDone ? Icons.check_rounded : (step['icon'] as IconData),
                      size: 22,
                      color: iconColor,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    step['title'] as String,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: isCurrent || isDone ? FontWeight.bold : FontWeight.w500,
                      color: textColor,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    step['desc'] as String,
                    style: const TextStyle(
                      fontSize: 9.5,
                      color: AppColors.tertiary,
                    ),
                  ),
                ],
              );
            }),
          ),
        ],
      ),
    );
  }
}
