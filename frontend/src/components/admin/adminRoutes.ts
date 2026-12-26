import { Activity, BarChart3, CloudLightning, LifeBuoy, Sparkles, Building2, FolderKanban, LayoutDashboard, Scale, ScrollText, Settings2, ShieldCheck, ShoppingBag, Star, TicketPercent, UserCheck, Users, Wallet, Waves, Zap } from 'lucide-react';

export const adminNavigation = [
  {
    id: 'overview', label: 'Điều hành', icon: LayoutDashboard, items: [
      { to: '/admin', label: 'Tổng quan', pageTitle: 'Dashboard', icon: LayoutDashboard },
      { to: '/admin/reports', label: 'Báo cáo chuyên sâu', pageTitle: 'Báo cáo phân tích hệ thống', icon: BarChart3 },
      { to: '/admin/copilot', label: 'Trợ lý DaNaBot', pageTitle: 'Trợ lý AI DaNaBot', icon: Sparkles },
    ]
  },
  {
    id: 'partners', label: 'Đối tác & trải nghiệm', icon: Building2, items: [
      { to: '/admin/role-applications', label: 'Duyệt vai trò', pageTitle: 'Danh sách đăng ký hợp tác', icon: UserCheck },
      { to: '/admin/vendor-approval', label: 'Phê duyệt đối tác', pageTitle: 'Phê duyệt đối tác', icon: Building2 },
      { to: '/admin/service-approval', label: 'Kiểm duyệt dịch vụ', pageTitle: 'Kiểm duyệt dịch vụ', icon: ShieldCheck },
      { to: '/admin/categories', label: 'Danh mục trải nghiệm', pageTitle: 'Danh mục trải nghiệm', icon: FolderKanban },
      { to: '/admin/reviews', label: 'Kiểm duyệt đánh giá', pageTitle: 'Kiểm duyệt đánh giá', icon: Star },
    ]
  },
  {
    id: 'transactions', label: 'Giao dịch & khách hàng', icon: ShoppingBag, items: [
      { to: '/admin/orders', label: 'Đơn hàng & thanh toán', pageTitle: 'Đơn hàng & thanh toán', icon: ShoppingBag },
      { to: '/admin/users', label: 'Người dùng & vai trò', pageTitle: 'Người dùng & vai trò', icon: Users },
      { to: '/admin/support-requests', label: 'Yêu cầu hỗ trợ', pageTitle: 'Yêu cầu hỗ trợ thủ công', icon: LifeBuoy },
      { to: '/admin/weather-alerts', label: 'Cảnh báo thời tiết', pageTitle: 'Cảnh báo thời tiết biển', icon: CloudLightning },
      { to: '/admin/promotions', label: 'Khuyến mãi', pageTitle: 'Khuyến mãi', icon: TicketPercent },
      { to: '/admin/flash-sales', label: 'Flash Sale', pageTitle: 'Quản lý Flash Sale', icon: Zap },
    ]
  },
  {
    id: 'finance', label: 'Tài chính & pháp lý', icon: Wallet, items: [
      { to: '/admin/payouts', label: 'Đối soát & quyết toán', pageTitle: 'Đối soát & quyết toán', icon: Wallet },
      { to: '/admin/disputes', label: 'Khiếu nại & tranh chấp', pageTitle: 'Khiếu nại & tranh chấp', icon: Scale },
    ]
  },
  {
    id: 'system', label: 'Hệ thống', icon: Settings2, items: [
      { to: '/admin/ai-monitor', label: 'Giám sát hệ thống AI', pageTitle: 'Giám sát hệ thống AI', icon: Activity },
      { to: '/admin/settings', label: 'Cấu hình hoa hồng', pageTitle: 'Cấu hình hoa hồng', icon: Settings2 },
      { to: '/admin/safety-rules', label: 'An toàn thời tiết', pageTitle: 'Cài đặt an toàn thời tiết', icon: Waves },
      { to: '/admin/logs', label: 'Nhật ký hệ thống', pageTitle: 'Nhật ký hệ thống', icon: ScrollText },
    ]
  },
];
export const adminPages = adminNavigation.flatMap(group => group.items.map(item => ({ ...item, group: group.label })));
