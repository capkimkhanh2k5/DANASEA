import '../auth/auth_session.dart';
import 'vendor_repositories.dart';
// Centralized In-Memory Runtime Store for DANASEA Vendor App
// Implements ChangeNotifier so any updates to services, slots, sub-orders,
// reviews, vouchers, or settlements reactively update across all screens.

import 'package:flutter/foundation.dart';
import '../models/vendor_models.dart';

class VendorStore extends ChangeNotifier {
  static final VendorStore instance = VendorStore._internal();
  factory VendorStore() => instance;

  VendorStore._internal() {
    AuthSession.instance.accountVersion.addListener(resetStore);
    _initData();
  }

  late UserModel currentUser;
  late VendorModel currentVendor;
  final List<CategoryModel> categories = [];
  final List<VendorDocumentModel> vendorDocuments = [];
  final List<ServiceModel> services = [];
  final List<ServiceSafetyDocumentModel> serviceSafetyDocs = [];
  final List<ServiceSlotModel> slots = [];
  final List<SubOrderModel> subOrders = [];
  final List<RefundModel> refunds = [];
  final List<DiscountCodeModel> vouchers = [];
  final List<ReviewModel> reviews = [];
  final List<SettlementModel> settlements = [];
  final List<PayoutRequestModel> payoutRequests = [];
  final List<DisputeModel> disputes = [];
  final List<ConversationModel> conversations = [];
  final Map<String, List<MessageModel>> messages = {};
  final List<NotificationModel> notifications = [];
  late WeatherCacheModel weatherCache;

  int _revision = 0;
  int get revision => _revision;

  void resetStore() {
    _revision++;
    isSyncing = false;
    staleSources.clear();
    lastSyncedAt = null;
    voucherRevision++;
    categories.clear();
    vendorDocuments.clear();
    services.clear();
    serviceSafetyDocs.clear();
    slots.clear();
    subOrders.clear();
    refunds.clear();
    vouchers.clear();
    reviews.clear();
    settlements.clear();
    payoutRequests.clear();
    disputes.clear();
    conversations.clear();
    messages.clear();
    notifications.clear();
    _initData();
    notifyListeners();
  }

  void _initData() {
    final now = DateTime.now();
    currentUser = UserModel(
      id: '',
      email: '',
      phone: '',
      fullName: '',
      role: UserRole.vendor,
      isEmailVerified: false,
      isLocked: false,
      locale: 'vi',
      createdAt: now,
    );

    currentVendor = VendorModel.empty();

    weatherCache = WeatherCacheModel(
      id: '',
      locationKey: 'da-nang',
      windSpeedKmh: 0.0,
      waveHeightM: 0.0,
      precipitationMm: 0.0,
      fetchedAt: now,
      expiresAt: now,
    );
  }

  void saveService(ServiceModel service) {
    final index = services.indexWhere((s) => s.id == service.id || s.serviceId == service.serviceId);
    if (index != -1) {
      services[index] = service;
    } else {
      services.add(service);
    }
    notifyStoreChanged();
  }

  VendorModel get vendor => currentVendor;
  WeatherCacheModel get weather => weatherCache;

  final Set<String> staleSources = {};
  int voucherRevision = 0;

  void markRead(String source, {required bool failed}) {
    final changed = failed ? staleSources.add(source) : staleSources.remove(source);
    if (changed) notifyStoreChanged();
  }

  bool isSyncing = false;
  DateTime? lastSyncedAt;

  Future<void> syncWithApi() async {
    if (isSyncing) return;
    final started = revision;
    isSyncing = true;
    try {
      if (AuthSession.instance.isAuthenticated) {
        Future<void> read(String source, Future<dynamic> request) async {
          try {
            await request;
            if (started != revision) return;
            // Repositories with a cache report their own fallback state.
            if (const {'Danh mục', 'Thông báo', 'Thời tiết'}.contains(source)) {
              markRead(source, failed: false);
            }
          } catch (_) {
            if (started == revision) markRead(source, failed: true);
          }
        }
        await Future.wait([
          if (staleSources.contains('Giấy tờ'))
            read('Giấy tờ', VendorDocumentRepository().getVendorDocuments()),
          read('Hồ sơ', VendorProfileRepository().getVendorProfile()),
          read('Danh mục', VendorServiceRepository().getCategories()),
          read('Dịch vụ', VendorServiceRepository().getServices()),
          read('Đơn hàng', VendorOrderRepository().getSubOrders()),
          read('Đánh giá', VendorReviewRepository().getReviews()),
          read('Mã giảm giá', VendorVoucherRepository().getVouchers()),
          read('Đối soát', VendorSettlementRepository().getSettlements()),
          read('Yêu cầu chi', VendorSettlementRepository().getPayoutRequests()),
          read('Khiếu nại', VendorDisputeRepository().getDisputes()),
          read('Tin nhắn', VendorChatRepository().getConversations()),
          read('Thông báo', VendorNotificationRepository().getNotifications()),
          read('Thời tiết', VendorNotificationRepository().getWeatherInfo()),
        ]);
        if (started == revision && staleSources.isEmpty) lastSyncedAt = DateTime.now();
      }
    } finally {
      if (started == revision) {
        isSyncing = false;
        notifyStoreChanged();
      }
    }
  }

  void notifyStoreChanged() {

    notifyListeners();
  }
}
