import { computePreviousRange, diffDaysInclusive, enumerateIsoDates } from '../../../utils/analyticsDateRange';
import {
  aggregateCancellationReasons,
  type BookingMetric,
  type DashboardData,
  type DateRange,
  type HotServiceItem,
  type RecentOrder,
  type RevenueMetric,
  type TopServingVendorItem,
  type TopVendorItem,
} from './dashboardModel';
import {
  MOCK_ADMIN_MASTER_ORDERS,
  MOCK_ADMIN_REFUNDS,
  MOCK_ADMIN_SERVICES,
  MOCK_ADMIN_SUB_ORDERS,
  MOCK_ADMIN_VENDORS,
} from '../../../data/adminMockData';
import { formatDisplayCode } from '../../../utils/displayCode';

const DEMO_SERVICE_NAMES: Record<string, string> = {
  '088d874c-a61e-5b58-a7a9-497f32a56901': 'Mô tô nước – Danabeach',
  '3758c297-54ff-5887-89bd-62220227570b': 'Dù bay trên biển – Danabeach',
  '1dd26db5-f863-5b03-b562-ac46f43df9d2': 'Lớp học lướt sóng Mỹ Khê – DNOA',
  '57c22a43-22fd-57da-894c-257ade02450d': 'Lặn ngắm san hô Sơn Trà – Loca Travel',
  '4190046d-112a-5b93-beb2-bcc8b1cd16d4': 'Dù bay trên biển – Kajin Vina',
  '160e67fc-f236-5871-9971-5555cf855d02': 'Thuê ván SUP – Surf Shack',
  '4b79c4cd-a138-59ca-83c3-d396c1208ac4': 'Thuê ván lướt sóng – Surf Shack',
  'cd0c7a8d-b0b8-579a-968c-a1783174a0fc': 'Chèo SUP Mân Thái – Go N Chill',
  '6d4249fe-a82b-5537-a712-818b23c177d2': 'Kayak kết hợp trải nghiệm biển – DNOA',
  '2cdfabcf-13a2-550a-8f9e-283aad7053c9': 'Mô tô nước – Kajin Vina',
  '83ee83c5-c08b-5f6e-924e-db3ceaacd364': 'Phao chuối – Danabeach',
  '5943ecd7-6480-5b4a-b42b-43abc0988776': 'Học lướt sóng – Surf Shack',
  'd51355fc-bf7e-5366-b199-6272efe7f52b': 'Lặn ngắm san hô Bãi Nam – Loca Travel',
  'c4c56ae2-5f9b-555c-81f1-f0d4c8dd7c1b': 'Dù bay trên biển – DNOA',
  '88e06f4d-fbb7-5700-a45d-0f6ad1cb0d08': 'Câu cá biển bằng cano riêng – D2Tour',
  'bf8626cd-2271-59ab-9273-4fdd10eb451e': 'Thuê kayak đơn hoặc đôi – DNOA',
  'fd6fced2-812e-56ce-817f-80bb3d0841e9': 'Phao chuối – Kajin Vina',
  'srv-01': 'Lặn Bình Khí Khám Phá Rạn San Hô Mũi Nghê Sơn Trà',
  'srv-02': 'Bay Dù Lượn Trên Không Trung Biển Mỹ Khê',
  'srv-03': 'Thuê Mô Tô Nước Sea-Doo GTX 300 Chinh Phục Vịnh Đà Nẵng',
  'srv-04': 'Hoàng Hôn Du Thuyền Catamaran Thưởng Rượu Vang Sơn Trà',
};

function getVendorName(vendorId: string): string {
  const found = MOCK_ADMIN_VENDORS.find(v => v.id === vendorId);
  return found?.businessName || `Đối tác #${formatDisplayCode(vendorId, 'VEN')}`;
}

function getServiceName(serviceId: string): string {
  if (DEMO_SERVICE_NAMES[serviceId]) return DEMO_SERVICE_NAMES[serviceId];
  const found = MOCK_ADMIN_SERVICES.find(s => s.id === serviceId);
  return found?.name || `Trải nghiệm #${formatDisplayCode(serviceId, 'SRV')}`;
}

