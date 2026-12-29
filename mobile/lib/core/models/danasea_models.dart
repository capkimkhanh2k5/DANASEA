// DanaSea Domain Models aligned directly with PostgreSQL Database Design
// Reference: E:\DANASEA_Database_Design.docx

// ==========================================
// 1. IAM & USERS
// ==========================================

enum UserRole { customer, vendor, admin }

class UserModel {
  final String id;
  final String email;
  final String? phone;
  final String fullName;
  final UserRole role;
  final String? avatarUrl;
  final bool isEmailVerified;
  final bool isLocked;
  final String locale; // 'vi' or 'en'
  final DateTime createdAt;

  const UserModel({
    required this.id,
    required this.email,
    this.phone,
    required this.fullName,
    this.role = UserRole.customer,
    this.avatarUrl,
    this.isEmailVerified = false,
    this.isLocked = false,
    this.locale = 'vi',
    required this.createdAt,
  });
}

// ==========================================
// 2. VENDORS & CATEGORIES
// ==========================================

enum VendorBadgeTier {
  none,
  verified,
  topRated,
}

enum VendorVerificationStatus { pending, approved, rejected }

class VendorModel {
  final String id;
  final String userId;
  final String businessName;
  final String? taxCode;
  final String? address;
  final String? bankAccountNumber;
  final String? bankName;
  final String? bankAccountHolder;
  final VendorVerificationStatus verificationStatus;
  final double ratingAvg;
  final int ratingCount;
  final VendorBadgeTier badgeTier;
  final String? avatarUrl;

  const VendorModel({
    required this.id,
    required this.userId,
    required this.businessName,
    this.taxCode,
    this.address,
    this.bankAccountNumber,
    this.bankName,
    this.bankAccountHolder,
    this.verificationStatus = VendorVerificationStatus.approved,
    this.ratingAvg = 0.0,
    this.ratingCount = 0,
    this.badgeTier = VendorBadgeTier.none,
    this.avatarUrl,
  });
}

class CategoryModel {
  final String id;
  final String name;
  final String nameEn;
  final String slug;
  final String? parentId;
  final String? iconUrl;
  final bool isActive;

  const CategoryModel({
    required this.id,
    required this.name,
    required this.nameEn,
    required this.slug,
    this.parentId,
    this.iconUrl,
    this.isActive = true,
  });
}

// ==========================================
// 3. SERVICES & SLOTS
// ==========================================

enum ServiceStatus { draft, pendingReview, published, rejected, paused }

class CatalogOption {
  final String id, name;
  final num? price;
  const CatalogOption({required this.id, required this.name, this.price});
}

class CatalogSlot {
  final String id, date, startTime, endTime;
  final String? slotCode;
  final String? optionId;
  final int? availableCapacity;
  final int? maxPaxPerPackage;
  final num? price;
  final String? pricingUnit;
  final bool bookable;
  int get guestsPerUnit => pricingUnit == 'PER_PACKAGE' && (maxPaxPerPackage ?? 0) > 0 ? maxPaxPerPackage! : 1;
  int unitsFor(int guests) => (guests + guestsPerUnit - 1) ~/ guestsPerUnit;
  const CatalogSlot({
    required this.id,
    this.slotCode,
    this.optionId,
    required this.date,
    required this.startTime,
    required this.endTime,
    this.availableCapacity,
    this.maxPaxPerPackage,
    this.price,
    this.pricingUnit,
    required this.bookable,
  });
}

class ServiceModel {
  final String id;
  final String? serviceCode;
  final String vendorId;
  final String vendorName;
  final VendorBadgeTier vendorBadge;
  final String categoryId;
  final String categoryName;
  final String name;
  final String? nameEn;
  final String slug;
  final String description;
  final int price; // base original price in VND
  final int basePrice;
  final int durationMinutes;
  final int capacityPerSlot;
  final String locationName;
  final String address;
  final double latitude;
  final double longitude;
  final ServiceStatus status;
  final String waiverContent;
  final bool? weatherSensitive;
  final double? minWindKmh;
  final double? maxWaveM;
  final double avgRating;
  final int ratingCount;
  final int viewCount;
  final List<String> imageUrls;
  final bool isFavorite;
  final String participantConditions,
      refundPolicy,
      cancellationPolicy,
      safetyRules;
  final bool? waiverRequired;
  final List<CatalogSlot> catalogSlots;
  final List<CatalogOption> options;
  final List<String> availableSlots;
  final List<FlashSaleModel> flashSales;
  final List<PublicVendorPromotionModel> vendorPromotions;

