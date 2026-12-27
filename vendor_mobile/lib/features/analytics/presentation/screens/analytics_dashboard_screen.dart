import 'package:vendor_mobile/core/l10n/app_localizations.dart';
import 'package:vendor_mobile/core/widgets/feedback_dialog.dart';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/data/vendor_store.dart';
import '../../../../core/data/vendor_repositories.dart';
import '../../../../core/data/vendor_repository_interfaces.dart';
import '../../../../core/models/vendor_models.dart';

class AnalyticsDashboardScreen extends StatefulWidget {
  const AnalyticsDashboardScreen({
    super.key, this.dashboard, this.reports, this.services,
  });
  final IVendorDashboardRepository? dashboard;
  final IVendorReportRepository? reports;
  final IVendorServiceRepository? services;


  @override
  State<AnalyticsDashboardScreen> createState() =>
      _AnalyticsDashboardScreenState();
}

class _AnalyticsDashboardScreenState extends State<AnalyticsDashboardScreen> {
  final VendorStore _db = VendorStore.instance;
  late final _dashboardRepo = widget.dashboard ?? VendorDashboardRepository();
  late final _reports = widget.reports ?? VendorReportRepository();
  late final _services = widget.services ?? VendorServiceRepository();

  String _timeRange = '30d'; // '7d', '30d', '90d', '12m'
  VendorDashboardModel _metrics = const VendorDashboardModel();
  List<({String week, int revenue})> _trend = const [];
  int _loadRevision = 0;
  bool _trendUnavailable = false;
  bool _isLoading = true;
  bool _loadingMetrics = true;
  bool _metricsUnavailable = false;
  bool _isExporting = false;

  @override
  void initState() {
    super.initState();
    _db.addListener(_onDbChanged);
    _loadAnalyticsData();
  }

  @override
  void dispose() {
    _db.removeListener(_onDbChanged);
    super.dispose();
  }

  void _onDbChanged() {
    if (mounted) setState(() {});
  }

  (DateTime, DateTime) _resolveDateWindow() {
    final now = DateTime.now();
    switch (_timeRange) {
      case '7d':
        return (now.subtract(const Duration(days: 6)), now);
      case '90d':
        return (DateTime(now.year, ((now.month - 1) ~/ 3) * 3 + 1, 1), now);
      case '12m':
        return (now.subtract(const Duration(days: 364)), now);
      case '30d':
      default:
        return (now.subtract(const Duration(days: 29)), now);
    }
  }