function computeHotServices(range: DateRange): HotServiceItem[] {
  const inRange = MOCK_ADMIN_SUB_ORDERS.filter(s => {
    const d = (s.createdAt || '').slice(0, 10);
    return d >= range.from && d <= range.to;
  });
  const source = inRange.length > 0 ? inRange : MOCK_ADMIN_SUB_ORDERS.slice(-40);
  const map = new Map<string, { serviceId: string; serviceName: string; vendorName?: string; bookingCount: number }>();
  for (const s of source) {
    const existing = map.get(s.serviceId) || {
      serviceId: s.serviceId,
      serviceName: getServiceName(s.serviceId),
      vendorName: getVendorName(s.vendorId),
      bookingCount: 0,
    };
    existing.bookingCount += 1;
    map.set(s.serviceId, existing);
  }
  const items = Array.from(map.values()).sort((a, b) => b.bookingCount - a.bookingCount || a.serviceName.localeCompare(b.serviceName)).slice(0, 5);
  const max = Math.max(1, ...items.map(i => i.bookingCount));
  return items.map(i => ({ ...i, sharePercent: Math.round((i.bookingCount / max) * 100) }));
}

function computeTopServingVendors(range: DateRange): TopServingVendorItem[] {
  const inRange = MOCK_ADMIN_SUB_ORDERS.filter(s => {
    const d = (s.createdAt || '').slice(0, 10);
    return d >= range.from && d <= range.to && ['CONFIRMED', 'COMPLETED', 'PAID'].includes(s.status);
  });
  const source = inRange.length > 0
    ? inRange
    : MOCK_ADMIN_SUB_ORDERS.filter(s => ['CONFIRMED', 'COMPLETED', 'PAID'].includes(s.status));
  const map = new Map<string, { vendorId: string; vendorName: string; completedOrders: number; totalOrders: number; revenue: number }>();
  for (const s of source) {
    const existing = map.get(s.vendorId) || {
      vendorId: s.vendorId,
      vendorName: getVendorName(s.vendorId),
      completedOrders: 0,
      totalOrders: 0,
      revenue: 0,
    };
    existing.completedOrders += 1;
    existing.totalOrders += 1;
    existing.revenue += s.subtotalAmount;
    map.set(s.vendorId, existing);
  }
  const items = Array.from(map.values()).sort((a, b) => b.completedOrders - a.completedOrders || b.revenue - a.revenue).slice(0, 5);
  const max = Math.max(1, ...items.map(i => i.completedOrders));
  return items.map(i => ({ ...i, sharePercent: Math.round((i.completedOrders / max) * 100) }));
}

function computeTopVendors(range: DateRange): TopVendorItem[] {
  const inRange = MOCK_ADMIN_SUB_ORDERS.filter(s => {
    const d = (s.createdAt || '').slice(0, 10);
    return d >= range.from && d <= range.to;
  });
  const source = inRange.length > 0 ? inRange : MOCK_ADMIN_SUB_ORDERS;
  const map = new Map<string, {
    vendorId: string;
    vendorName: string;
    badgeTier?: 'NONE' | 'VERIFIED' | 'TOP_RATED';
    revenue: number;
    completedOrders: number;
    totalOrders: number;
    cancelledOrders: number;
  }>();

  for (const s of source) {
    const mockVendor = MOCK_ADMIN_VENDORS.find(v => v.id === s.vendorId);
    const existing = map.get(s.vendorId) || {
      vendorId: s.vendorId,
      vendorName: getVendorName(s.vendorId),
      badgeTier: mockVendor?.badgeTier,
      revenue: 0,
      completedOrders: 0,
      totalOrders: 0,
      cancelledOrders: 0,
    };
    existing.totalOrders += 1;
    if (['CONFIRMED', 'COMPLETED', 'PAID'].includes(s.status)) {
      existing.revenue += s.subtotalAmount;
      existing.completedOrders += 1;
    } else if (s.status === 'CANCELLED') {
      existing.cancelledOrders += 1;
    }
    map.set(s.vendorId, existing);
  }

  const active = Array.from(map.values())
    .filter(v => v.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue || b.completedOrders - a.completedOrders);

  const totalRevenue = active.reduce((sum, item) => sum + item.revenue, 0);
  const demoOccupancy = [88.5, 79.2, 96.4, 71.0, 64.5];
  const demoRating = [4.9, 4.7, 4.6, 4.5, 4.4];

  return active.slice(0, 5).map((item, idx) => {
    const cancelRate = item.totalOrders > 0
      ? Math.round((item.cancelledOrders / item.totalOrders) * 1000) / 10
      : 0;
    return {
      vendorId: item.vendorId,
      vendorName: item.vendorName,
      badgeTier: item.badgeTier,
      revenue: item.revenue,
      completedOrders: item.completedOrders,
      totalOrders: item.totalOrders,
      cancelledOrders: item.cancelledOrders,
      sharePercent: totalRevenue > 0 ? Math.round((item.revenue / totalRevenue) * 1000) / 10 : 0,
      slotOccupancyRate: demoOccupancy[idx % demoOccupancy.length],
      cancellationRate: cancelRate,
      rating: demoRating[idx % demoRating.length],
      netPayout: Math.round(item.revenue * 0.9),
    };
  });
}