  const ServiceModel({
    required this.id,
    this.serviceCode,
    required this.vendorId,
    required this.vendorName,
    this.vendorBadge = VendorBadgeTier.none,
    required this.categoryId,
    required this.categoryName,
    required this.name,
    this.nameEn,
    required this.slug,
    required this.description,
    required this.price,
    int? basePrice,
    required this.durationMinutes,
    required this.capacityPerSlot,
    required this.locationName,
    required this.address,
    required this.latitude,
    required this.longitude,
    this.status = ServiceStatus.published,
    required this.waiverContent,
    this.weatherSensitive,
    this.minWindKmh,
    this.maxWaveM,
    this.avgRating = 0.0,
    this.ratingCount = 0,
    this.viewCount = 0,
    this.imageUrls = const [],
    this.isFavorite = false,
    this.participantConditions = '',
    this.refundPolicy = '',
    this.cancellationPolicy = '',
    this.safetyRules = '',
    this.waiverRequired,
    this.catalogSlots = const [],
    this.options = const [],
    this.availableSlots = const [],
    this.flashSales = const [],
    this.vendorPromotions = const [],
  }) : basePrice = basePrice ?? price;

  ServiceModel copyWith({
    bool? isFavorite,
    List<CatalogSlot>? catalogSlots,
    List<FlashSaleModel>? flashSales,
    List<PublicVendorPromotionModel>? vendorPromotions,
  }) {
    return ServiceModel(
      id: id,
      serviceCode: serviceCode,
      vendorId: vendorId,
      vendorName: vendorName,
      vendorBadge: vendorBadge,
      categoryId: categoryId,
      categoryName: categoryName,
      name: name,
      nameEn: nameEn,
      slug: slug,
      description: description,
      price: price,
      basePrice: basePrice,
      durationMinutes: durationMinutes,
      capacityPerSlot: capacityPerSlot,
      locationName: locationName,
      address: address,
      latitude: latitude,
      longitude: longitude,
      status: status,
      waiverContent: waiverContent,
      weatherSensitive: weatherSensitive,
      minWindKmh: minWindKmh,
      maxWaveM: maxWaveM,
      avgRating: avgRating,
      ratingCount: ratingCount,
      viewCount: viewCount,
      imageUrls: imageUrls,
      isFavorite: isFavorite ?? this.isFavorite,
      participantConditions: participantConditions,
      refundPolicy: refundPolicy,
      cancellationPolicy: cancellationPolicy,
      safetyRules: safetyRules,
      waiverRequired: waiverRequired,
      catalogSlots: catalogSlots ?? this.catalogSlots,
      options: options,
      availableSlots: availableSlots,
      flashSales: flashSales ?? this.flashSales,
      vendorPromotions: vendorPromotions ?? this.vendorPromotions,
    );
  }
}

enum SlotStatus { open, closed, blocked }

class ServiceSlotModel {
  final String id;
  final String? optionId;
  final String serviceId;
  final DateTime date;
  final String startTime; // "05:00"
  final String endTime; // "07:00"
  final int capacity;
  final int bookedCount;
  final SlotStatus status;

  final String? pricingUnit;
  final int? maxPaxPerPackage;
  bool get perPackage => pricingUnit == 'PER_PACKAGE';
  int get guestsPerUnit => perPackage && (maxPaxPerPackage ?? 0) > 0 ? maxPaxPerPackage! : 1;
  int unitsFor(int guests) => (guests + guestsPerUnit - 1) ~/ guestsPerUnit;

