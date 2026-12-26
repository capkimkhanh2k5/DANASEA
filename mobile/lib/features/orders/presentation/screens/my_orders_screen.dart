import 'checkout_return.dart';
import 'package:mobile/core/l10n/app_localizations.dart';
import 'package:flutter/material.dart';
import '../../../../core/auth/auth_session.dart';
import '../../../../core/data/order_repository.dart';
import '../../../../core/models/danasea_models.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';
import '../../../../shared/widgets/app_pill_button.dart';
import '../../../checkout/presentation/screens/checkout_screen.dart';
import '../../../checkout/presentation/screens/e_ticket_qr_screen.dart';
import '../../../experience_detail/presentation/screens/catalog_detail_screen.dart';
import 'order_detail_screen.dart';

class MyOrdersScreen extends StatefulWidget {
  final VoidCallback? onExplore;

  final OrderRepository? repository;
  const MyOrdersScreen({super.key, this.onExplore, this.repository});

  @override
  State<MyOrdersScreen> createState() => MyOrdersScreenState();
}

class MyOrdersScreenState extends State<MyOrdersScreen> with CheckoutReturn<MyOrdersScreen> {
  late final _repository = widget.repository ?? OrderRepository();
  int _selectedFilterIndex = 0;
  List<MasterOrderModel> _orders = [];
  bool _loading = false;
  bool _hasMore = false;
  int _page = -1;
  int _generation = 0;
  String? _error;

  final List<String> _filters = [
    'Tất cả',
    'Chờ thanh toán',
    'Đã thanh toán',
    'Hoàn thành một phần',
    'Đã hoàn thành',
    'Đã hủy',
  ];

  void reload() {
    _loadOrders();
  }

  @override
  void initState() {
    super.initState();
    AuthSession.instance.accountVersion.addListener(_onAccountChanged);
    _loadOrders();
  }

  void _onAccountChanged() {
    _loadOrders();
  }

  @override
  void dispose() {
    AuthSession.instance.accountVersion.removeListener(_onAccountChanged);
    super.dispose();
  }

  Future<void> _loadOrders({bool loadMore = false}) async {
    if (loadMore && _loading) return;
    final generation = ++_generation;
    setState(() {
      _loading = true;
      _error = null;
      if (!loadMore) {
        _orders = [];
        _page = -1;
        _hasMore = false;
      }
    });
    try {
      final previousCount = _filteredOrders.length;
      do {
        final result = await _repository.list(page: _page + 1, size: 20);
        if (!mounted || generation != _generation) return;
        if (result.page != _page + 1) {
          throw AuthFailure('Dữ liệu máy chủ không hợp lệ.');
        }
        _orders.addAll(result.content);
        _page = result.page;
        _hasMore = _page + 1 < result.totalPages;
      } while (_hasMore && _filteredOrders.length == previousCount);
    } on AuthFailure catch (e) {
      if (mounted && generation == _generation) {
        setState(() => _error = e.message);
      }
    } catch (_) {
      if (mounted && generation == _generation) {
        setState(
          () => _error = 'Không thể tải danh sách đơn hàng. Vui lòng thử lại.',
        );
      }
    } finally {
      if (mounted && generation == _generation) {
        setState(() => _loading = false);
      }
    }
  }