function buildDemoSeriesForRange(range: DateRange): {
  bookings: BookingMetric[];
  revenue: RevenueMetric[];
} {
  const dates = enumerateIsoDates(range);
  const exactMatches = dates.some(d =>
    MOCK_ADMIN_MASTER_ORDERS.some(o => (o.createdAt || '').slice(0, 10) === d),
  );

  // Fixture dates are 2026-10-02..2026-10-31; project onto modern calendar ranges when needed
  const fixtureDates = Array.from(
    new Set(MOCK_ADMIN_MASTER_ORDERS.map(o => (o.createdAt || '').slice(0, 10)).filter(Boolean)),
  ).sort();

  const bookings: BookingMetric[] = [];
  const revenue: RevenueMetric[] = [];

  dates.forEach((periodKey, index) => {
    const mappedFixtureDate = exactMatches
      ? periodKey
      : fixtureDates[(fixtureDates.length - ((dates.length - index) % fixtureDates.length)) % fixtureDates.length];

    const ordersToday = MOCK_ADMIN_MASTER_ORDERS.filter(o => (o.createdAt || '').slice(0, 10) === mappedFixtureDate);
    const completedToday = ordersToday.filter(o => o.status === 'COMPLETED');
    const cancelledToday = ordersToday.filter(o => o.status === 'CANCELLED');
    const inProgressOrders = Math.max(0, ordersToday.length - completedToday.length - cancelledToday.length);
    const collectedCash = completedToday.reduce((sum, o) => sum + o.totalAmount, 0);
    const gmv = ordersToday.filter(o => o.status !== 'CANCELLED').reduce((sum, o) => sum + o.totalAmount, 0);
    const refundsToday = MOCK_ADMIN_REFUNDS.filter(r => (r.createdAt || '').slice(0, 10) === mappedFixtureDate)
      .reduce((sum, r) => sum + r.amount, 0);

    const cancelCount = cancelledToday.length;
    const weatherCount = Math.ceil(cancelCount * 0.5);
    const customerCount = Math.floor((cancelCount - weatherCount) * 0.6);
    const vendorCount = Math.max(0, cancelCount - weatherCount - customerCount);
    const breakdown: Record<string, number> = {};
    if (weatherCount > 0) breakdown.WEATHER = weatherCount;
    if (customerCount > 0) breakdown.CUSTOMER_CANCEL = customerCount;
    if (vendorCount > 0) breakdown.VENDOR_FAULT = vendorCount;

    bookings.push({
      periodKey,
      totalOrders: ordersToday.length,
      completedOrders: completedToday.length,
      cancelledOrders: cancelCount,
      inProgressOrders,
      cancellationReasonBreakdown: breakdown,
      unknownCancellationCount: 0,
    });

    revenue.push({
      periodKey,
      collectedCash,
      gmv,
      platformCommission: Math.round(collectedCash * 0.1),
      refunds: refundsToday,
    });
  });

  return { bookings, revenue };
}