  const ServiceSlotModel({
    this.pricingUnit,
    this.maxPaxPerPackage,
    required this.id,
    this.optionId,
    required this.serviceId,
    required this.date,
    required this.startTime,
    required this.endTime,
    required this.capacity,
    this.bookedCount = 0,
    this.status = SlotStatus.open,
  });

  int get remainingSlots => capacity - bookedCount;
  bool get isAvailable => status == SlotStatus.open && remainingSlots > 0;
}

// ==========================================
// 4. ORDERS, SUB-ORDERS & PAYMENTS
// ==========================================

enum MasterOrderStatus {
  pendingPayment,
  paid,
  partiallyCompleted,
  completed,
  cancelled,
}

enum SubOrderStatus {
  pending,
  confirmed,
  rejected,
  completed,
  cancelled,
  refunded,
}

enum PaymentProvider { vnpay, momo, sepay, paypal, payos, zalopay }

enum PaymentStatus { pending, success, failed, refunded }

class MasterOrderModel {
  final String id; // Raw UUID
  final String? orderCode; // Server display code, e.g. "ORD-00010036"
  final String? bookingId;
  final String customerId;
  final MasterOrderStatus status;
  final int totalAmount;
  final int discountAmount;
  final String? discountCodeId;
  final String? discountCode;
  final DateTime createdAt;
  final DateTime? updatedAt;
  final DateTime? paymentDeadline;
  final String? contactName, contactPhone, contactEmail;
  final int? guestCount;
  bool get paymentOpen => status == MasterOrderStatus.pendingPayment &&
      paymentDeadline?.isAfter(DateTime.now()) == true;
  final List<SubOrderModel> subOrders;

  const MasterOrderModel({
    required this.id,
    this.orderCode,
    this.bookingId,
    required this.customerId,
    required this.status,
    required this.totalAmount,
    this.discountAmount = 0,
    this.discountCodeId,
    this.discountCode,
    required this.createdAt,
    this.updatedAt,
    this.paymentDeadline,
    this.contactName,
    this.contactPhone,
    this.contactEmail,
    this.guestCount,
    required this.subOrders,
  });

  MasterOrderModel withPaymentDeadline(DateTime deadline) => MasterOrderModel(
    id:id, orderCode:orderCode, bookingId:bookingId, customerId:customerId,
    status:status, totalAmount:totalAmount, discountAmount:discountAmount,
    discountCodeId:discountCodeId, discountCode:discountCode, createdAt:createdAt,
    updatedAt:updatedAt, paymentDeadline:deadline, contactName:contactName,
    contactPhone:contactPhone, contactEmail:contactEmail, guestCount:guestCount,
    subOrders:subOrders,
  );

  int get subtotalAmount =>
      subOrders.fold(0, (sum, item) => sum + item.subtotalAmount);
}

class SubOrderModel {
  final String id; // Raw UUID
  final String? subOrderCode; // Server display code, e.g. "SUB-00020015"
  final String masterOrderId;
  final String? masterOrderCode;
  final String vendorId;
  final String vendorName;
  final String serviceId;
  final String? serviceCode;
  final String serviceName;
  final String serviceImageUrl;
  final String locationName;
  final String slotId;
  final DateTime? slotDate;

  String get slotDateLabel {
    final date = slotDate;
    if (date == null) return 'Chưa có thông tin';
    return '${date.day.toString().padLeft(2, '0')}/'
        '${date.month.toString().padLeft(2, '0')}/${date.year}';
  }

  String get departureLabel =>
      slotDate == null ? slotTime : '$slotTime • $slotDateLabel';

  final String slotTime; // e.g. "05:00 - 07:00"
  final int quantity;
  final int unitPrice;
  final int subtotalAmount;
  final int discountAmount;
  final int finalAmount;
  final SubOrderStatus status;
  final String? rawStatus;
  final bool waiverRequired;
  final int? waiverVersion;
  final String? waiverContent;
  final String? waiverLanguage;
  final bool waiverFallbackUsed;
  final bool waiverAccepted;
  final DateTime? waiverAcceptedAt;
  final String? waiverAcceptedBy;
  final String? waiverAcceptedLanguage;
  final String? cancellationPolicyVersion;
  final String qrSecret; // UUID for verification
  final DateTime? checkedInAt;

