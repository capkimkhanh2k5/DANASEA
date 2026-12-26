import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/data/vendor_repository_interfaces.dart';
import 'package:vendor_mobile/core/models/vendor_models.dart';
import 'package:vendor_mobile/features/analytics/presentation/screens/analytics_dashboard_screen.dart';

class _Data extends Fake
    implements
        IVendorDashboardRepository,
        IVendorReportRepository,
        IVendorServiceRepository {
  _Data(this.failReport);
  final bool failReport;
  @override
  Future<List<ServiceModel>> getServices() async => [];
  @override
  Future<VendorDashboardModel> getDashboardMetrics({
    DateTime? from,
    DateTime? to,
  }) async {
    if (!failReport) throw Exception('metrics');
    return const VendorDashboardModel(completedOrders: 421);
  }

  @override
  Future<Map<String, dynamic>> getRevenueReport({
    required DateTime from,
    required DateTime to,
    String groupBy = 'day',
  }) async {
    if (failReport) throw Exception('trend');
    return {
      'items': [
        {'periodKey': '2026-12-01', 'gmv': 3500000},
      ],
    };
  }
}

void main() {
  for (final failReport in [true, false]) {
    testWidgets(
      'analytics retains successful data when ${failReport ? "report" : "metrics"} fails',
      (tester) async {
        final data = _Data(failReport);
        await tester.pumpWidget(
          MaterialApp(
            home: AnalyticsDashboardScreen(
              dashboard: data,
              reports: data,
              services: data,
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text(failReport ? '421' : '3.5M'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  }
}
