import 'package:vendor_mobile/core/widgets/app_dialog.dart';
import 'dart:convert';

import 'package:vendor_mobile/core/widgets/feedback_dialog.dart';
import 'package:vendor_mobile/core/l10n/app_localizations.dart';
import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';
import '../../../../core/models/vendor_models.dart';
import '../../../../core/data/vendor_store.dart';
import '../../../../core/data/vendor_repositories.dart';

class ReviewFeedbackScreen extends StatefulWidget {
  const ReviewFeedbackScreen({super.key});

  @override
  State<ReviewFeedbackScreen> createState() => _ReviewFeedbackScreenState();
}

class _ReviewFeedbackScreenState extends State<ReviewFeedbackScreen> {
  final VendorReviewRepository _reviewRepo = VendorReviewRepository();
  final VendorStore _db = VendorStore.instance;

  String _currentFilter = 'all'; // all, pending, 5star, 4star, flagged
  final Map<String, TextEditingController> _replyControllers = {};
  final Map<String, bool> _isDraftingReply = {};
  String? _editingReplyReviewId;

  Future<void> _draftReplyWithAi(String reviewId) async {
    setState(() => _isDraftingReply[reviewId] = true);
    try {
      final draft = await VendorAiRepository().draftReviewReply(reviewId: reviewId);
      final ctrl = _getReplyController(reviewId, null);
      ctrl.text = draft.draftedReply;
      if (mounted) {
        FeedbackDialog.success.show(context, 'AI đã tạo gợi ý câu trả lời chuẩn nghiệp vụ.');
      }
    } catch (e) {
      if (mounted) {
        FeedbackDialog.error.show(context, 'Lỗi tạo phản hồi AI: $e');
      }
    } finally {
      if (mounted) setState(() => _isDraftingReply[reviewId] = false);
    }
  }

  @override
  void initState() {
    super.initState();
    _db.addListener(_onDbChanged);
  }

  @override
  void dispose() {
    _db.removeListener(_onDbChanged);
    for (final ctrl in _replyControllers.values) {
      ctrl.dispose();
    }
    super.dispose();
  }

  void _onDbChanged() {
    if (mounted) setState(() {});
  }

  TextEditingController _getReplyController(String reviewId, String? initialText) {
    if (!_replyControllers.containsKey(reviewId)) {
      _replyControllers[reviewId] = TextEditingController(text: initialText ?? '');
    }
    return _replyControllers[reviewId]!;
  }

