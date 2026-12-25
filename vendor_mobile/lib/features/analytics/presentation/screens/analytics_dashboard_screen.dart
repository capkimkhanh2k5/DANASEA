import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/data/vendor_store.dart';
import '../../../../core/data/vendor_repositories.dart';
import '../../../../core/models/vendor_models.dart';
import '../../../../core/widgets/toast_notification.dart';

class AnalyticsDashboardScreen extends StatefulWidget {
  const AnalyticsDashboardScreen({super.key});

  @override
  State<AnalyticsDashboardScreen> createState() =>
      _AnalyticsDashboardScreenState();
}

class _AnalyticsDashboardScreenState extends State<AnalyticsDashboardScreen> {
  final VendorStore _db = VendorStore.instance;
  final VendorDashboardRepository _dashboardRepo = VendorDashboardRepository();

  String _timeRange = '30d'; // '7d', '30d', '90d', '12m'
  VendorDashboardModel _metrics = const VendorDashboardModel();
  List<({String week, int revenue})> _trend = const [];
  bool _trendUnavailable = false;
  bool _isLoading = true;
  bool _isExporting = false;

  static const List<Color> _chartPalette = [
    Color(0xFF0284C7),
    Color(0xFF0EA5E9),
    Color(0xFF38BDF8),
    Color(0xFF7DD3FC),
  ];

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
        return (now.subtract(const Duration(days: 89)), now);
      case '12m':
        return (now.subtract(const Duration(days: 364)), now);
      case '30d':
      default:
        return (now.subtract(const Duration(days: 29)), now);
    }
  }

  Future<void> _loadAnalyticsData() async {
    final range = _timeRange;
    setState(() {
      _isLoading = true;
      _metrics = const VendorDashboardModel();
      _trend = const [];
    });
    final (from, to) = _resolveDateWindow();
    try {
      final results = await Future.wait<dynamic>([
        _dashboardRepo
            .getDashboardMetrics(from: from, to: to)
            .catchError((_) => const VendorDashboardModel()),
        VendorServiceRepository().getServices().catchError((_) => _db.services),
        VendorReportRepository().getRevenueReport(
          from: from, to: to,
          groupBy: range == '12m' ? 'quarter' : range == '30d' ? 'week' : 'day',
        ),
      ]);
      if (!mounted || range != _timeRange) return;
      final report = results[2] as Map<String, dynamic>;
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
        _metrics = results[0] as VendorDashboardModel;
        _isLoading = false;
      });
    } catch (_) {
      if (mounted && range == _timeRange) setState(() => _isLoading = false);
    }
  }

  Future<void> _exportCsvData() async {
    if (_isExporting) return;
    setState(() => _isExporting = true);
    try {
      final (from, to) = _resolveDateWindow();
      final csvText = await VendorReportRepository().exportReportCsv(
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
        ToastNotification.showSuccess(
          context,
          'Đã xuất file CSV thành công vào Thư mục Download',
        );
      } else {
        Clipboard.setData(ClipboardData(text: csvText));
        ToastNotification.showSuccess(
          context,
          'Đã sao chép nội dung CSV vào bộ nhớ tạm',
        );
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
                        Icons.file_download_done,
                        color: Color(0xFF059669),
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
                      ToastNotification.showSuccess(
                        context,
                        'Đã sao chép dữ liệu CSV vào bộ nhớ tạm',
                      );
                    },
                    icon: const Icon(Icons.copy, size: 16),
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
                      const Icon(Icons.check_circle, size: 16, color: Color(0xFF059669)),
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
      ToastNotification.showError(context, 'Lỗi xuất dữ liệu: $e');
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
                  : Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: const Color(0xFFF0FDFA),
                        shape: BoxShape.circle,
                        border: Border.all(color: const Color(0xFF99F6E4)),
                      ),
                      child: const Icon(
                        Icons.file_download_outlined,
                        size: 20,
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

              // 2. 4 Structured Metric Cards (2x2 Grid)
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
                    value: _isLoading ? '---' : revenueText,
                    valueColor: const Color(0xFF0F172A),
                  ),
                  _buildMetricCard(
                    label: 'LƯỢT ĐẶT VÉ HOÀN THÀNH',
                    value: _isLoading ? '---' : (_metrics.completedOrders?.toString() ?? '—'),
                    valueColor: const Color(0xFF0F172A),
                  ),
                  _buildMetricCard(
                    label: 'TỶ LỆ HỦY',
                    value: _isLoading
                        ? '---'
                        : cancellation == null ? '—' : '${cancellation.toStringAsFixed(0)}%',
                    valueColor: const Color(0xFF0284C7),
                  ),
                  _buildMetricCard(
                    label: 'TỶ LỆ HOÀN THÀNH',
                    value: _isLoading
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
                    if (services.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 12,
                        runSpacing: 6,
                        children: List.generate(
                          services.length > 4 ? 4 : services.length,
                          (idx) {
                            final srv = services[idx];
                            final color =
                                _chartPalette[idx % _chartPalette.length];
                            return Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Container(
                                  width: 8,
                                  height: 8,
                                  decoration: BoxDecoration(
                                    color: color,
                                    borderRadius: BorderRadius.circular(2),
                                  ),
                                ),
                                const SizedBox(width: 5),
                                ConstrainedBox(
                                  constraints: const BoxConstraints(
                                    maxWidth: 130,
                                  ),
                                  child: Text(
                                    srv.nameVi,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      fontSize: 11,
                                      color: Color(0xFF475569),
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                ),
                              ],
                            );
                          },
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    const Divider(height: 1, color: Color(0xFFF1F5F9)),
                    const SizedBox(height: 14),

                    if (_trendUnavailable)
                      const SizedBox(
                        height: 180,
                        child: Center(child: Text('Không tải được dữ liệu doanh thu theo kỳ.')),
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
                              size: 36,
                              color: Color(0xFFCBD5E1),
                            ),
                            SizedBox(height: 8),
                            Text(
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