  const SubOrderModel({
    required this.id,
    this.subOrderCode,
    required this.masterOrderId,
    this.masterOrderCode,
    required this.vendorId,
    required this.vendorName,
    required this.serviceId,
    this.serviceCode,
    required this.serviceName,
    required this.serviceImageUrl,
    required this.locationName,
    required this.slotId,
    required this.slotDate,
    required this.slotTime,
    required this.quantity,
    required this.unitPrice,
    required this.subtotalAmount,
    int? discountAmount,
    int? finalAmount,
    required this.status,
    this.rawStatus,
    this.waiverRequired = false,
    this.waiverVersion,
    this.waiverContent,
    this.waiverLanguage,
    this.waiverFallbackUsed = false,
    this.waiverAccepted = true,
    this.waiverAcceptedAt,
    this.waiverAcceptedBy,
    this.waiverAcceptedLanguage,
    this.cancellationPolicyVersion,
    required this.qrSecret,
    this.checkedInAt,
  }) : discountAmount = discountAmount ?? 0,
       finalAmount = finalAmount ?? subtotalAmount;
}

// ==========================================
// 5. REFUNDS & DISPUTES
// ==========================================

enum RefundReason { customerCancel, weather, dispute, compensation }

enum RefundStatus { pending, processed, failed }

class RefundModel {
  final String id;
  final String? refundCode;
  final String subOrderId;
  final String subOrderCode;
  final String? masterOrderId;
  final String serviceName;
  final int amount;
  final double? refundPercentage;
  final RefundReason reason;
  final String? rawReason;
  final RefundStatus status;
  final String originalPaymentMethod;
  final String? providerTransactionId;
  final String? providerRefundId;
  final String? lastError;
  final DateTime? processedAt;
  final DateTime createdAt;

  const RefundModel({
    required this.id,
    this.refundCode,
    required this.subOrderId,
    required this.subOrderCode,
    this.masterOrderId,
    required this.serviceName,
    required this.amount,
    required this.refundPercentage,
    required this.reason,
    this.rawReason,
    required this.status,
    required this.originalPaymentMethod,
    this.providerTransactionId,
    this.providerRefundId,
    this.lastError,
    this.processedAt,
    required this.createdAt,
  });
}

enum DisputeStatus { open, inReview, resolved, rejected }

class DisputeModel {
  final String id; // Raw UUID
  final String? disputeCode; // Server display code, e.g. "DISP-77777704"
  final String? orderId;
  final String subOrderId;
  final String subOrderCode;
  final String serviceName;
  final String vendorName;
  final String raisedBy;
  final String category;
  final String? rawReason;
  final String description;
  final DisputeStatus status;
  final String? rawStatus;
  final double? refundPercentage;
  final String? resolutionNote;
  final DateTime? resolvedAt;
  final DateTime createdAt;
  final List<String> attachmentUrls;
  final String? vendorResponse;
  final List<String> vendorEvidenceUrls;
  final DateTime? vendorRespondedAt;

  const DisputeModel({
    required this.id,
    this.disputeCode,
    this.orderId,
    required this.subOrderId,
    required this.subOrderCode,
    required this.serviceName,
    required this.vendorName,
    required this.raisedBy,
    required this.category,
    this.rawReason,
    required this.description,
    required this.status,
    this.rawStatus,
    this.refundPercentage,
    this.resolutionNote,
    this.resolvedAt,
    required this.createdAt,
    this.attachmentUrls = const [],
    this.vendorResponse,
    this.vendorEvidenceUrls = const [],
    this.vendorRespondedAt,
  });
}

// ==========================================
// 6. REVIEWS
// ==========================================