  Future<void> _submitReply(String reviewId) async {
    final text = _replyControllers[reviewId]?.text.trim() ?? '';
    if (text.isEmpty) {
      FeedbackDialog.warning.show(context, 'Vui lòng nhập nội dung phản hồi.');
      return;
    }

    try {
      await _reviewRepo.replyToReview(reviewId, text);
      if (!mounted) return;
      setState(() {
        _editingReplyReviewId = null;
      });
      FeedbackDialog.success.show(context, 'Đã gửi phản hồi tới khách hàng thành công!');
    } catch (e) {
      if (!mounted) return;
      FeedbackDialog.error.show(context, 'Lỗi gửi phản hồi: $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final allReviews = _db.reviews;
    final pendingCount = allReviews.where((r) => r.vendorReply == null).length;
    final flaggedCount = allReviews.where((r) => r.isFlagged).length;

    final int count5 = allReviews.where((r) => r.rating == 5).length;
    final int count4 = allReviews.where((r) => r.rating == 4).length;
    final int count3 = allReviews.where((r) => r.rating == 3).length;
    final int count2 = allReviews.where((r) => r.rating == 2).length;
    final int count1 = allReviews.where((r) => r.rating == 1).length;
    final int totalReviews = allReviews.length;
    final double avgRating = totalReviews > 0
        ? (allReviews.fold<double>(0.0, (acc, r) => acc + r.rating) / totalReviews)
        : 0.0;

    final double pct5 = totalReviews > 0 ? count5 / totalReviews : 0.0;
    final double pct4 = totalReviews > 0 ? count4 / totalReviews : 0.0;
    final double pct3 = totalReviews > 0 ? count3 / totalReviews : 0.0;
    final double pct2 = totalReviews > 0 ? count2 / totalReviews : 0.0;
    final double pct1 = totalReviews > 0 ? count1 / totalReviews : 0.0;

    List<ReviewModel> filteredReviews = allReviews;
    if (_currentFilter == 'pending') {
      filteredReviews = allReviews.where((r) => r.vendorReply == null).toList();
    } else if (_currentFilter == '5star') {
      filteredReviews = allReviews.where((r) => r.rating == 5).toList();
    } else if (_currentFilter == '4star') {
      filteredReviews = allReviews.where((r) => r.rating == 4).toList();
    } else if (_currentFilter == '3star') {
      filteredReviews = allReviews.where((r) => r.rating == 3).toList();
    } else if (_currentFilter == '2star') {
      filteredReviews = allReviews.where((r) => r.rating == 2).toList();
    } else if (_currentFilter == '1star') {
      filteredReviews = allReviews.where((r) => r.rating == 1).toList();
    } else if (_currentFilter == 'flagged') {
      filteredReviews = allReviews.where((r) => r.isFlagged).toList();
    }

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const LocalizedText('Đánh giá & Phản hồi'),
        backgroundColor: AppColors.surface,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded, color: AppColors.tertiary),
          onPressed: () => Navigator.maybePop(context),
        ),
        actions: [
          IconButton(
            tooltip: 'AI Review Coaching',
            icon: const Icon(Icons.smart_toy_rounded, color: AppColors.secondary),
            onPressed: _showCoachingSheet,
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Performance Metrics Hub
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: AppColors.surfaceContainerLowest,
                borderRadius: BorderRadius.circular(AppShapes.rXl),
                border: Border.all(color: const Color(0xFFE2E8F0)),
                boxShadow: const [
                  BoxShadow(color: Color(0x0A000000), blurRadius: 10, offset: Offset(0, 2)),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Expanded(
                        child: Text(
                          'Tổng quan',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.bold,
                            color: AppColors.navyAnchor,
                          ),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                        decoration: BoxDecoration(
                          color: const Color(0xFFECFDF5),
                          borderRadius: BorderRadius.circular(AppShapes.rFull),
                          border: Border.all(color: const Color(0xFFA7F3D0)),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(Icons.verified_rounded, size: 22, color: AppColors.secondary),
                            const SizedBox(width: 4),
                            Text(
                              totalReviews > 0
                                  ? '${((count5 + count4) * 100 / totalReviews).toInt()}% Hài lòng'
                                  : 'Chưa có đánh giá',
                              style: AppTypography.labelSm.copyWith(
                                color: const Color(0xFF059669),
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),

                  // Rating Breakdown (Google Play / Klook Style)
                  Row(
                    children: [
                      // Score Column
                      Container(
                        width: 104,
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 14),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF8FAFC),
                          borderRadius: BorderRadius.circular(AppShapes.rMd),
                          border: Border.all(color: const Color(0xFFE2E8F0)),
                        ),
                        child: Column(
                          children: [
                            Text(
                              totalReviews > 0 ? avgRating.toStringAsFixed(1) : '—',
                              style: const TextStyle(
                                fontSize: 32,
                                fontWeight: FontWeight.w800,
                                color: AppColors.navyAnchor,
                                letterSpacing: -0.5,
                              ),
                            ),
                            const SizedBox(height: 2),
                            FittedBox(
                              fit: BoxFit.scaleDown,
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: List.generate(
                                  5,
                                  (index) => Icon(
                                    index < avgRating.round() ? Icons.star_rounded : Icons.star_border_rounded,
                                    size: 22,
                                    color: AppColors.iconRating,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              '$totalReviews đánh giá',
                              style: const TextStyle(fontSize: 11, color: AppColors.tertiary, fontWeight: FontWeight.w500),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 14),

                      // Google Play / Klook Horizontal Distribution Bars
                      Expanded(
                        child: Column(
                          children: [
                            _buildRatingBar(5, pct5, count5),
                            const SizedBox(height: 5),
                            _buildRatingBar(4, pct4, count4),
                            const SizedBox(height: 5),
                            _buildRatingBar(3, pct3, count3),
                            const SizedBox(height: 5),
                            _buildRatingBar(2, pct2, count2),
                            const SizedBox(height: 5),
                            _buildRatingBar(1, pct1, count1),
                          ],
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Horizontal Filter Tabs
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _buildFilterTab('all', 'Tất cả (${allReviews.length})'),
                  const SizedBox(width: 8),
                  _buildFilterTab('pending', 'Chưa phản hồi', badge: pendingCount.toString()),
                  const SizedBox(width: 8),
                  _buildFilterTab('5star', '5 sao', icon: Icons.star_rounded),
                  const SizedBox(width: 8),
                  _buildFilterTab('4star', '4 sao', icon: Icons.star_rounded),
                  if (flaggedCount > 0) ...[
                    const SizedBox(width: 8),
                    _buildFilterTab('flagged', 'Bị báo cáo ($flaggedCount)', icon: Icons.flag_rounded, isDestructive: true),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Review List
            if (filteredReviews.isEmpty) ...[
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(32),
                decoration: BoxDecoration(
                  color: AppColors.surfaceContainerLowest,
                  borderRadius: BorderRadius.circular(AppShapes.rLg),
                ),
                child: Column(
                  children: [
                    const Icon(Icons.rate_review_rounded, size: 24, color: AppColors.iconRating),
                    const SizedBox(height: 12),
                    LocalizedText(
                      'Không có đánh giá nào trong bộ lọc này.',
                      style: AppTypography.bodyMd.copyWith(color: AppColors.tertiary),
                    ),
                  ],
                ),
              ),
            ] else ...[
              ListView.separated(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                itemCount: filteredReviews.length,
                separatorBuilder: (_, __) => const SizedBox(height: 14),
                itemBuilder: (context, index) {
                  final review = filteredReviews[index];
                  return _buildReviewCard(review);
                },
              ),
            ],
            const SizedBox(height: 40),
          ],
        ),
      ),
    );
  }

  Widget _buildRatingBar(int star, double percentage, int count) {
    final filterKey = '${star}star';
    final isSelected = _currentFilter == filterKey;

    return InkWell(
      onTap: () {
        setState(() {
          _currentFilter = isSelected ? 'all' : filterKey;
        });
      },
      borderRadius: BorderRadius.circular(6),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 1.5),
        child: Row(
          children: [
            SizedBox(
              width: 18,
              child: Row(
                children: [
                  Text(
                    '$star',
                    style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: isSelected ? FontWeight.bold : FontWeight.w600,
                      color: isSelected ? AppColors.secondary : AppColors.onSurface,
                    ),
                  ),
                  const SizedBox(width: 1),
                  const Flexible(
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Icon(Icons.star_rounded, size: 22, color: AppColors.iconRating),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 6),
            Expanded(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: LinearProgressIndicator(
                  value: percentage,
                  minHeight: 7,
                  backgroundColor: const Color(0xFFF1F5F9),
                  valueColor: AlwaysStoppedAnimation<Color>(
                    star >= 4
                        ? const Color(0xFFF59E0B)
                        : (star == 3 ? const Color(0xFFFBBF24) : const Color(0xFFEF4444)),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            SizedBox(
              width: 24,
              child: Text(
                '$count',
                textAlign: TextAlign.right,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
                  color: isSelected ? AppColors.secondary : AppColors.tertiary,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildFilterTab(String id, String label, {String? badge, IconData? icon, bool isDestructive = false}) {
    final isSelected = _currentFilter == id;

    return GestureDetector(
      onTap: () => setState(() => _currentFilter = id),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: isSelected ? AppColors.secondary : AppColors.surfaceContainerLowest,
          borderRadius: BorderRadius.circular(AppShapes.rFull),
          boxShadow: const [
            BoxShadow(color: Color(0x0A000000), blurRadius: 4, offset: Offset(0, 1)),
          ],
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              Icon(
                icon,
                size: 22,
                color: isDestructive ? AppColors.error : AppColors.iconRating,
              ),
              const SizedBox(width: 4),
            ],
            LocalizedText(
              label,
              style: AppTypography.labelMd.copyWith(
                color: isSelected
                    ? AppColors.onSecondary
                    : (isDestructive ? AppColors.error : AppColors.onSurface),
                fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
              ),
            ),
            if (badge != null) ...[
              const SizedBox(width: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                decoration: BoxDecoration(
                  color: isSelected ? Colors.white : AppColors.primaryContainer,
                  borderRadius: BorderRadius.circular(AppShapes.rFull),
                ),
                child: LocalizedText(
                  badge,
                  style: AppTypography.labelSm.copyWith(
                    color: isSelected ? AppColors.secondary : AppColors.onPrimary,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _flagReview(ReviewModel review) async {
    var draft = '';
    final reason = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AppAlertDialog(
        title: const LocalizedText('Báo cáo đánh giá'),
        content: TextField(
          maxLength: 255,
          maxLines: 3,
          decoration: const InputDecoration(labelText: 'Lý do'),
          onChanged: (value) => draft = value,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const LocalizedText('Hủy'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, draft.trim()),
            child: const LocalizedText('Gửi báo cáo'),
          ),
        ],
      ),
    );
    if (!mounted || reason == null || reason.isEmpty) return;
    try {
      await _reviewRepo.flagReview(review.id, reason);
      if (mounted) FeedbackDialog.success.show(context, 'Đã báo cáo đánh giá.');
      await _reviewRepo.getReviews();
    } catch (error) {
      if (mounted) FeedbackDialog.error.show(context, error.toString());
    }
  }

  Widget _buildReviewCard(ReviewModel review) {
    final hasReply = review.vendorReply != null && review.vendorReply!.isNotEmpty;
    final isEditing = _editingReplyReviewId == review.id;
    final replyController = _getReplyController(review.id, review.vendorReply);

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surfaceContainerLowest,
        borderRadius: BorderRadius.circular(AppShapes.rLg),
        boxShadow: const [
          BoxShadow(color: Color(0x0A000000), blurRadius: 8, offset: Offset(0, 2)),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Header
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              CircleAvatar(
                radius: 20,
                backgroundColor: AppColors.secondaryFixed,
                child: LocalizedText(
                  review.customerName.split(' ').last.substring(0, 1).toUpperCase(),
                  style: AppTypography.labelLg.copyWith(
                    color: AppColors.onSecondaryFixed,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    LocalizedText(
                      review.customerName,
                      style: AppTypography.labelLg.copyWith(
                        color: AppColors.onSurface,
                        fontWeight: FontWeight.bold,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 2),
                    Row(
                      children: [
                        Flexible(
                          child: LocalizedText(
                            '#${review.subOrderId}',
                            style: AppTypography.labelSm.copyWith(
                              color: AppColors.secondary,
                              fontWeight: FontWeight.bold,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(width: 4),
                        Flexible(
                          child: LocalizedText(
                            '• ${review.serviceName}',
                            style: AppTypography.labelSm.copyWith(color: AppColors.tertiary),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: hasReply ? AppColors.surfaceContainer : AppColors.primaryFixed,
                  borderRadius: BorderRadius.circular(AppShapes.rFull),
                ),
                child: LocalizedText(
                  hasReply ? 'Đã trả lời' : 'Chưa trả lời',
                  style: AppTypography.labelSm.copyWith(
                    color: hasReply ? AppColors.secondary : AppColors.onPrimaryFixedVariant,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),

          Align(
            alignment: Alignment.centerRight,
            child: TextButton.icon(
              onPressed: review.isFlagged ? null : () => _flagReview(review),
              icon: const Icon(Icons.flag_outlined),
              label: LocalizedText(review.isFlagged ? 'Đã báo cáo' : 'Báo cáo'),
            ),
          ),

          // Rating Stars
          Row(
            children: List.generate(
              5,
              (index) => Icon(
                index < review.rating ? Icons.star_rounded : Icons.star_border_rounded,
                size: 22,
                color: AppColors.iconRating,
              ),
            ),
          ),
          const SizedBox(height: 8),

          // Customer Comment (Strictly Read-only)
          LocalizedText(
            review.comment,
            style: AppTypography.bodyMd.copyWith(
              color: AppColors.onSurface,
              height: 1.4,
            ),
          ),
          const SizedBox(height: 10),

          // Review images if present
          if (review.images.isNotEmpty) ...[
            SizedBox(
              height: 70,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: review.images.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (context, imgIdx) {
                  return ClipRRect(
                    borderRadius: BorderRadius.circular(AppShapes.rMd),
                    child: Image.network(
                      review.images[imgIdx],
                      width: 90,
                      height: 70,
                      fit: BoxFit.cover,
                      errorBuilder: (_, __, ___) => Container(
                        width: 90,
                        height: 70,
                        color: AppColors.surfaceContainerLow,
                        child: const Icon(Icons.image_rounded, color: AppColors.tertiary),
                      ),
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 12),
          ],

          // Vendor Response Section
          if (hasReply && !isEditing) ...[
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.surfaceContainerLow,
                borderRadius: BorderRadius.circular(AppShapes.rMd),
                border: Border(left: BorderSide(color: AppColors.secondary, width: 3)),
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
                            const Icon(Icons.reply_rounded, size: 22, color: AppColors.secondary),
                            const SizedBox(width: 4),
                            Expanded(
                              child: LocalizedText(
                                'Phản hồi từ nhà cung cấp',
                                style: AppTypography.labelSm.copyWith(
                                  color: AppColors.secondary,
                                  fontWeight: FontWeight.bold,
                                ),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 6),
                      TextButton.icon(
                        onPressed: () {
                          setState(() {
                            _editingReplyReviewId = review.id;
                            replyController.text = review.vendorReply!;
                          });
                        },
                        icon: const Icon(Icons.edit_rounded, size: 22, color: AppColors.secondary),
                        label: LocalizedText(
                          'Sửa',
                          style: AppTypography.labelSm.copyWith(color: AppColors.secondary),
                        ),
                        style: TextButton.styleFrom(
                          padding: EdgeInsets.zero,
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  LocalizedText(
                    review.vendorReply!,
                    style: AppTypography.bodySm.copyWith(color: AppColors.onSurfaceVariant),
                  ),
                ],
              ),
            ),
          ] else ...[
            // Reply Input Form (either initial reply or editing existing reply)
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.surfaceContainerLow,
                borderRadius: BorderRadius.circular(AppShapes.rMd),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      LocalizedText(
                        hasReply ? 'Chỉnh sửa phản hồi của bạn:' : 'Viết phản hồi tới khách hàng:',
                        style: AppTypography.labelSm.copyWith(
                          color: AppColors.tertiary,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      TextButton.icon(
                        onPressed: _isDraftingReply[review.id] == true ? null : () => _draftReplyWithAi(review.id),
                        icon: _isDraftingReply[review.id] == true
                            ? const SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.secondary))
                            : const Icon(Icons.smart_toy_rounded, size: 22, color: AppColors.secondary),
                        label: const Text(
                          'AI Gợi ý trả lời',
                          style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: AppColors.secondary),
                        ),
                        style: TextButton.styleFrom(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                          visualDensity: VisualDensity.compact,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: replyController,
                    maxLines: 3,
                    decoration: InputDecoration(
                      hintText: tr(context, 'Cảm ơn khách hàng và giải đáp thắc mắc nếu có...'),
                      hintStyle: AppTypography.bodySm.copyWith(color: AppColors.outline),
                      filled: true,
                      fillColor: AppColors.surfaceContainerLowest,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(AppShapes.rMd),
                        borderSide: const BorderSide(color: AppColors.outlineVariant),
                      ),
                      contentPadding: const EdgeInsets.all(10),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.end,
                    children: [
                      if (hasReply) ...[
                        TextButton(
                          onPressed: () {
                            setState(() => _editingReplyReviewId = null);
                          },
                          child: const LocalizedText('Hủy'),
                        ),
                        const SizedBox(width: 8),
                      ],
                      ElevatedButton.icon(
                        onPressed: () => _submitReply(review.id),
                        icon: const Icon(Icons.send_rounded, size: 22),
                        label: LocalizedText(hasReply ? 'Cập nhật' : 'Gửi phản hồi'),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.secondary,
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(AppShapes.rFull),
                          ),
                          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  void _showCoachingSheet() {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => const _ReviewCoachingModal(),
    );
  }
}

class _ReviewCoachingModal extends StatefulWidget {
  const _ReviewCoachingModal();

  @override
  State<_ReviewCoachingModal> createState() => _ReviewCoachingModalState();
}

class _ReviewCoachingModalState extends State<_ReviewCoachingModal> {
  final _aiRepo = VendorAiRepository();
  bool _isLoading = true;
  ReviewCoachingResultModel? _result;

  @override
  void initState() {
    super.initState();
    _loadCoaching();
  }

  Future<void> _openCoachingHistory() async {
    setState(() => _isLoading = true);
    try {
      final history = await _aiRepo.getReviewCoachingHistory();
      if (!mounted) return;
      if (history.isEmpty) {
        FeedbackDialog.info.show(context, 'Chưa có lịch sử review coaching.');
        return;
      }
      final selected = await showDialog<Map<String, dynamic>>(
        context: context,
        builder: (dialogContext) => SimpleDialog(
          title: const LocalizedText('Lịch sử review coaching'),
          children: [
            for (final entry in history)
              SimpleDialogOption(
                onPressed: () => Navigator.pop(dialogContext, entry),
                child: Text(entry['createdAt']?.toString() ?? '—'),
              ),
          ],
        ),
      );
      if (!mounted || selected == null) return;
      final payload = jsonDecode(selected['payloadJson'] as String);
      if (payload is! Map<String, dynamic>) {
        throw const FormatException('Không đọc được báo cáo đã lưu.');
      }
      setState(() => _result = ReviewCoachingResultModel.fromJson(payload));
    } catch (error) {
      if (mounted) FeedbackDialog.error.show(context, error.toString());
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  Future<void> _loadCoaching() async {
    setState(() {
      _isLoading = true;
      _result = null;
    });
    try {
      final result = await _aiRepo.getReviewCoaching();
      if (mounted) setState(() => _result = result);
    } catch (_) {
      // A missing result displays the retry state below.
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    return Container(
      constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.85),
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        top: 16,
        bottom: MediaQuery.of(context).padding.bottom + 16,
      ),
      decoration: const BoxDecoration(
        color: AppColors.surfaceContainerLowest,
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
              margin: const EdgeInsets.only(bottom: 14),
              decoration: BoxDecoration(
                color: const Color(0xFFCBD5E1),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ),
          Row(
            children: [
              Padding(
                padding: const EdgeInsets.all(6),
                child: const Icon(Icons.smart_toy_rounded, color: AppColors.secondary, size: 22),
              ),
              const SizedBox(width: 10),
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'AI Huấn luyện đánh giá & Dịch vụ',
                      style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: AppColors.navyAnchor),
                    ),
                    Text(
                      'Phân tích phản hồi khách hàng theo chuẩn du lịch biển',
                      style: TextStyle(fontSize: 11, color: AppColors.tertiary),
                    ),
                  ],
                ),
              ),
              IconButton(
                icon: const Icon(Icons.refresh_rounded, size: 22, color: AppColors.tertiary),
                onPressed: _isLoading ? null : _loadCoaching,
              ),
              IconButton(
                icon: const Icon(Icons.history),
                tooltip: 'Lịch sử review coaching',
                onPressed: _isLoading ? null : _openCoachingHistory,
              ),
            ],
          ),
          const SizedBox(height: 14),

          // Rating overview
          if (result != null)
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFFF1F5F9),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceAround,
              children: [
                Row(
                  children: [
                    const Icon(Icons.star_rounded, color: AppColors.iconRating, size: 24),
                    const SizedBox(width: 6),
                    Text(
                      result.averageRating?.toStringAsFixed(1) ?? '—',
                      style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold, color: AppColors.navyAnchor),
                    ),
                    const Text(' / 5.0', style: TextStyle(fontSize: 12, color: AppColors.tertiary)),
                  ],
                ),
                Container(width: 1, height: 28, color: const Color(0xFFCBD5E1)),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${result.totalReviewsAnalyzed} đánh giá',
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: AppColors.navyAnchor),
                    ),
                    const Text('Đã được AI phân tích', style: TextStyle(fontSize: 11, color: AppColors.tertiary)),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),

          // Content
          Expanded(
            child: _isLoading
                ? const Center(child: CircularProgressIndicator())
                : result == null
                    ? Center(child: TextButton(onPressed: _loadCoaching, child: const Text('Không tải được phân tích đánh giá. Thử lại')))
                    : result.totalReviewsAnalyzed == 0
                    ? const Center(child: Text('Chưa có đánh giá để phân tích.'))
                    : SingleChildScrollView(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Trụ cột dịch vụ & Điểm hài lòng:',
                          style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: AppColors.navyAnchor),
                        ),
                        const SizedBox(height: 8),
                        _buildPillarTile('Hướng dẫn viên', result.pillars['GUIDE']),
                        _buildPillarTile('An toàn biển & Thiết bị', result.pillars['SAFETY']),
                        _buildPillarTile('Đúng giờ khởi hành', result.pillars['PUNCTUALITY']),
                        _buildPillarTile('Giá trị & Trải nghiệm', result.pillars['VALUE']),
                        const SizedBox(height: 16),

                        if (result.actionItems.isNotEmpty) ...[
                          const Text(
                            'Khuyến nghị hành động để tăng điểm:',
                            style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: AppColors.navyAnchor),
                          ),
                          const SizedBox(height: 8),
                          ...result.actionItems.map((item) {
                            return Container(
                              margin: const EdgeInsets.only(bottom: 8),
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: Colors.white,
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(color: const Color(0xFFE2E8F0)),
                              ),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Icon(Icons.check_circle_rounded, size: 22, color: AppColors.secondary),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          item['title']?.toString() ?? item['action']?.toString() ?? 'Hành động đề xuất',
                                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: AppColors.navyAnchor),
                                        ),
                                        if (item['recommendation'] != null || item['description'] != null || item['reason'] != null)
                                          Padding(
                                            padding: const EdgeInsets.only(top: 2),
                                            child: Text(
                                              (item['recommendation'] ?? item['description'] ?? item['reason']).toString(),
                                              style: const TextStyle(fontSize: 11, color: AppColors.onSurfaceVariant),
                                            ),
                                          ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            );
                          }),
                        ],
                      ],
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildPillarTile(String title, dynamic data) {
    final points = data is Map ? data['scoreOutOf10'] : null;
    final legacy = data is Map ? data['sentimentScore'] : null;
    if (points is! num && legacy is! num) {
      return Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(title, style: const TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant)),
            const Text('Chưa có dữ liệu', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Color(0xFF16A34A))),
          ],
        ),
      );
    }
    final score = points is num ? points / 10 : (legacy as num).toDouble();
    final pct = (score * 100).clamp(0, 100).toInt();
    final isGood = pct >= 70;

    return Container(
      margin: const EdgeInsets.only(bottom: 6),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(title, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.navyAnchor)),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
            decoration: BoxDecoration(
              color: isGood ? const Color(0xFFDCFCE7) : const Color(0xFFFEF3C7),
              borderRadius: BorderRadius.circular(6),
            ),
            child: Text(
              '${(score * 10).toStringAsFixed(1)}/10',
              style: TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.bold,
                color: isGood ? const Color(0xFF166534) : const Color(0xFFB45309),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