  void _openDetailedReport(bool cashflow) {
    final (from, to) = _resolveDateWindow();
    final repository = VendorReportRepository();
    final report = cashflow
        ? repository.getCashflowReport(from, to)
        : repository.getBreakdownReport(from, to);
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (sheetContext) => SafeArea(
        child: SizedBox(
          height: MediaQuery.sizeOf(sheetContext).height * .65,
          child: FutureBuilder<Map<String, dynamic>>(
            future: report,
            builder: (context, snapshot) {
              final rawRows = snapshot.data?[cashflow ? 'items' : 'serviceBreakdown'];
              final rows = rawRows is List
                  ? rawRows.whereType<Map<String, dynamic>>()
                  : const <Map<String, dynamic>>[];
              final summary = snapshot.data?['summary'];
              return Column(
                children: [
                  ListTile(
                    title: LocalizedText(cashflow ? 'Dòng tiền' : 'Phân rã theo dịch vụ'),
                    subtitle: Text('${from.toIso8601String().split('T').first} – ${to.toIso8601String().split('T').first}'),
                  ),
                  if (snapshot.connectionState != ConnectionState.done)
                    const Expanded(child: Center(child: CircularProgressIndicator()))
                  else if (snapshot.hasError)
                    const Expanded(child: Center(child: LocalizedText('Không tải được báo cáo.')))
                  else
                    Expanded(
                      child: ListView(
                        children: [
                          if (!cashflow && summary is Map)
                            ListTile(
                              title: const LocalizedText('Tổng tiền thực nhận'),
                              trailing: Text(_reportAmount(summary['netPayout'])),
                            ),
                          if (rows.isEmpty)
                            const ListTile(title: LocalizedText('Không có dữ liệu trong kỳ.')),
                          for (final entry in rows)
                            ListTile(
                              title: Text(entry['serviceName']?.toString() ?? '—'),
                              subtitle: Text(cashflow
                                  ? '${entry['subOrderCode'] ?? '—'} · ${entry['bookingDate'] ?? '—'} · ${entry['cashStatus'] ?? '—'}'
                                  : '${_reportAmount(entry['revenue'])} · ${entry['paidOrderCount'] ?? '—'} đơn'),
                              trailing: Text(_reportAmount(entry[cashflow ? 'netAmount' : 'netPayout'])),
                            ),
                        ],
                      ),
                    ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }

  String _reportAmount(Object? amount) =>
      amount is num ? _formatVnd(amount.toDouble()) : '—';

  Future<void> _loadAnalyticsData() async {
    final revision = ++_loadRevision;
    final range = _timeRange;
    setState(() {
      _isLoading = true;
      _loadingMetrics = true;
      _metricsUnavailable = false;
      _trendUnavailable = false;
      _metrics = const VendorDashboardModel();
      _trend = const [];
    });
    final (from, to) = _resolveDateWindow();

    Future<void> metrics() async {
      try {
        final result = await _dashboardRepo.getDashboardMetrics(from: from, to: to);
        if (mounted && revision == _loadRevision) {
          setState(() { _metrics = result; _loadingMetrics = false; });
        }
      } catch (_) {
        if (mounted && revision == _loadRevision) {
          setState(() { _metricsUnavailable = true; _loadingMetrics = false; });
        }
      }
    }

    Future<void> revenue() async {
      try {
        final report = await _reports.getRevenueReport(
          from: from, to: to,
          groupBy: range == '12m' ? 'quarter' : range == '30d' ? 'week' : 'day',
        );
        if (!mounted || revision != _loadRevision) return;
        final totals = <String, num>{};
        for (final row in (report['items'] as List? ?? []).whereType<Map>()) {
          final key = row['periodKey']?.toString();
          final gmv = row['gmv'];
          if (key == null || gmv is! num) continue;
          final day = DateTime.tryParse(key);
          final label = day == null
              ? key.replaceFirstMapped(RegExp(r'^\d{2}(\d{2})-Q(\d)$'),
                  (m) => 'Q${m[2]}/${m[1]}').replaceFirst(RegExp(r'^\d{4}-W'), 'W')
              : range == '90d' ? 'T${day.month}' : '${day.day}/${day.month}';
          totals[label] = (totals[label] ?? 0) + gmv;
        }
        setState(() {
          _trendUnavailable = report['items'] is! List;
          _trend = [for (final e in totals.entries) (week: e.key, revenue: e.value.round())];
          _isLoading = false;
        });
      } catch (_) {
        if (mounted && revision == _loadRevision) setState(() {
          _trendUnavailable = true;
          _isLoading = false;
        });
      }
    }

    await Future.wait<void>([
      metrics(),
      revenue(),
      _services.getServices().then<void>((_) {}, onError: (Object _) {
        if (mounted && revision == _loadRevision) _db.markRead('Dịch vụ', failed: true);
      }),
    ]);
  }

  Future<void> _exportCsvData() async {
    if (_isExporting) return;
    setState(() => _isExporting = true);
    try {
      final (from, to) = _resolveDateWindow();
      final csvText = await _reports.exportReportCsv(
        type: 'revenue',
        from: from,
        to: to,
        groupBy: _timeRange == '12m' ? 'month' : 'day',
      );
      if (!mounted) return;
      setState(() => _isExporting = false);

      String? savedFilePath;
      final now = DateTime.now();
      final dateTag = '${now.year}${now.month.toString().padLeft(2, '0')}${now.day.toString().padLeft(2, '0')}_${now.hour.toString().padLeft(2, '0')}${now.minute.toString().padLeft(2, '0')}';
      final fileName = 'Bao_cao_kinh_doanh_Danasea_${_timeRange}_$dateTag.csv';

      final candidateDirs = [
        Directory('/storage/emulated/0/Download'),
        Directory('/sdcard/Download'),
        Directory('/storage/emulated/0/Documents'),
      ];

      for (final dir in candidateDirs) {
        try {
          if (dir.existsSync()) {
            final file = File('${dir.path}/$fileName');
            await file.writeAsString(csvText);
            savedFilePath = file.path;
            break;
          }
        } catch (_) {}
      }

      if (savedFilePath != null) {
        FeedbackDialog.success.show(context, 'Đã xuất file CSV thành công vào Thư mục Download');
      } else {
        Clipboard.setData(ClipboardData(text: csvText));
        FeedbackDialog.success.show(context, 'Đã sao chép nội dung CSV vào bộ nhớ tạm');
      }

      if (!mounted) return;

      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        backgroundColor: Colors.transparent,
        builder: (ctx) => Container(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.of(ctx).size.height * 0.75,
          ),
          padding: EdgeInsets.only(
            left: 20,
            right: 20,
            top: 16,
            bottom: MediaQuery.of(ctx).padding.bottom + 20,
          ),
          decoration: const BoxDecoration(
            color: Colors.white,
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
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Row(
                    children: [
                      Icon(
                        Icons.file_download_done_rounded,
                        color: AppColors.secondary,
                        size: 22,
                      ),
                      SizedBox(width: 8),
                      Text(
                        'Đã xuất file CSV báo cáo',
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.bold,
                          color: AppColors.onSurface,
                        ),
                      ),
                    ],
                  ),
                  TextButton.icon(
                    onPressed: () {
                      Clipboard.setData(ClipboardData(text: csvText));
                      FeedbackDialog.success.show(context, 'Đã sao chép dữ liệu CSV vào bộ nhớ tạm');
                    },
                    icon: const Icon(Icons.copy_rounded, size: 22),
                    label: const Text('Sao chép CSV'),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              if (savedFilePath != null) ...[
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFECFDF5),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: const Color(0xFFA7F3D0)),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.check_circle_rounded, size: 22, color: AppColors.secondary),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Đã lưu tại: $savedFilePath',
                          style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold, color: Color(0xFF065F46)),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 10),
              ],
              Flexible(
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: AppColors.surfaceContainerLow,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: SingleChildScrollView(
                    child: SelectableText(
                      csvText.isNotEmpty
                          ? csvText
                          : 'Không có dữ liệu phát sinh trong kỳ đã chọn.',
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontFamily: 'monospace',
                        color: AppColors.onSurface,
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() => _isExporting = false);
      FeedbackDialog.error.show(context, 'Lỗi xuất dữ liệu: $e');
    }
  }

  String _formatVnd(double amount) {
    final intVal = amount.round();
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

  @override
  Widget build(BuildContext context) {
    final services = _db.services;
    final revenue = _metrics.totalRevenue;
    final revenueText = revenue == null ? '—' : _formatVnd(revenue);
    final completion = _metrics.completionRate;
    final cancellation = _metrics.cancellationRate;

    final weeklyTrend = _trend;
    final int maxWeeklyRev = weeklyTrend.fold<int>(
      1,
      (prev, e) => e.revenue > prev ? e.revenue : prev,
    );

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        scrolledUnderElevation: 1,
        titleSpacing: 0,
        title: const Text(
          'Báo cáo phân tích kinh doanh',
          style: TextStyle(
            fontSize: 16.5,
            fontWeight: FontWeight.bold,
            color: Color(0xFF0F172A),
          ),
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        actions: [
          PopupMenuButton<bool>(
            tooltip: 'Báo cáo chi tiết',
            onSelected: _openDetailedReport,
            itemBuilder: (_) => const [
              PopupMenuItem(value: false, child: LocalizedText('Phân rã theo dịch vụ')),
              PopupMenuItem(value: true, child: LocalizedText('Dòng tiền')),
            ],
          ),
          Padding(
            padding: const EdgeInsets.only(right: 8),
            child: IconButton(
              onPressed: _isExporting ? null : _exportCsvData,
              tooltip: 'Xuất file CSV',
              splashRadius: 22,
              icon: _isExporting
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.secondary),
                    )
                  : SizedBox(
                      width: 36,
                      height: 36,
                      child: const Icon(
                        Icons.file_download_rounded,
                        size: 22,
                        color: AppColors.secondary,
                      ),
                    ),
            ),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _loadAnalyticsData,
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // 1. Time Range Segmented Selector (7 ngày | 30 ngày | Quý này | 12 tháng)
              Container(
                padding: const EdgeInsets.all(4),
                decoration: BoxDecoration(
                  color: const Color(0xFFF1F5F9),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                ),
                child: Row(
                  children: [
                    _buildTimeRangeTab('7d', '7 ngày'),
                    _buildTimeRangeTab('30d', '30 ngày'),
                    _buildTimeRangeTab('90d', 'Quý này'),
                    _buildTimeRangeTab('12m', '12 tháng'),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              if (_metricsUnavailable)
                const Padding(
                  padding: EdgeInsets.only(bottom: 8),
                  child: LocalizedText('Không tải được chỉ số tổng quan. Kéo xuống để thử lại.'),
                ),
              GridView.count(
                crossAxisCount: 2,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                mainAxisSpacing: 10,
                crossAxisSpacing: 10,
                childAspectRatio: 1.85,
                children: [
                  _buildMetricCard(
                    label: 'TỔNG DOANH THU',
                    value: _loadingMetrics ? '---' : revenueText,
                    valueColor: const Color(0xFF0F172A),
                  ),
                  _buildMetricCard(
                    label: 'LƯỢT ĐẶT VÉ HOÀN THÀNH',
                    value: _loadingMetrics ? '---' : (_metrics.completedOrders?.toString() ?? '—'),
                    valueColor: const Color(0xFF0F172A),
                  ),
                  _buildMetricCard(
                    label: 'TỶ LỆ HỦY',
                    value: _loadingMetrics
                        ? '---'
                        : cancellation == null ? '—' : '${cancellation.toStringAsFixed(0)}%',
                    valueColor: const Color(0xFF0284C7),
                  ),
                  _buildMetricCard(
                    label: 'TỶ LỆ HOÀN THÀNH',
                    value: _loadingMetrics
                        ? '---'
                        : completion == null ? '—' : '${completion.toStringAsFixed(0)}%',
                    valueColor: const Color(0xFF059669),
                  ),
                ],
              ),
              const SizedBox(height: 16),

              // 3. Revenue Trend Chart Card ("Xu hướng doanh thu")
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                  boxShadow: const [
                    BoxShadow(
                      color: Color(0x06000000),
                      blurRadius: 8,
                      offset: Offset(0, 2),
                    ),
                  ],
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Xu hướng doanh thu',
                      style: TextStyle(
                        fontSize: 14.5,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFF0F172A),
                      ),
                    ),
                    const SizedBox(height: 8),
                    const LocalizedText('Tổng GMV của tất cả dịch vụ'),
                    const SizedBox(height: 12),
                    const Divider(height: 1, color: Color(0xFFF1F5F9)),
                    const SizedBox(height: 14),

                    if (_isLoading)
                      const SizedBox(height: 180, child: Center(child: CircularProgressIndicator()))
                    else if (_trendUnavailable)
                      const SizedBox(
                        height: 180,
                        child: Center(child: LocalizedText('Không tải được dữ liệu doanh thu theo kỳ.')),
                      )
                    else if (weeklyTrend.isEmpty || weeklyTrend.every((item) => item.revenue == 0))
                      SizedBox(
                        height: 180,
                        width: double.infinity,
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: const [
                            Icon(
                              Icons.bar_chart_rounded,
                              size: 24,
                              color: AppColors.secondary,
                            ),
                            SizedBox(height: 8),
                            LocalizedText(
                              'Chưa có dữ liệu doanh thu phát sinh trong kỳ',
                              style: TextStyle(
                                fontSize: 12,
                                color: Color(0xFF94A3B8),
                              ),
                            ),
                          ],
                        ),
                      )
                    else
                      SizedBox(
                        height: 190,
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: weeklyTrend.map((item) {
                            final double ratio =
                                (item.revenue / maxWeeklyRev).clamp(0.0, 1.0);
                            return Expanded(
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 4,
                                ),
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.end,
                                  children: [
                                    Text(
                                      '${(item.revenue / 1000000).toStringAsFixed(1)}M',
                                      style: const TextStyle(
                                        fontSize: 9.5,
                                        color: Color(0xFF64748B),
                                        fontFamily: 'monospace',
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Container(
                                      height: 130 * ratio,
                                      width: double.infinity,
                                      decoration: const BoxDecoration(
                                        color: Color(0xFF0284C7),
                                        borderRadius: BorderRadius.vertical(
                                          top: Radius.circular(4),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(height: 6),
                                    Text(
                                      item.week,
                                      style: const TextStyle(
                                        fontSize: 10.5,
                                        fontWeight: FontWeight.w600,
                                        color: Color(0xFF64748B),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            );
                          }).toList(),
                        ),
                      ),

                    const SizedBox(height: 12),
                    const Divider(height: 1, color: Color(0xFFF1F5F9)),
                    const SizedBox(height: 10),
                    Text.rich(
                      TextSpan(
                        text: 'Tổng cộng: ',
                        style: const TextStyle(
                          fontSize: 12,
                          color: Color(0xFF64748B),
                        ),
                        children: [
                          TextSpan(
                            text: revenueText,
                            style: const TextStyle(
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF0F172A),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Danh sách dịch vụ
              Container(
                width: double.infinity,
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                  boxShadow: const [
                    BoxShadow(
                      color: Color(0x06000000),
                      blurRadius: 8,
                      offset: Offset(0, 2),
                    ),
                  ],
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Padding(
                      padding: EdgeInsets.all(16),
                      child: Text(
                        'Danh sách dịch vụ',
                        style: TextStyle(
                          fontSize: 14.5,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF0F172A),
                        ),
                      ),
                    ),
                    const Divider(height: 1, color: Color(0xFFF1F5F9)),
                    if (services.isEmpty)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 28),
                        child: Center(
                          child: Text(
                            'Chưa có dịch vụ nào được tạo trên hệ thống.',
                            style: TextStyle(
                              fontSize: 12,
                              color: Color(0xFF94A3B8),
                            ),
                          ),
                        ),
                      )
                    else
                      ListView.separated(
                        shrinkWrap: true,
                        physics: const NeverScrollableScrollPhysics(),
                        itemCount: services.length,
                        separatorBuilder: (context, index) => const Divider(height: 1, color: Color(0xFFF1F5F9)),
                        itemBuilder: (context, index) {
                          final s = services[index];
                          final isPublished = s.status == ServiceStatus.published;
                          return Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.center,
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        s.nameVi,
                                        style: const TextStyle(
                                          fontSize: 13,
                                          fontWeight: FontWeight.bold,
                                          color: Color(0xFF0F172A),
                                        ),
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                      if (s.maxCapacity > 0)
                                        Text('${s.maxCapacity} chỗ/ca', style: const TextStyle(
                                          fontSize: 11, color: Color(0xFF64748B),
                                        )),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 10),

                                // Doanh thu / Giá & Trạng thái
                                Column(
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Text(
                                      s.price > 0 ? _formatVnd(s.price) : '---',
                                      style: const TextStyle(
                                        fontSize: 13,
                                        fontWeight: FontWeight.bold,
                                        color: AppColors.secondary,
                                      ),
                                    ),
                                    const SizedBox(height: 3),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                      decoration: BoxDecoration(
                                        color: isPublished ? const Color(0xFFDCFCE7) : const Color(0xFFF1F5F9),
                                        borderRadius: BorderRadius.circular(6),
                                      ),
                                      child: Text(
                                        isPublished ? 'Hoạt động' : s.status.name.toUpperCase(),
                                        style: TextStyle(
                                          fontSize: 9.5,
                                          fontWeight: FontWeight.bold,
                                          color: isPublished ? const Color(0xFF166534) : const Color(0xFF64748B),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          );
                        },
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 28),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildTimeRangeTab(String id, String label) {
    final bool isSelected = _timeRange == id;
    return Expanded(
      child: GestureDetector(
        onTap: () {
          if (_timeRange != id) {
            setState(() => _timeRange = id);
            _loadAnalyticsData();
          }
        },
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8),
          decoration: BoxDecoration(
            color: isSelected ? Colors.white : Colors.transparent,
            borderRadius: BorderRadius.circular(9),
            boxShadow: isSelected
                ? const [
                    BoxShadow(
                      color: Color(0x0D000000),
                      blurRadius: 4,
                      offset: Offset(0, 1),
                    ),
                  ]
                : null,
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
              color: isSelected
                  ? const Color(0xFF0F172A)
                  : const Color(0xFF64748B),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildMetricCard({
    required String label,
    required String value,
    required Color valueColor,
  }) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE2E8F0)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x05000000),
            blurRadius: 6,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 10.5,
              fontWeight: FontWeight.w700,
              color: Color(0xFF64748B),
              letterSpacing: 0.3,
            ),
          ),
          const SizedBox(height: 6),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              value,
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w800,
                color: valueColor,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