class ReviewModel {
  final String? serviceName;
  final String id;
  final String subOrderId;
  final String customerId;
  final String customerName;
  final String? customerAvatar;
  final String vendorId;
  final String serviceId;
  final int rating; // 1 to 5
  final String comment;
  final List<String> images;
  final String? vendorReply;
  final DateTime? vendorRepliedAt;
  final bool isFlagged;
  final bool isVisible;
  final String? flagReason;
  final String? moderationNote;
  final DateTime createdAt;
  final DateTime? updatedAt;

  const ReviewModel({
    this.serviceName,
    required this.id,
    required this.subOrderId,
    required this.customerId,
    required this.customerName,
    this.customerAvatar,
    required this.vendorId,
    required this.serviceId,
    required this.rating,
    required this.comment,
    this.images = const [],
    this.vendorReply,
    this.vendorRepliedAt,
    this.isFlagged = false,
    this.isVisible = true,
    this.flagReason,
    this.moderationNote,
    required this.createdAt,
    this.updatedAt,
  });
}

// ==========================================
// 7. NOTIFICATIONS, CONVERSATIONS & CHAT
// ==========================================

enum NotificationChannel { email, sms, telegram, inApp }

class NotificationModel {
  final String id;
  final String userId;
  final String type; // ORDER_CONFIRMED, WEATHER_ALERT, REFUND_STATUS, etc.
  final String title;
  final String body;
  final String? relatedEntityType; // 'order', 'refund', 'weather'
  final String? relatedEntityId;
  final bool isRead;
  final DateTime createdAt;

  const NotificationModel({
    required this.id,
    required this.userId,
    required this.type,
    required this.title,
    required this.body,
    this.relatedEntityType,
    this.relatedEntityId,
    this.isRead = false,
    required this.createdAt,
  });
}

class ConversationModel {
  final String id;
  final String customerId;
  final String vendorId;
  final String vendorName;
  final String? vendorAvatar;
  final String? masterOrderId;
  final String? serviceName;
  final String lastMessage;
  final DateTime lastMessageTime;
  final DateTime? createdAt;
  final int unreadCount;

  const ConversationModel({
    required this.id,
    required this.customerId,
    required this.vendorId,
    required this.vendorName,
    this.vendorAvatar,
    this.masterOrderId,
    this.serviceName,
    required this.lastMessage,
    required this.lastMessageTime,
    this.createdAt,
    this.unreadCount = 0,
  });
}

class ChatMessageModel {
  final String id;
  final String conversationId;
  final String senderId;
  final bool isMe;
  final String content;
  final String? attachmentUrl;
  final bool isRead;
  final DateTime createdAt;
  final int? sequence;

  const ChatMessageModel({
    required this.id,
    required this.conversationId,
    required this.senderId,
    required this.isMe,
    required this.content,
    this.attachmentUrl,
    this.isRead = true,
    required this.createdAt,
    this.sequence,
  });
}

enum AiRole { user, assistant, tool }

class AiMessageModel {
  final String id;
  final AiRole role;
  final String content;
  final ServiceModel? recommendedService;
  final List<dynamic> cards;
  final DateTime createdAt;

  const AiMessageModel({
    required this.id,
    required this.role,
    required this.content,
    this.recommendedService,
    this.cards = const [],
    required this.createdAt,
  });
}

class FlashSaleModel {
  final String flashSaleId;
  final String serviceId;
  final String? serviceOptionId;
  final String? optionName;
  final String serviceName;
  final String serviceImage;
  final double originalPrice;
  final double salePrice;
  final double actualDiscountAmount;
  final double actualDiscountPercent;
  final DateTime startsAt;
  final DateTime endsAt;
  final int remainingQuota;
  final int? maxPerUser;
  final int? userUsed;
  final int? userRemaining;

  bool get isUserLimitExhausted => userRemaining != null && userRemaining! <= 0;

  int get purchaseLimit {
    int limit = remainingQuota;
    if (maxPerUser != null && maxPerUser! < limit) limit = maxPerUser!;
    if (userRemaining != null && userRemaining! < limit) limit = userRemaining!;
    return limit < 0 ? 0 : limit;
  }
  final String availability;
  final String currency;