  List<MasterOrderModel> get _filteredOrders {
    final all = _orders;
    if (_selectedFilterIndex == 0) return all;
    if (_selectedFilterIndex == 1) {
      return all
          .where((o) => o.status == MasterOrderStatus.pendingPayment)
          .toList();
    }
    if (_selectedFilterIndex == 2) {
      return all.where((o) => o.status == MasterOrderStatus.paid).toList();
    }
    if (_selectedFilterIndex == 3) {
      return all
          .where((o) => o.status == MasterOrderStatus.partiallyCompleted)
          .toList();
    }
    if (_selectedFilterIndex == 4) {
      return all
          .where((o) => o.status == MasterOrderStatus.completed)
          .toList();
    }
    return all
        .where((o) => o.status == MasterOrderStatus.cancelled)
        .toList();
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

  String _getStatusName(MasterOrderStatus status) {
    switch (status) {
      case MasterOrderStatus.pendingPayment:
        return 'Chờ thanh toán';
      case MasterOrderStatus.paid:
        return 'Đã thanh toán';
      case MasterOrderStatus.partiallyCompleted:
        return 'Hoàn thành một phần';
      case MasterOrderStatus.completed:
        return 'Đã hoàn thành';
      case MasterOrderStatus.cancelled:
        return 'Đã hủy';
    }
  }

  Color _getStatusColor(MasterOrderStatus status) {
    switch (status) {
      case MasterOrderStatus.paid:
        return AppColors.secondary;
      case MasterOrderStatus.completed:
        return AppColors.secondaryTeal;
      case MasterOrderStatus.pendingPayment:
        return AppColors.primary;
      case MasterOrderStatus.partiallyCompleted:
        return AppColors.tertiary;
      case MasterOrderStatus.cancelled:
        return AppColors.error;
    }
  }

  @override
  Widget build(BuildContext context) {
    final orders = _filteredOrders;

    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        automaticallyImplyLeading: false,
        title: LocalizedText(
          'Đơn hàng của tôi',
          style: AppTypography.headlineSm(color: AppColors.onSurface),
        ),
      ),
      body: Column(
        children: [
          // STATUS FILTER TABS
          Container(
            height: 48,
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(
                  horizontal: AppShapes.gutterMobile),
              itemCount: _filters.length,
              separatorBuilder: (_, unused) => const SizedBox(width: 8),
              itemBuilder: (context, index) {
                final isSel = _selectedFilterIndex == index;
                return InkWell(
                  onTap: () {
                    if (_selectedFilterIndex != index) {
                      setState(() => _selectedFilterIndex = index);
                      _loadOrders();
                    }
                  },
                  borderRadius: BorderRadius.circular(18),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                        horizontal: 14, vertical: 6),
                    decoration: BoxDecoration(
                      color: isSel
                          ? AppColors.secondary
                          : AppColors.surfaceContainerHigh,
                      borderRadius: BorderRadius.circular(18),
                      boxShadow: isSel ? AppShapes.shadowLevel1 : null,
                    ),
                    child: Center(
                      child: LocalizedText(
                        _filters[index],
                        style: AppTypography.labelSm(
                          color: isSel ? Colors.white : AppColors.onSurfaceVariant,
                          fontWeight: isSel ? FontWeight.w700 : FontWeight.w500,
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),
          ),

          // ORDERS LIST
          Expanded(
            child: RefreshIndicator(
              onRefresh: _loadOrders,
              child: _loading && orders.isEmpty
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null && orders.isEmpty
                      ? _buildErrorState()
                      : orders.isEmpty
                          ? ListView(
                              physics: const AlwaysScrollableScrollPhysics(),
                              children: [
                                SizedBox(
                                  height:
                                      MediaQuery.of(context).size.height * 0.55,
                                  child: _buildEmptyState(),
                                ),
                              ],
                            )
                          : ListView.separated(
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: const EdgeInsets.fromLTRB(
                                AppShapes.gutterMobile,
                                10,
                                AppShapes.gutterMobile,
                                110.0,
                              ),
                              itemCount: orders.length +
                                  ((_loading || _error != null || _hasMore)
                                      ? 1
                                      : 0),
                              separatorBuilder: (_, unused) =>
                                  const SizedBox(height: AppShapes.spaceMd),
                              itemBuilder: (context, index) {
                                if (index == orders.length) {
                                  if (_loading) {
                                    return const Padding(
                                      padding: EdgeInsets.all(16),
                                      child: Center(
                                        child: CircularProgressIndicator(),
                                      ),
                                    );
                                  }
                                  if (_error != null) {
                                    return Column(
                                      children: [
                                        LocalizedText(
                                          _error!,
                                          style: AppTypography.bodySm(
                                            color: AppColors.error,
                                          ),
                                          textAlign: TextAlign.center,
                                        ),
                                        TextButton(
                                          onPressed: () =>
                                              _loadOrders(loadMore: true),
                                          child: const LocalizedText('Thử lại'),
                                        ),
                                      ],
                                    );
                                  }
                                  if (_hasMore) {
                                    return AppPillButton(
                                      label: 'Xem thêm',
                                      onPressed: () =>
                                          _loadOrders(loadMore: true),
                                    );
                                  }
                                }
                                return _buildOrderCard(orders[index]);
                              },
                            ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildErrorState() {
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.all(AppShapes.gutterMobile),
      children: [
        const SizedBox(height: 80),
        const Icon(Icons.error_rounded, size: 24, color: AppColors.error),
        const SizedBox(height: 12),
        Center(
          child: LocalizedText(
            _error!,
            textAlign: TextAlign.center,
            style: AppTypography.bodyMd(color: AppColors.onSurface),
          ),
        ),
        const SizedBox(height: 16),
        Center(
          child: ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.secondary,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
              ),
            ),
            onPressed: _loadOrders,
            child: const LocalizedText(
              'Thử lại',
              style: TextStyle(color: Colors.white),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildOrderCard(MasterOrderModel order) {
    final statusColor = _getStatusColor(order.status);
    final confirmedCount = order.subOrders
        .where((s) =>
            s.status == SubOrderStatus.confirmed ||
            s.status == SubOrderStatus.completed)
        .length;
    final vendorName = order.subOrders.isNotEmpty &&
            order.subOrders.first.vendorName.isNotEmpty
        ? order.subOrders.first.vendorName
        : 'Đối tác DanaSea';

    return Container(
      decoration: BoxDecoration(
        color: AppColors.surfaceContainerLowest,
        borderRadius: AppShapes.radiusDefault,
        boxShadow: AppShapes.shadowLevel1,
        border: Border.all(color: AppColors.borderSubtle),
      ),
      padding: const EdgeInsets.all(AppShapes.spaceSm),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Shop / Vendor Header (Shopee Style)
          InkWell(
            onTap: () async {
              await Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => OrderDetailScreen(masterOrder: order),
                ),
              );
              if (mounted) _loadOrders();
            },
            borderRadius: BorderRadius.circular(8),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Row(
                    children: [
                      const Icon(
                        Icons.verified_rounded,
                        size: 22,
                        color: AppColors.secondary,
                      ),
                      const SizedBox(width: 5),
                      Flexible(
                        child: Text(
                          vendorName,
                          style: AppTypography.labelMd(
                            color: AppColors.onSurface,
                            fontWeight: FontWeight.w800,
                          ).copyWith(fontSize: 14.5),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      const SizedBox(width: 3),
                      const Icon(
                        Icons.chevron_right_rounded,
                        size: 22,
                        color: AppColors.tertiary,
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: statusColor.withValues(alpha: 0.15),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: LocalizedText(
                    _getStatusName(order.status),
                    style: AppTypography.labelSm(
                      color: statusColor,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 3),
          LocalizedText(
            'Ngày đặt: ${order.createdAt.day.toString().padLeft(2, '0')}/${order.createdAt.month.toString().padLeft(2, '0')}/${order.createdAt.year}',
            style: AppTypography.bodySm(color: AppColors.outline)
                .copyWith(fontSize: 11),
          ),
          const SizedBox(height: 10),

          // Sub Orders
          ...order.subOrders.map((sub) {
            final isConfirmed = sub.status == SubOrderStatus.confirmed ||
                sub.status == SubOrderStatus.completed;
            return Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: isConfirmed
                    ? AppColors.surfaceContainerLow
                    : AppColors.surfaceContainer,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Row(
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(6),
                    child: SizedBox(
                      width: 50,
                      height: 50,
                      child: sub.serviceImageUrl.isNotEmpty
                          ? Image.network(
                              sub.serviceImageUrl,
                              fit: BoxFit.cover,
                              errorBuilder: (_, _, _) => Container(
                                color: AppColors.surfaceContainerHigh,
                                child: const Icon(
                                  Icons.waves_rounded,
                                  size: 22,
                                  color: AppColors.secondary,
                                ),
                              ),
                            )
                          : Container(
                              color: AppColors.surfaceContainerHigh,
                              child: const Icon(
                                Icons.waves_rounded,
                                size: 22,
                                color: AppColors.secondary,
                              ),
                            ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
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
                          '${sub.quantity} khách • ${sub.departureLabel}',
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: AppTypography.bodySm(
                            color: AppColors.onSurfaceVariant,
                          ).copyWith(fontSize: 11),
                        ),
                        const SizedBox(height: 2),
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              isConfirmed
                                  ? Icons.check_circle_rounded
                                  : Icons.hourglass_top_rounded,
                              size: 22,
                              color: isConfirmed
                                  ? AppColors.secondary
                                  : AppColors.tertiary,
                            ),
                            const SizedBox(width: 4),
                            Flexible(
                              child: LocalizedText(
                                order.status == MasterOrderStatus.cancelled
                                    ? 'Đã hủy'
                                    : switch (sub.status) {
                                        SubOrderStatus.confirmed => 'Đã xác nhận',
                                        SubOrderStatus.completed => 'Đã hoàn thành',
                                        SubOrderStatus.rejected => 'Đã từ chối',
                                        SubOrderStatus.cancelled => 'Đã hủy',
                                        SubOrderStatus.refunded => 'Đã hoàn tiền',
                                        SubOrderStatus.pending => 'Chờ đối tác duyệt',
                                      },
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: AppTypography.labelSm(
                                  color: isConfirmed
                                      ? AppColors.secondary
                                      : AppColors.outline,
                                ).copyWith(fontSize: 10),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  if (isConfirmed)
                    IconButton(
                      icon: const Icon(Icons.qr_code_2_rounded,
                          color: AppColors.secondary, size: 24),
                      tooltip: tr(context, 'Xem vé QR'),
                      onPressed: () {
                        Navigator.push(
                          context,
                          MaterialPageRoute(
                            builder: (_) => ETicketQrScreen(
                              masterOrder: order,
                              subOrder: sub,
                              allSubOrders: order.subOrders,
                            ),
                          ),
                        );
                      },
                    ),
                ],
              ),
            );
          }),

          const Divider(height: 12),

          // Total & Actions
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: LocalizedText(
                  'Tổng thanh toán:',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.bodySm(
                    color: AppColors.onSurfaceVariant,
                  ).copyWith(fontSize: 11),
                ),
              ),
              const SizedBox(width: 8),
              LocalizedText(
                _formatPrice(order.totalAmount),
                style: AppTypography.headlineSm(
                  color: AppColors.primary,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Align(
            alignment: Alignment.centerRight,
            child: Wrap(
              alignment: WrapAlignment.end,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 8,
              runSpacing: 8,
              children: [
                OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    side: const BorderSide(color: AppColors.borderSubtle),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                    ),
                    padding: const EdgeInsets.symmetric(
                        horizontal: 14, vertical: 8),
                  ),
                  onPressed: () async {
                    await Navigator.push<void>(
                      context,
                      MaterialPageRoute(
                        builder: (_) =>
                            OrderDetailScreen(masterOrder: order),
                      ),
                    );
                    if (mounted) _loadOrders();
                  },
                  child: LocalizedText(
                    'Chi tiết đơn',
                    style: AppTypography.labelSm(color: AppColors.onSurface),
                  ),
                ),
                if (order.status == MasterOrderStatus.pendingPayment)
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                      padding: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 8),
                    ),
                    onPressed: () => openCheckout(
                      CheckoutScreen(masterOrder: order),
                      _loadOrders,
                    ),
                    icon: const Icon(Icons.payment_rounded,
                        size: 22, color: Colors.white),
                    label: LocalizedText(
                      'Thanh toán ngay',
                      style: AppTypography.labelSm(color: Colors.white),
                    ),
                  ),
                if (confirmedCount > 0)
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                      padding: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 8),
                    ),
                    onPressed: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => ETicketQrScreen(
                            masterOrder: order,
                            subOrder: order.subOrders.isNotEmpty ? order.subOrders.first : null,
                            allSubOrders: order.subOrders,
                          ),
                        ),
                      );
                    },
                    icon: const Icon(Icons.qr_code_2_rounded,
                        size: 22, color: Colors.white),
                    label: LocalizedText(
                      'Vé QR & Kích hoạt',
                      style: AppTypography.labelSm(color: Colors.white),
                    ),
                  ),
                if (order.status == MasterOrderStatus.cancelled &&
                    order.subOrders.isNotEmpty)
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.secondary,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                      padding: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 8),
                    ),
                    onPressed: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => CatalogDetailScreen(
                            serviceId: order.subOrders.first.serviceId,
                          ),
                        ),
                      );
                    },
                    icon: const Icon(Icons.replay_rounded,
                        size: 22, color: Colors.white),
                    label: LocalizedText(
                      'Đặt lại',
                      style: AppTypography.labelSm(color: Colors.white),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildEmptyState() {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(AppShapes.gutterMobile),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            SizedBox(
              width: 72,
              height: 72,
              child: const Icon(Icons.receipt_long_rounded,
                  size: 24, color: AppColors.secondary),
            ),
            const SizedBox(height: 14),
            LocalizedText(
              'Chưa có đơn hàng trong mục này',
              style: AppTypography.headlineSm(color: AppColors.onSurface),
            ),
            const SizedBox(height: 6),
            LocalizedText(
              'Các đơn đặt chỗ trải nghiệm biển của bạn sẽ được hiển thị và cập nhật theo trạng thái tại đây.',
              textAlign: TextAlign.center,
              style: AppTypography.bodySm(color: AppColors.onSurfaceVariant),
            ),
            const SizedBox(height: 16),
            if (widget.onExplore != null)
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.secondary,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(18),
                  ),
                ),
                onPressed: widget.onExplore,
                child: const LocalizedText('Khám phá trải nghiệm biển'),
              ),
          ],
        ),
      ),
    );
  }
}