export function createDashboardDemo(range: DateRange): DashboardData {
  const { bookings, revenue } = buildDemoSeriesForRange(range);
  const prevRange = diffDaysInclusive(range.from, range.to) > 0 ? computePreviousRange(range) : null;
  const previousRevenue = prevRange
    ? buildDemoSeriesForRange(prevRange).revenue.map((item, idx) => ({
        ...item,
        gmv: Math.round(Number(item.gmv) * (0.86 + (idx % 3) * 0.04)),
        collectedCash: Math.round(Number(item.collectedCash) * (0.86 + (idx % 3) * 0.04)),
        platformCommission: Math.round(Number(item.platformCommission) * (0.86 + (idx % 3) * 0.04)),
        refunds: Math.round(Number(item.refunds) * 1.15),
      }))
    : null;

  const recentOrders: RecentOrder[] = MOCK_ADMIN_MASTER_ORDERS.slice(-5).reverse().map(o => ({
    id: o.id,
    status: o.status,
    paymentStatus: o.paymentStatus || 'PAID',
    totalAmount: o.totalAmount,
    createdAt: o.createdAt || '',
  }));

  const vendorBadgeDistribution = {
    TOP_RATED: MOCK_ADMIN_VENDORS.filter(v => v.badgeTier === 'TOP_RATED').length,
    VERIFIED: MOCK_ADMIN_VENDORS.filter(v => v.badgeTier === 'VERIFIED').length,
    NONE: MOCK_ADMIN_VENDORS.filter(v => v.badgeTier === 'NONE').length,
  };

  const totalCollectedCash = revenue.reduce((s, r) => s + Number(r.collectedCash), 0);
  const totalRefunds = revenue.reduce((s, r) => s + Number(r.refunds), 0);
  const inProgressOrders = bookings.reduce((s, b) => s + Number(b.inProgressOrders ?? 0), 0);

  const allAlerts = [
    {
      vendorId: 'baea9605-392b-5003-93f1-60f2c0582f65',
      businessName: 'Công ty TNHH Kajin Vina',
      issueType: 'HIGH_CANCELLATION',
      severity: 'CRITICAL',
      message: 'Tỷ lệ hủy đơn 28,4% vượt ngưỡng an toàn 20% trong kỳ.',
      metricValue: 28.4,
    },
    {
      vendorId: '631db4cf-1ec4-5b06-8f98-56abcf3406d0',
      businessName: 'Da Nang Outdoor Adventures',
      issueType: 'OVERLOADED',
      severity: 'WARNING',
      message: 'Công suất slot đạt 96,4% (≥ 95%), cần điều phối thêm lịch chạy.',
      metricValue: 96.4,
    },
    {
      vendorId: '128672c5-94e7-5560-896c-158794913b8c',
      businessName: 'Công ty Cổ phần D BLUE',
      issueType: 'BADGE_AT_RISK',
      severity: 'WARNING',
      message: "Đối tác TOP_RATED 'Công ty Cổ phần D BLUE' có nguy cơ rớt hạng (điểm TB: 4.60/5.0)",
      metricValue: 4.6,
    },
  ];

  return {
    bookings,
    revenue,
    previousRevenue,
    cancellationReasons: aggregateCancellationReasons(bookings),
    operations: { roleApplications: 1, vendors: 1, services: 2, settlements: 2, disputes: 1, refunds: 2 },
    hotServices: computeHotServices(range),
    topVendors: computeTopVendors(range),
    topServingVendors: computeTopServingVendors(range),
    vendorBadgeDistribution,
    badgeRiskAlerts: allAlerts.filter(a => a.issueType === 'BADGE_AT_RISK'),
    allAlerts,
    adminTotals: {
      collectedCash: totalCollectedCash,
      totalRefunds,
      inProgressOrders,
      activeVendors: MOCK_ADMIN_VENDORS.length,
      activeServices: MOCK_ADMIN_SERVICES.length,
      pendingRefunds: 2,
    },
    paymentTelemetry: {
      providerBreakdown: [
        {
          provider: 'VNPAY',
          count: 42,
          amount: Math.round(totalCollectedCash * 0.62),
          sharePercent: 62,
        },
        {
          provider: 'PAYPAL',
          count: 16,
          amount: Math.round(totalCollectedCash * 0.24),
          sharePercent: 24,
        },
        {
          provider: 'MOMO',
          count: 9,
          amount: Math.max(0, totalCollectedCash - Math.round(totalCollectedCash * 0.62) - Math.round(totalCollectedCash * 0.24)),
          sharePercent: 14,
        },
      ],
      totalAttempts: 70,
      failedCount: 3,
      failureRate: 4.3,
      expiredHoldCount: 5,
      pendingRiskCasesCount: 3,
    },
    flashSaleSummary: {
      activeCount: 2,
      draftCount: 1,
      activeQuota: 200,
      consumedQuantity: 142,
      reservedQuantity: 14,
      activeBudget: 10_000_000,
      consumedBudget: 7_100_000,
      sellThroughRate: 71,
      budgetUtilizationRate: 71,
    },
    recentOrders,
    errors: [],
  };
}