  const FlashSaleModel({
    required this.flashSaleId,
    required this.serviceId,
    this.serviceOptionId,
    this.optionName,
    required this.serviceName,
    required this.serviceImage,
    required this.originalPrice,
    required this.salePrice,
    required this.actualDiscountAmount,
    required this.actualDiscountPercent,
    required this.startsAt,
    required this.endsAt,
    required this.remainingQuota,
    this.maxPerUser,
    this.userUsed,
    this.userRemaining,
    required this.availability,
    required this.currency,
  });

  factory FlashSaleModel.fromJson(Map<String, dynamic> json) {
    return FlashSaleModel(
      flashSaleId: json['flashSaleId']?.toString() ?? '',
      serviceId: json['serviceId']?.toString() ?? '',
      serviceOptionId:
          (json['optionId'] ?? json['serviceOptionId'])?.toString(),
      optionName: json['optionName']?.toString(),
      serviceName: json['serviceName']?.toString() ?? '',
      serviceImage: json['serviceImage']?.toString() ?? '',
      originalPrice: (json['originalPrice'] as num?)?.toDouble() ?? 0.0,
      salePrice: (json['salePrice'] as num?)?.toDouble() ?? 0.0,
      actualDiscountAmount:
          (json['actualDiscountAmount'] as num?)?.toDouble() ?? 0.0,
      actualDiscountPercent:
          (json['actualDiscountPercent'] as num?)?.toDouble() ?? 0.0,
      startsAt:
          DateTime.tryParse(json['startsAt']?.toString() ?? '') ??
          DateTime.now(),
      endsAt:
          DateTime.tryParse(
            (json['endAt'] ?? json['endsAt'])?.toString() ?? '',
          ) ??
          DateTime.fromMillisecondsSinceEpoch(0),
      maxPerUser: (json['maxPerUser'] as num?)?.toInt(),
      userUsed: (json['userUsed'] as num?)?.toInt(),
      userRemaining: (json['userRemaining'] as num?)?.toInt(),
      remainingQuota: (json['remainingQuota'] as num?)?.toInt() ?? 0,
      availability: json['availability']?.toString() ?? 'AVAILABLE',
      currency: json['currency']?.toString() ?? 'VND',
    );
  }
}

class PublicVendorPromotionModel {
  final String code;
  final String discountType;
  final double discountValue;
  final double? minOrderAmount;
  final double? maxDiscountAmount;
  final String? serviceId;
  final DateTime? validTo;

  const PublicVendorPromotionModel({
    required this.code,
    required this.discountType,
    required this.discountValue,
    this.minOrderAmount,
    this.maxDiscountAmount,
    this.serviceId,
    this.validTo,
  });

  factory PublicVendorPromotionModel.fromJson(Map<String, dynamic> json) {
    return PublicVendorPromotionModel(
      code: json['code']?.toString() ?? '',
      discountType: json['discountType']?.toString() ?? 'FIXED',
      discountValue: (json['discountValue'] as num?)?.toDouble() ?? 0.0,
      minOrderAmount: (json['minOrderAmount'] as num?)?.toDouble(),
      maxDiscountAmount: (json['maxDiscountAmount'] as num?)?.toDouble(),
      serviceId: json['serviceId']?.toString(),
      validTo: DateTime.tryParse(json['validTo']?.toString() ?? ''),
    );
  }
}

class CustomerDiscountCode {
  final String id;
  final String code;
  final String? discountType;
  final num discountValue;
  final num minOrderAmount;
  final num maxDiscountAmount;
  final int? maxUses;
  final int usedCount;
  final DateTime? validFrom;
  final DateTime? validTo;
  final bool isActive;

  const CustomerDiscountCode({
    required this.id,
    required this.code,
    this.discountType,
    required this.discountValue,
    required this.minOrderAmount,
    required this.maxDiscountAmount,
    this.maxUses,
    this.usedCount = 0,
    this.validFrom,
    this.validTo,
    required this.isActive,
  });

