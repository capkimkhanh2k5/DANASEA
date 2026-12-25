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
  final List<DiscountRedemptionModel> redemptions = [];
  final List<ReviewModel> reviews = [];
  final List<SettlementModel> settlements = [];
  final List<PayoutRequestModel> payoutRequests = [];
  final List<DisputeModel> disputes = [];
  final List<ConversationModel> conversations = [];
  final Map<String, List<MessageModel>> messages = {};
  final List<NotificationModel> notifications = [];
  late WeatherCacheModel weatherCache;

  void resetStore() {
    categories.clear();
    vendorDocuments.clear();
    services.clear();
    serviceSafetyDocs.clear();
    slots.clear();
    subOrders.clear();
    refunds.clear();
    vouchers.clear();
    redemptions.clear();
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
      isEmailVerified: true,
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

  bool isSyncing = false;
  DateTime? lastSyncedAt;

  Future<void> syncWithApi() async {
    if (isSyncing) return;
    isSyncing = true;
    try {
      if (AuthSession.instance.isAuthenticated) {
        await Future.wait([
          VendorProfileRepository().getVendorProfile().catchError((_) => currentVendor),
          VendorServiceRepository().getCategories().catchError((_) => categories),
          VendorServiceRepository().getServices().catchError((_) => services),
          VendorOrderRepository().getSubOrders().catchError((_) => subOrders),
          VendorReviewRepository().getReviews().catchError((_) => reviews),
          VendorVoucherRepository().getVouchers().catchError((_) => vouchers),
          VendorSettlementRepository().getSettlements().catchError((_) => settlements),
          VendorSettlementRepository().getPayoutRequests().catchError((_) => payoutRequests),
          VendorDisputeRepository().getDisputes().catchError((_) => disputes),
          VendorChatRepository().getConversations().catchError((_) => conversations),
          VendorNotificationRepository().getNotifications().catchError((_) => notifications),
          VendorNotificationRepository().getWeatherInfo().catchError((_) => weatherCache),
        ]);
        lastSyncedAt = DateTime.now();
        notifyStoreChanged();
      }
    } finally {
      isSyncing = false;
    }
  }

  void notifyStoreChanged() {

    notifyListeners();
  }
}