  factory CustomerDiscountCode.fromJson(Map<String, dynamic> json) {
    return CustomerDiscountCode(
      id: json['id']?.toString() ?? '',
      code: json['code']?.toString() ?? '',
      discountType: json['discountType']?.toString(),
      discountValue: (json['discountValue'] as num?) ?? 0,
      minOrderAmount: (json['minOrderAmount'] as num?) ?? 0,
      maxDiscountAmount: (json['maxDiscountAmount'] as num?) ?? 0,
      maxUses: (json['maxUses'] as num?)?.toInt(),
      usedCount: (json['usedCount'] as num?)?.toInt() ?? 0,
      validFrom: DateTime.tryParse(json['validFrom']?.toString() ?? ''),
      validTo: DateTime.tryParse(json['validTo']?.toString() ?? ''),
      isActive: json['isActive'] != false,
    );
  }
}

class MarineBriefingItem {
  final String subOrderId;
  final String serviceTitle;
  final String meetingLocation;
  final String? departureDate;
  final String? departureTime;
  final String weatherSafetyStatus;
  final String marineConditionsSummary;
  final List<String> packingChecklist;
  final List<String> safetyGuidelines;

  const MarineBriefingItem({
    required this.subOrderId,
    required this.serviceTitle,
    required this.meetingLocation,
    this.departureDate,
    this.departureTime,
    required this.weatherSafetyStatus,
    required this.marineConditionsSummary,
    required this.packingChecklist,
    required this.safetyGuidelines,
  });

  factory MarineBriefingItem.fromJson(Map<String, dynamic> json) {
    final packingRaw = json['packingChecklist'];
    final packing = <String>[];
    if (packingRaw is List) {
      for (final p in packingRaw) {
        if (p is Map) {
          final name = (p['itemName'] ?? p['item'])?.toString().trim() ?? '';
          final tip = p['tip']?.toString().trim() ?? '';
          if (name.isNotEmpty) {
            packing.add(tip.isNotEmpty ? '$name ($tip)' : name);
          }
        } else if (p != null) {
          packing.add(p.toString());
        }
      }
    }
    final guideRaw = json['arrivalAndSafetyGuidelines'];
    final guides = <String>[];
    if (guideRaw is List) {
      for (final g in guideRaw) {
        if (g != null && g.toString().trim().isNotEmpty) {
          guides.add(g.toString().trim());
        }
      }
    }
    return MarineBriefingItem(
      subOrderId: json['subOrderId']?.toString() ?? '',
      serviceTitle: json['serviceTitle']?.toString() ?? '',
      meetingLocation: json['meetingLocation']?.toString() ?? '',
      departureDate: json['departureDate']?.toString(),
      departureTime: json['departureTime']?.toString(),
      weatherSafetyStatus: json['weatherSafetyStatus']?.toString() ?? 'UNKNOWN',
      marineConditionsSummary: json['marineConditionsSummary']?.toString() ?? '',
      packingChecklist: packing,
      safetyGuidelines: guides,
    );
  }
}

class MarineBriefingOverview {
  final String masterOrderId;
  final String orderCode;
  final int totalActivities;
  final List<MarineBriefingItem> activities;
  final DateTime generatedAt;

  const MarineBriefingOverview({
    required this.masterOrderId,
    required this.orderCode,
    required this.totalActivities,
    required this.activities,
    required this.generatedAt,
  });

  factory MarineBriefingOverview.fromJson(Map<String, dynamic> json) {
    final actRaw = json['activities'];
    final acts = <MarineBriefingItem>[];
    if (actRaw is List) {
      for (final a in actRaw) {
        if (a is Map<String, dynamic>) {
          acts.add(MarineBriefingItem.fromJson(a));
        }
      }
    }
    return MarineBriefingOverview(
      masterOrderId: json['masterOrderId']?.toString() ?? '',
      orderCode: json['orderCode']?.toString() ?? '',
      totalActivities: (json['totalActivities'] as num?)?.toInt() ?? acts.length,
      activities: acts,
      generatedAt: DateTime.tryParse(json['generatedAt']?.toString() ?? '') ?? DateTime.now(),
    );
  }
}


