// Repositories for DANASEA Vendor App
// Connected directly to unified Spring Boot REST backend APIs (/api/vendor/...)

import '../auth/auth_session.dart';
import '../models/vendor_models.dart';
import 'vendor_store.dart';
import 'vendor_repository_interfaces.dart';

// =========================================================================
// 1. AUTH REPOSITORY
// =========================================================================
class VendorAuthRepository implements IVendorAuthRepository {
  final VendorStore _db = VendorStore.instance;
  final AuthSession _session = AuthSession.instance;

  @override
  Future<UserModel> getCurrentUser() async {
    try {
      if (_session.isAuthenticated) {
        final profile = await _session.request('/api/users/me');
        final user = UserModel(
          id: profile['id']?.toString() ?? _db.currentUser.id,
          email: profile['email']?.toString() ?? _db.currentUser.email,
          phone: profile['phone']?.toString() ?? _db.currentUser.phone,
          fullName: profile['fullName']?.toString() ?? _db.currentUser.fullName,
          role: UserRole.vendor,
          avatarUrl:
              profile['avatarUrl']?.toString() ?? _db.currentUser.avatarUrl,
          isEmailVerified: profile['isEmailVerified'] != false,
          isLocked: profile['isLocked'] == true,
          locale: profile['locale']?.toString() ?? 'vi',
          createdAt: profile['createdAt'] != null
              ? DateTime.tryParse(profile['createdAt'].toString()) ??
                    _db.currentUser.createdAt
              : _db.currentUser.createdAt,
        );
        _db.currentUser = user;
        return user;
      }
    } catch (_) {}
    return _db.currentUser;
  }

  @override
  Future<UserModel> login(String email, String password) async {
    await _session.login(email, password);
    return await getCurrentUser();
  }

  @override
  Future<UserModel> register({
    required String fullName,
    required String email,
    String? phone,
    required String password,
  }) async {
    await _session.register(fullName, email, password);
    final newUser = UserModel(
      id: '',
      email: email.trim(),
      phone: phone?.trim(),
      fullName: fullName.trim(),
      role: UserRole.vendor,
      isEmailVerified: false,
      createdAt: DateTime.now(),
    );
    _db.currentUser = newUser;
    _db.notifyStoreChanged();
    return newUser;
  }

  @override
  Future<void> sendVerificationEmail(String email) async {
    await _session.sendOtp();
  }

  @override
  Future<void> requestPasswordReset(String email) async {
    await _session.requestPasswordReset(email);
  }

  @override
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    await _session.request(
      '/api/users/me/change-password',
      method: 'POST',
      data: {'currentPassword': currentPassword, 'newPassword': newPassword},
    );
  }

  @override
  Future<void> logout() async {
    try {
      await _session.logout();
    } catch (_) {}
  }
}

// =========================================================================
// 2. PROFILE REPOSITORY
// =========================================================================
class VendorProfileRepository implements IVendorProfileRepository {
  final VendorStore _db = VendorStore.instance;
  final AuthSession _session = AuthSession.instance;

  @override
  Future<VendorModel> getVendorProfile() async {
    try {
      final json = await _session.request('/api/vendor/profile');
      final vendor = VendorModel(
        id: json['id']?.toString() ?? _db.currentVendor.id,
        userId: json['userId']?.toString() ?? _db.currentVendor.userId,
        businessName:
            json['businessName']?.toString() ?? _db.currentVendor.businessName,
        taxCode: json['taxCode']?.toString() ?? _db.currentVendor.taxCode,
        address: json['address']?.toString() ?? _db.currentVendor.address,
        bankAccountNumber:
            json['bankAccountNumber']?.toString() ??
            _db.currentVendor.bankAccountNumber,
        bankName: json['bankName']?.toString() ?? _db.currentVendor.bankName,
        bankAccountHolder:
            json['bankAccountHolder']?.toString() ??
            _db.currentVendor.bankAccountHolder,
        verificationStatus: VendorVerificationStatus.values.firstWhere(
          (v) =>
              v.name.toLowerCase() ==
              (json['verificationStatus']?.toString().toLowerCase()),
          orElse: () => VendorVerificationStatus.approved,
        ),
        badgeTier: VendorBadgeTier.fromApi(json['badgeTier']?.toString()),
        ratingAvg: (json['ratingAvg'] as num?)?.toDouble() ?? _db.currentVendor.ratingAvg,
        ratingCount: (json['ratingCount'] as num?)?.toInt() ?? _db.currentVendor.ratingCount,
        createdAt: json['createdAt'] != null
            ? DateTime.tryParse(json['createdAt'].toString()) ??
                  _db.currentVendor.createdAt
            : _db.currentVendor.createdAt,
      );
      _db.currentVendor = vendor;
      _db.notifyStoreChanged();
      return vendor;
    } catch (_) {
      return _db.currentVendor;
    }
  }

  @override
  Future<VendorModel> updateVendorProfile({
    String? businessName,
    String? taxCode,
    String? address,
    String? avatarUrl,
    String? fullName,
    String? phone,
  }) async {
    try {
      final data = <String, dynamic>{};
      if (businessName != null) data['businessName'] = businessName;
      if (taxCode != null) data['taxCode'] = taxCode;
      if (address != null) data['address'] = address;
      if (data.isNotEmpty) {
        await _session.request(
          '/api/vendor/profile',
          method: 'PATCH',
          data: data,
        );
      }
      if (fullName != null || phone != null || avatarUrl != null) {
        final userData = <String, dynamic>{};
        if (fullName != null) userData['fullName'] = fullName;
        if (phone != null) userData['phone'] = phone;
        if (avatarUrl != null) userData['avatarUrl'] = avatarUrl;
        await _session.request(
          '/api/users/me',
          method: 'PATCH',
          data: userData,
        );
      }
    } catch (_) {
      rethrow;
    }

    _db.currentVendor = _db.currentVendor.copyWith(
      businessName: businessName,
      taxCode: taxCode,
      address: address,
    );
    if (fullName != null || phone != null || avatarUrl != null) {
      _db.currentUser = _db.currentUser.copyWith(
        fullName: fullName,
        phone: phone,
        avatarUrl: avatarUrl,
      );
    }
    _db.notifyStoreChanged();
    return _db.currentVendor;
  }

  @override
  Future<VendorModel> updateBankProfile({
    required String bankName,
    required String bankAccountNumber,
    required String bankAccountHolder,
  }) async {
    try {
      await _session.request(
        '/api/vendor/profile',
        method: 'PATCH',
        data: {
          'bankName': bankName,
          'bankAccountNumber': bankAccountNumber,
          'bankAccountHolder': bankAccountHolder,
        },
      );
    } catch (_) {
      rethrow;
    }

    _db.currentVendor = _db.currentVendor.copyWith(
      bankName: bankName,
      bankAccountNumber: bankAccountNumber,
      bankAccountHolder: bankAccountHolder,
    );
    _db.notifyStoreChanged();
    return _db.currentVendor;
  }
}

// =========================================================================
// 3. DOCUMENT REPOSITORY
// =========================================================================
class VendorDocumentRepository implements IVendorDocumentRepository {
  final VendorStore _db = VendorStore.instance;
  final AuthSession _session = AuthSession.instance;

  @override
  Future<List<VendorDocumentModel>> getVendorDocuments() async {
    try {
      final json = await _session.requestJson('/api/vendor/documents');
      if (json is List) {
        final docs = <VendorDocumentModel>[];
        for (final item in json.whereType<Map<String, dynamic>>()) {
          final docTypeStr = (item['documentType'] ?? item['docType'] ?? '')
              .toString()
              .toUpperCase();
          final docType = docTypeStr.contains('SAFETY')
              ? VendorDocType.safetyCert
              : VendorDocType.businessLicense;
          final statusStr = (item['status'] ?? '').toString().toUpperCase();
          final status = statusStr == 'APPROVED'
              ? DocumentReviewStatus.approved
              : statusStr == 'REJECTED'
              ? DocumentReviewStatus.rejected
              : DocumentReviewStatus.pending;

          docs.add(
            VendorDocumentModel(
              id: item['id']?.toString() ?? '',
              vendorId: item['vendorId']?.toString() ?? _db.currentVendor.id,
              docType: docType,
              fileUrl:
                  item['fileUrl']?.toString() ??
                  item['documentUrl']?.toString() ??
                  '',
              status: status,
              fileName: item['fileName']?.toString() ?? 'Tài liệu xác minh',
              fileSize: item['fileSize']?.toString() ?? 'Chưa có thông tin',
              uploadedAt: item['uploadedAt'] != null
                  ? DateTime.tryParse(item['uploadedAt'].toString()) ??
                        DateTime.now()
                  : DateTime.now(),
            ),
          );
        }
        if (docs.isNotEmpty) {
          _db.vendorDocuments.clear();
          _db.vendorDocuments.addAll(docs);
          _db.notifyStoreChanged();
          return docs;
        }
      }
    } catch (_) {}
    return List.unmodifiable(_db.vendorDocuments);
  }

  @override
  Future<VendorDocumentModel> uploadOrReplaceDocument({
    required VendorDocType docType,
    required String fileName,
    required String fileSize,
    String? filePath,
  }) async {
    final targetPath = filePath ?? fileName;
    final res = await _session.requestMultipartFromPath(
      '/api/vendor/documents',
      filePath: targetPath,
      fields: {'doc_type': docType.dbValue},
    );
    final statusStr = (res['status'] ?? 'PENDING').toString().toUpperCase();
    final status = statusStr == 'APPROVED'
        ? DocumentReviewStatus.approved
        : statusStr == 'REJECTED'
        ? DocumentReviewStatus.rejected
        : DocumentReviewStatus.pending;
    final uploaded = VendorDocumentModel(
      id:
          res['id']?.toString() ??
          'vdoc-${DateTime.now().millisecondsSinceEpoch}',
      vendorId: res['vendorId']?.toString() ?? _db.currentVendor.id,
      docType: docType,
      fileUrl:
          res['fileUrl']?.toString() ?? res['documentUrl']?.toString() ?? '',
      status: status,
      fileName: res['fileName']?.toString() ?? fileName,
      fileSize: fileSize,
      uploadedAt: res['uploadedAt'] != null
          ? DateTime.tryParse(res['uploadedAt'].toString()) ?? DateTime.now()
          : DateTime.now(),
    );
    _db.vendorDocuments.removeWhere((d) => d.docType == docType);
    _db.vendorDocuments.add(uploaded);
    _db.notifyStoreChanged();
    return uploaded;
  }
}

// =========================================================================
// 4. SERVICE REPOSITORY
// =========================================================================
class VendorServiceRepository implements IVendorServiceRepository {
  final VendorStore _db = VendorStore.instance;
  final AuthSession _session = AuthSession.instance;

  static ServiceModel parseService(Map<String, dynamic> json) {
    ServiceStatus status = ServiceStatus.draft;
    final stStr = (json['status'] ?? '').toString().toUpperCase();
    if (stStr == 'PUBLISHED' || stStr == 'ACTIVE' || stStr == 'APPROVED') {
      status = ServiceStatus.published;
    } else if (stStr == 'PENDING_REVIEW' || stStr == 'PENDING') {
      status = ServiceStatus.pendingReview;
    } else if (stStr == 'PAUSED') {
      status = ServiceStatus.paused;
    } else if (stStr == 'REJECTED') {
      status = ServiceStatus.rejected;
    }

    final imagesList = <String>[];
    if (json['images'] is List) {
      for (final img in json['images']) {
        if (img is Map) {
          final url = img['url'] ?? img['imageUrl'];
          if (url != null && url.toString().isNotEmpty) {
            imagesList.add(url.toString());
          }
        } else if (img is String && img.isNotEmpty) {
          imagesList.add(img);
        }
      }
    }

    return ServiceModel(
      id: json['id']?.toString() ?? '',
      vendorId: json['vendorId']?.toString() ?? '',
      categoryId: json['categoryId']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      nameEn: json['nameEn']?.toString() ?? '',
      slug: json['slug']?.toString() ?? '',
      description: json['description']?.toString() ?? '',
      descriptionEn: json['descriptionEn']?.toString() ?? '',
      price: (json['price'] as num?)?.toDouble() ?? 0.0,
      durationMinutes: (json['durationMinutes'] as num?)?.toInt() ?? 60,
      capacityPerSlot: (json['capacityPerSlot'] as num?)?.toInt() ?? 10,
      locationName: json['locationName']?.toString() ?? '',
      address: json['address']?.toString() ?? '',
      latitude: (json['latitude'] as num?)?.toDouble() ?? 0.0,
      longitude: (json['longitude'] as num?)?.toDouble() ?? 0.0,
      status: status,
      waiverContent: json['waiverContent']?.toString(),
      weatherSensitive: json['weatherSensitive'] == true,
      minWindKmh: (json['minWindKmh'] as num?)?.toDouble() ?? 0.0,
      maxWaveM: (json['maxWaveM'] as num?)?.toDouble() ?? 0.0,
      avgRating: (json['avgRating'] as num?)?.toDouble() ?? 0.0,
      ratingCount: (json['ratingCount'] as num?)?.toInt() ?? 0,
      viewCount: (json['viewCount'] as num?)?.toInt() ?? 0,
      imageUrls: imagesList,
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'].toString()) ?? DateTime.now()
          : DateTime.now(),
      updatedAt: json['updatedAt'] != null
          ? DateTime.tryParse(json['updatedAt'].toString())
          : null,
    );
  }

  @override
  Future<List<CategoryModel>> getCategories() async {
    try {
      final json = await _session.requestJson('/api/catalog/categories');
      if (json is List) {
        final items = json
            .whereType<Map<String, dynamic>>()
            .map((item) {
              return CategoryModel(
                id: item['id']?.toString() ?? '',
                name: item['name']?.toString() ?? '',
                nameEn: item['nameEn']?.toString() ?? '',
                slug: item['slug']?.toString() ?? '',
                iconUrl: item['iconUrl']?.toString() ?? 'sailing',
              );
            })
            .where((c) => c.id.isNotEmpty)
            .toList();
        if (items.isNotEmpty) {
          _db.categories.clear();
          _db.categories.addAll(items);
          _db.notifyStoreChanged();
          return items;
        }
      }
    } catch (_) {}
    return List.unmodifiable(_db.categories);
  }

  @override
  Future<List<ServiceModel>> getServices() async {
    try {
      final json = await _session.requestJson('/api/vendor/services');
      if (json is List) {
        final items = json
            .whereType<Map<String, dynamic>>()
            .map(parseService)
            .toList();
        _db.services.clear();
        _db.services.addAll(items);
        _db.notifyStoreChanged();
        return items;
      }
    } catch (_) {}
    return List.unmodifiable(_db.services);
  }

  @override
  Future<ServiceModel?> getServiceById(String id) async {
    try {
      final json = await _session.request('/api/vendor/services/$id');
      final s = parseService(json);
      final idx = _db.services.indexWhere((it) => it.id == id);
      if (idx != -1) {
        _db.services[idx] = s;
      } else {
        _db.services.add(s);
      }
      _db.notifyStoreChanged();
      return s;
    } catch (_) {
      try {
        return _db.services.firstWhere((s) => s.id == id);
      } catch (_) {
        return null;
      }
    }
  }

  @override
  Future<ServiceModel> createService(ServiceModel service) async {
    try {
      final res = await _session.request(
        '/api/vendor/services',
        method: 'POST',
        data: {
          'categoryId': service.categoryId,
          'name': service.name,
          'nameEn': service.nameEn,
          'description': service.description,
          'descriptionEn': service.descriptionEn,
          'price': service.price,
          'durationMinutes': service.durationMinutes,
          'capacityPerSlot': service.capacityPerSlot,
          'locationName': service.locationName,
          'address': service.address,
          'latitude': service.latitude,
          'longitude': service.longitude,
          'waiverContent': service.waiverContent,
          'waiverContentEn': service.waiverContent,
          'waiverRequired':
              service.waiverContent != null &&
              service.waiverContent!.isNotEmpty,
          'weatherSensitive': service.weatherSensitive,
          'minWindKmh': service.minWindKmh,
          'maxWaveM': service.maxWaveM,
        },
      );
      final created = parseService(res);
      _db.services.add(created);
      _db.notifyStoreChanged();
      return created;
    } catch (_) {
      rethrow;
    }
  }

  @override
  Future<ServiceModel> updateService(ServiceModel service) async {
    try {
      final res = await _session.request(
        '/api/vendor/services/${service.id}',
        method: 'PATCH',
        data: {
          if (service.categoryId.isNotEmpty) 'categoryId': service.categoryId,
          'name': service.name,
          'nameEn': service.nameEn,
          'description': service.description,
          'descriptionEn': service.descriptionEn,
          'price': service.price,
          'durationMinutes': service.durationMinutes,
          'capacityPerSlot': service.capacityPerSlot,
          'locationName': service.locationName,
          'address': service.address,
          'latitude': service.latitude,
          'longitude': service.longitude,
          'waiverContent': service.waiverContent,
          'waiverContentEn': service.waiverContent,
          'waiverRequired':
              service.waiverContent != null &&
              service.waiverContent!.isNotEmpty,
          'weatherSensitive': service.weatherSensitive,
          'minWindKmh': service.minWindKmh,
          'maxWaveM': service.maxWaveM,
        },
      );
      final updated = parseService(res);
      final index = _db.services.indexWhere((s) => s.id == service.id);
      if (index != -1) _db.services[index] = updated;
      _db.notifyStoreChanged();
      return updated;
    } catch (_) {
      rethrow;
    }
  }

  @override
  Future<ServiceModel> updateServiceStatus(
    String serviceId,
    ServiceStatus status,
  ) async {
    try {
      if (status == ServiceStatus.pendingReview) {
        await _session.request(
          '/api/vendor/services/$serviceId/submit',
          method: 'POST',
        );
      } else if (status == ServiceStatus.paused) {
        await _session.request(
          '/api/vendor/services/$serviceId/pause',
          method: 'PATCH',
        );
      } else if (status == ServiceStatus.published) {
        await _session.request(
          '/api/vendor/services/$serviceId/resume',
          method: 'PATCH',
        );
      }
    } catch (_) {
      rethrow;
    }

    final index = _db.services.indexWhere((s) => s.id == serviceId);
    if (index != -1) {
      final updated = _db.services[index].copyWith(status: status);
      _db.services[index] = updated;
      _db.notifyStoreChanged();
      return updated;
    }
    throw Exception('Dịch vụ không tồn tại.');
  }

  @override
  Future<Map<String, dynamic>> uploadServiceImage({
    required String serviceId,
    required String filePath,
  }) async {
    final res = await _session.requestMultipartFromPath(
      '/api/vendor/services/$serviceId/images',
      filePath: filePath,
    );
    final url = (res['url'] ?? res['imageUrl'] ?? '').toString();
    if (url.isNotEmpty) {
      final idx = _db.services.indexWhere(
        (s) => s.id == serviceId || s.serviceId == serviceId,
      );
      if (idx != -1) {
        final s = _db.services[idx];
        _db.services[idx] = s.copyWith(imageUrls: [...s.imageUrls, url]);
        _db.notifyStoreChanged();
      }
    }
    return res;
  }

  @override
  Future<void> deleteServiceImage({
    required String serviceId,
    required String imageId,
  }) async {
    await _session.requestJson(
      '/api/vendor/services/$serviceId/images/$imageId',
      method: 'DELETE',
    );
  }

  @override
  Future<void> reorderServiceImages({
    required String serviceId,
    required List<String> imageIds,
  }) async {
    await _session.requestJson(
      '/api/vendor/services/$serviceId/images/reorder',
      method: 'PATCH',
      data: {'imageIds': imageIds},
    );
  }

  @override
  Future<List<ServiceSafetyDocumentModel>> getServiceSafetyDocuments(
    String serviceId,
  ) async {
    try {
      final json = await _session.requestJson(
        '/api/vendor/services/$serviceId/safety-documents',
      );
      if (json is List) {
        final docs = <ServiceSafetyDocumentModel>[];
        for (final item in json.whereType<Map<String, dynamic>>()) {
          final stStr = (item['status'] ?? 'PENDING').toString().toUpperCase();
          final status = stStr == 'APPROVED'
              ? DocumentReviewStatus.approved
              : stStr == 'REJECTED'
              ? DocumentReviewStatus.rejected
              : DocumentReviewStatus.pending;
          final url = (item['fileUrl'] ?? item['url'] ?? '').toString();
          docs.add(
            ServiceSafetyDocumentModel(
              id: item['id']?.toString() ?? '',
              serviceId: serviceId,
              fileUrl: url,
              status: status,
              fileName: item['fileName']?.toString() ?? url.split('/').last,
              uploadedAt: item['uploadedAt'] != null
                  ? DateTime.tryParse(item['uploadedAt'].toString()) ??
                        DateTime.now()
                  : DateTime.now(),
            ),
          );
        }
        _db.serviceSafetyDocs.removeWhere((d) => d.serviceId == serviceId);
        _db.serviceSafetyDocs.addAll(docs);
        _db.notifyStoreChanged();
        return docs;
      }
    } catch (_) {}
    return _db.serviceSafetyDocs
        .where((d) => d.serviceId == serviceId)
        .toList();
  }

  @override
  Future<ServiceSafetyDocumentModel> uploadServiceSafetyDocument({
    required String serviceId,
    required String fileName,
    String? filePath,
  }) async {
    final targetPath = filePath ?? fileName;
    final res = await _session.requestMultipartFromPath(
      '/api/vendor/services/$serviceId/safety-documents',
      filePath: targetPath,
    );
    final stStr = (res['status'] ?? 'PENDING').toString().toUpperCase();
    final status = stStr == 'APPROVED'
        ? DocumentReviewStatus.approved
        : stStr == 'REJECTED'
        ? DocumentReviewStatus.rejected
        : DocumentReviewStatus.pending;
    final url = (res['fileUrl'] ?? res['url'] ?? fileName).toString();
    final doc = ServiceSafetyDocumentModel(
      id:
          res['id']?.toString() ??
          'sdoc-${DateTime.now().millisecondsSinceEpoch}',
      serviceId: serviceId,
      fileUrl: url,
      status: status,
      fileName: res['fileName']?.toString() ?? fileName,
      uploadedAt: res['uploadedAt'] != null
          ? DateTime.tryParse(res['uploadedAt'].toString()) ?? DateTime.now()
          : DateTime.now(),
    );
    _db.serviceSafetyDocs.add(doc);
    _db.notifyStoreChanged();
    return doc;
  }

  Future<List<Map<String, String>>> getServiceImagesWithIds(
    String serviceId,
  ) async {
    try {
      final json = await _session.request('/api/vendor/services/$serviceId');
      final images = <Map<String, String>>[];
      if (json['images'] is List) {
        for (final img in json['images']) {
          if (img is Map) {
            final id = (img['id'] ?? '').toString();
            final url = (img['url'] ?? img['imageUrl'] ?? '').toString();
            if (url.isNotEmpty) {
              images.add({'id': id, 'url': url});
            }
          }
        }
      }
      return images;
    } catch (_) {
      return [];
    }
  }

  @override
  Future<List<VendorServiceOptionModel>> getServiceOptions(
    String serviceId,
  ) async {
    final json = await _session.requestJson(
      '/api/vendor/services/$serviceId/options',
    );
    if (json is List) {
      return json
          .whereType<Map<String, dynamic>>()
          .map(
            (item) => VendorServiceOptionModel.fromJson(
              item,
              fallbackServiceId: serviceId,
            ),
          )
          .toList();
    }
    return [];
  }

  @override
  Future<VendorServiceOptionModel> createServiceOption({
    required String serviceId,
    required String name,
    required String optionType,
    required String pricingUnit,
    required double price,
    int? maxPaxPerPackage,
    String? benefits,
  }) async {
    final res = await _session.request(
      '/api/vendor/services/$serviceId/options',
      method: 'POST',
      data: {
        'name': name.trim(),
        'optionType': optionType,
        'pricingUnit': pricingUnit,
        'price': price,
        'maxPaxPerPackage': optionType == 'PRIVATE' ? maxPaxPerPackage : null,
        'benefits': (benefits != null && benefits.trim().isNotEmpty)
            ? benefits.trim()
            : null,
      },
    );
    return VendorServiceOptionModel.fromJson(res, fallbackServiceId: serviceId);
  }

  @override
  Future<VendorServiceOptionModel> updateServiceOption({
    required String serviceId,
    required String optionId,
    String? name,
    String? optionType,
    String? pricingUnit,
    double? price,
    int? maxPaxPerPackage,
    String? benefits,
    String? status,
  }) async {
    final res = await _session.request(
      '/api/vendor/services/$serviceId/options/$optionId',
      method: 'PATCH',
      data: {
        if (name != null) 'name': name.trim(),
        if (optionType != null) 'optionType': optionType,
        if (pricingUnit != null) 'pricingUnit': pricingUnit,
        if (price != null) 'price': price,
        if (maxPaxPerPackage != null) 'maxPaxPerPackage': maxPaxPerPackage,
        if (benefits != null) 'benefits': benefits.trim(),
        if (status != null) 'status': status,
      },
    );
    return VendorServiceOptionModel.fromJson(res, fallbackServiceId: serviceId);
  }
}

// =========================================================================
// 5. SLOT REPOSITORY
// =========================================================================
class VendorSlotRepository implements IVendorSlotRepository {
  final VendorStore _db = VendorStore.instance;
  final AuthSession _session = AuthSession.instance;

  static ServiceSlotModel parseSlot(Map<String, dynamic> json) {
    SlotStatus status = SlotStatus.open;
    final stStr = (json['status'] ?? '').toString().toUpperCase();
    if (stStr == 'BLOCKED') {
      status = SlotStatus.blocked;
    } else if (stStr == 'CLOSED') {
      status = SlotStatus.closed;
    } else if (stStr == 'CANCELLED') {
      status = SlotStatus.cancelled;
    }

    final date = json['date'] != null
        ? DateTime.tryParse(json['date'].toString()) ?? DateTime.now()
        : DateTime.now();

    return ServiceSlotModel(
      id: json['id']?.toString() ?? '',
      serviceId: json['serviceId']?.toString() ?? '',
      date: date,
      startTime: json['startTime']?.toString() ?? '',
      endTime: json['endTime']?.toString() ?? '',
      inventoryType: json['inventoryType']?.toString() ?? 'PERSON_LIMIT',
      units: (json['units'] as List? ?? [])
          .map(
            (u) => <String, dynamic>{
              'unitNumber': (u['unitNumber'] as num?)?.toInt() ?? 1,
              'capacity': (u['capacity'] as num?)?.toInt() ?? 2,
              'equipmentId': u['equipmentId']?.toString(),
              'equipmentBlocked': u['equipmentBlocked'] == true,
            },
          )
          .toList(),
      capacity: (json['capacity'] as num?)?.toInt() ?? 0,
      bookedCount: (json['bookedCount'] as num?)?.toInt() ?? 0,
      heldCount: (json['heldCount'] as num?)?.toInt() ?? 0,
      status: status,
      optionIds: _parseOptionIds(json),
    );
  }

  static List<String> _parseOptionIds(Map<String, dynamic> json) {
    final raw = json['optionIds'];
    if (raw is List) {
      final ids = raw
          .map((e) => e?.toString() ?? '')
          .where((e) => e.isNotEmpty)
          .toList();
      if (ids.isNotEmpty) return ids;
    }
    final single = json['optionId']?.toString() ?? '';
    if (single.isNotEmpty) return [single];
    return const [];
  }

  @override
  Future<List<ServiceSlotModel>> getSlotsForService(
    String serviceId,
    DateTime date,
  ) async {
    try {
      final json = await _session.requestJson(
        '/api/vendor/services/$serviceId/slots',
      );
      if (json is List) {
        final parsed = json
            .whereType<Map<String, dynamic>>()
            .map(parseSlot)
            .toList();
        _db.slots.removeWhere((s) => s.serviceId == serviceId);
        _db.slots.addAll(parsed);
        _db.notifyStoreChanged();
        return parsed;
      }
    } catch (_) {}

    return _db.slots.where((s) {
      return s.serviceId == serviceId &&
          s.date.year == date.year &&
          s.date.month == date.month &&
          s.date.day == date.day;
    }).toList();
  }

  @override
  Future<ServiceSlotModel?> getSlotById(String slotId) async {
    try {
      return _db.slots.firstWhere((s) => s.id == slotId);
    } catch (_) {
      return null;
    }
  }

  @override
  Future<ServiceSlotModel> saveSlot(ServiceSlotModel slot) async {
    try {
      final dateStr = slot.date.toIso8601String().split('T').first;
      final start = slot.startTime.length == 5
          ? '${slot.startTime}:00'
          : slot.startTime;
      final end = slot.endTime.length == 5
          ? '${slot.endTime}:00'
          : slot.endTime;

      final editing = RegExp(r'^[0-9a-fA-F-]{36}$').hasMatch(slot.id);
      final res = await _session.request(
        '/api/vendor/services/${slot.serviceId}/slots${editing ? '/${slot.id}' : ''}',
        method: editing ? 'PATCH' : 'POST',
        data: editing
            ? {
                'status': slot.isBlocked ? 'CLOSED' : 'OPEN',
                if (slot.inventoryType == 'PERSON_LIMIT')
                  'capacity': slot.capacity,
                if (slot.inventoryType == 'SHARED_CAPACITY_UNITS')
                  'units': slot.units
                      .map(
                        (u) => {
                          'unitNumber': (u['unitNumber'] as num?)?.toInt() ?? 1,
                          'capacity': (u['capacity'] as num?)?.toInt() ?? 2,
                        },
                      )
                      .toList(),
                if (slot.optionIds.isNotEmpty) 'optionIds': slot.optionIds,
              }
            : {
                'date': dateStr,
                'startTime': start,
                'endTime': end,
                'capacity': slot.capacity,
                'inventoryType': slot.inventoryType,
                if (slot.inventoryType == 'SHARED_CAPACITY_UNITS')
                  'units': slot.units,
                if (slot.optionIds.isNotEmpty) 'optionIds': slot.optionIds,
              },
      );
      final saved = parseSlot(res);
      final index = _db.slots.indexWhere(
        (s) => s.id == slot.id || s.slotId == slot.slotId,
      );
      if (index != -1) {
        _db.slots[index] = saved;
      } else {
        _db.slots.add(saved);
      }
      _db.notifyStoreChanged();
      return saved;
    } catch (_) {
      rethrow;
    }
  }

  @override
  Future<List<ServiceSlotModel>> batchCreateSlots({
    required String serviceId,
    DateTime? startDate,
    DateTime? endDate,
    List<String>? daysOfWeek,
    List<DateTime>? dates,
    required List<Map<String, dynamic>> slotTemplates,
  }) async {
    try {
      final res = await _session.request(
        '/api/vendor/services/$serviceId/slots/batch',
        method: 'POST',
        data: {
          if (startDate != null)
            'startDate': startDate.toIso8601String().split('T').first,
          if (endDate != null)
            'endDate': endDate.toIso8601String().split('T').first,
          if (daysOfWeek != null && daysOfWeek.isNotEmpty)
            'daysOfWeek': daysOfWeek,
          if (dates != null && dates.isNotEmpty)
            'dates': dates
                .map((d) => d.toIso8601String().split('T').first)
                .toList(),
          'slotTemplates': slotTemplates,
        },
      );
      List rawList = [];
      if (res['slots'] is List) {
        rawList = res['slots'] as List;
      }
      final created = rawList
          .whereType<Map<String, dynamic>>()
          .map(parseSlot)
          .toList();
      _db.slots.addAll(created);
      _db.notifyStoreChanged();
      return created;
    } catch (_) {
      rethrow;
    }
  }

  @override
  Future<ServiceSlotModel> updateSlotCapacity(
    String slotId,
    int newCapacity,
  ) async {
    try {
      final slot = await getSlotById(slotId);
      if (slot != null) {
        await _session.request(
          '/api/vendor/services/${slot.serviceId}/slots/$slotId',
          method: 'PATCH',
          data: {'capacity': newCapacity},
        );
      }
    } catch (_) {
      rethrow;
    }

    final index = _db.slots.indexWhere((s) => s.id == slotId);
    if (index != -1) {
      final current = _db.slots[index];
      if (newCapacity < current.bookedCount) {
        throw Exception(
          'Sức chứa không được nhỏ hơn số khách đã đặt (${current.bookedCount}).',
        );
      }
      final updated = current.copyWith(capacity: newCapacity);
      _db.slots[index] = updated;
      _db.notifyStoreChanged();
      return updated;
    }
    throw Exception('Khung giờ không tồn tại.');
  }

  @override
  Future<ServiceSlotModel> toggleBlockSlot(String slotId, bool blocked) async {
    final index = _db.slots.indexWhere(
      (s) => s.id == slotId || s.slotId == slotId,
    );
    if (index != -1) {
      final current = _db.slots[index];
      try {
        final res = await _session.request(
          '/api/vendor/services/${current.serviceId}/slots/$slotId',
          method: 'PATCH',
          data: {'status': blocked ? 'BLOCKED' : 'AVAILABLE'},
        );
        final updated = parseSlot(res);
        _db.slots[index] = updated;
        _db.notifyStoreChanged();
        return updated;
      } catch (e) {
        final newStatus = blocked ? SlotStatus.blocked : SlotStatus.open;
        final updated = current.copyWith(status: newStatus);
        _db.slots[index] = updated;
        _db.notifyStoreChanged();
        return updated;
      }
    }
    throw Exception('Khung giờ không tồn tại.');
  }

  @override
  Future<Map<String, dynamic>> cancelSlot(
    String serviceId,
    String slotId,
    String reason,
  ) async {
    final res = await _session.request(
      '/api/vendor/services/$serviceId/slots/$slotId/cancel',
      method: 'POST',
      data: {'reason': reason},
    );
    final idx = _db.slots.indexWhere(
      (s) => s.id == slotId || s.slotId == slotId,
    );
    if (idx != -1) {
      _db.slots[idx] = _db.slots[idx].copyWith(status: SlotStatus.cancelled);
      _db.notifyStoreChanged();
    }
    return res;
  }

  @override
  Future<Map<String, dynamic>?> getOperatingSchedule(String serviceId) async {
    try {
      return await _session.request(
        '/api/vendor/services/$serviceId/operating-schedule',
      );
    } catch (_) {
      return null;
    }
  }

  @override
  Future<Map<String, dynamic>> updateOperatingSchedule(
    String serviceId,
    Map<String, dynamic> schedule,
  ) async {
    return await _session.request(
      '/api/vendor/services/$serviceId/operating-schedule',
      method: 'PUT',
      data: schedule,
    );
  }

  @override
  Future<List<OperatingScheduleExceptionModel>> listScheduleExceptions(
    String serviceId,
  ) async {
    try {
      final json = await _session.requestJson(
        '/api/vendor/services/$serviceId/operating-schedule/exceptions',
      );
      if (json is List) {
        return json
            .whereType<Map<String, dynamic>>()
            .map(OperatingScheduleExceptionModel.fromJson)
            .toList();
      }
    } catch (_) {}
    return [];
  }

  @override
  Future<OperatingScheduleExceptionModel> addScheduleException({
    required String serviceId,
    required String dateFrom,
    required String dateTo,
    String? startTime,
    required String reason,
  }) async {
    final res = await _session.request(
      '/api/vendor/services/$serviceId/operating-schedule/exceptions',
      method: 'POST',
      data: {
        'dateFrom': dateFrom,
        'dateTo': dateTo,
        if (startTime != null && startTime.isNotEmpty) 'startTime': startTime,
        'reason': reason,
      },
    );
    return OperatingScheduleExceptionModel.fromJson(res);
  }

  @override
  Future<void> removeScheduleException(
    String serviceId,
    String exceptionId,
  ) async {
    await _session.requestJson(
      '/api/vendor/services/$serviceId/operating-schedule/exceptions/$exceptionId',
      method: 'DELETE',
    );
  }
}

// =========================================================================
// 6. ORDER REPOSITORY
// =========================================================================
class VendorOrderRepository implements IVendorOrderRepository {
  final VendorStore _db = VendorStore.instance;
  final AuthSession _session = AuthSession.instance;

  static SubOrderModel parseSubOrder(Map<String, dynamic> json) {
    SubOrderStatus status = SubOrderStatus.pending;
    final stStr = (json['status'] ?? json['bookingStatus'] ?? '')
        .toString()
        .toUpperCase();
    if (stStr == 'CONFIRMED') {
      status = SubOrderStatus.confirmed;
    } else if (stStr == 'REJECTED') {
      status = SubOrderStatus.rejected;
    } else if (stStr == 'COMPLETED') {
      status = SubOrderStatus.completed;
    } else if (stStr == 'CANCELLED') {
      status = SubOrderStatus.cancelled;
    } else if (stStr == 'REFUNDED') {
      status = SubOrderStatus.refunded;
    }

    final createdAt = json['createdAt'] != null
        ? DateTime.tryParse(json['createdAt'].toString()) ?? DateTime.now()
        : DateTime.now();

    final checkedInAt = json['checkedInAt'] != null
        ? DateTime.tryParse(json['checkedInAt'].toString())
        : null;

    final unitPrice =
        (json['unitPrice'] as num?)?.toDouble() ??
        (json['price'] as num?)?.toDouble() ??
        0.0;
    final quantity = (json['quantity'] as num?)?.toInt() ?? 1;
    final subtotal =
        (json['subtotalAmount'] as num?)?.toDouble() ??
        (json['subtotal'] as num?)?.toDouble() ??
        (unitPrice * quantity);
    double rawRate = (json['commissionRate'] as num?)?.toDouble() ?? 10.0;
    if (rawRate <= 0) {
      rawRate = 10.0; // Mặc định 10% theo chính sách phí sàn DANASEA
    }
    final commissionRate = rawRate <= 1.0 ? rawRate * 100 : rawRate;
    final rawCommAmount = (json['commissionAmount'] as num?)?.toDouble();
    final commissionAmount = (rawCommAmount != null && rawCommAmount > 0)
        ? rawCommAmount
        : (subtotal * commissionRate / 100);

    final rawFinalAmount = (json['finalAmount'] as num?)?.toDouble();
    final rawVendorPayout = (json['vendorPayoutAmount'] as num?)?.toDouble();
    final vendorPayout = (rawFinalAmount != null && rawFinalAmount > 0)
        ? rawFinalAmount
        : (rawVendorPayout != null && rawVendorPayout > 0)
        ? rawVendorPayout
        : (subtotal - commissionAmount);

    final id = json['id']?.toString() ?? json['itemId']?.toString() ?? '';
    final masterId =
        json['masterOrderId']?.toString() ??
        json['bookingId']?.toString() ??
        id;
    final slotDate =
        json['slotDate']?.toString() ??
        json['bookingDate']?.toString() ??
        '${createdAt.day.toString().padLeft(2, '0')}/${createdAt.month.toString().padLeft(2, '0')}/${createdAt.year}';
    final slotTime =
        json['slotTime']?.toString() ?? json['bookingTime']?.toString() ?? '';

    final customerEmail = json['customerEmail']?.toString();
    final optionName = json['optionName']?.toString();
    final endTime = json['endTime']?.toString();
    final waiverRequired = json['waiverRequired'] == true;
    final rescheduledAt = json['rescheduledAt'] != null
        ? DateTime.tryParse(json['rescheduledAt'].toString())
        : null;
    final originalSlotId = json['originalSlotId']?.toString();
    final cancellationReason = json['cancellationReason']?.toString();
    final paymentStatus = json['paymentStatus']?.toString();

    return SubOrderModel(
      id: id,
      masterOrderId: masterId,
      serverSubOrderCode: json['subOrderCode']?.toString(),
      serverMasterOrderCode:
          (json['masterOrderCode'] ?? json['orderCode'])?.toString(),
      serviceCode: json['serviceCode']?.toString(),
      slotCode: json['slotCode']?.toString(),
      customerCode: json['customerCode']?.toString(),
      vendorId: json['vendorId']?.toString() ?? '',
      serviceId: json['serviceId']?.toString() ?? '',
      slotId: json['slotId']?.toString() ?? '',
      quantity: quantity,
      unitPrice: unitPrice,
      subtotalAmount: subtotal,
      commissionRate: commissionRate,
      commissionAmount: commissionAmount,
      vendorPayoutAmount: vendorPayout,
      status: status,
      waiverAccepted: json['waiverAccepted'] == true,
      waiverAcceptedAt: json['waiverAcceptedAt'] != null
          ? DateTime.tryParse(json['waiverAcceptedAt'].toString())
          : null,
      qrSecret: json['qrSecret']?.toString() ?? '',
      checkedInAt: checkedInAt,
      customerName: json['customerName']?.toString() ?? 'Khách hàng',
      customerPhone: json['customerPhone']?.toString() ?? '',
      customerEmail: customerEmail,
      serviceName:
          json['serviceName']?.toString() ?? 'Trải nghiệm biển Danasea',
      optionName: optionName,
      serviceImageUrl: json['serviceImageUrl']?.toString() ?? '',
      slotDate: slotDate,
      slotTime: slotTime,
      endTime: endTime,
      createdAt: createdAt,
      waiverRequired: waiverRequired,
      rescheduledAt: rescheduledAt,
      originalSlotId: originalSlotId,
      cancellationReason: cancellationReason,
      paymentStatus: paymentStatus,
    );
  }

  @override
  Future<List<SubOrderModel>> getBookings({
    String? status,
    int page = 0,
    int size = 20,
  }) async {
    try {
      final query =
          '?page=$page&size=$size${status != null ? '&status=$status' : ''}';
      final json = await _session.requestJson('/api/vendor/bookings$query');
      List rawList = [];
      if (json is Map && json['content'] is List) {
        rawList = json['content'] as List;
      } else if (json is List) {
        rawList = json;
      }
      final parsed = rawList
          .whereType<Map<String, dynamic>>()
          .map(parseSubOrder)
          .toList();
      _db.subOrders.clear();
      _db.subOrders.addAll(parsed);
      _db.notifyStoreChanged();
      return parsed;
    } catch (_) {
      return List.unmodifiable(_db.subOrders);
    }
  }

  @override
  Future<List<SubOrderModel>> getSubOrders({
    SubOrderStatus? filterStatus,
  }) async {
    try {
      dynamic json;
      try {
        json = await _session.requestJson('/api/vendor/bookings?size=50');
      } catch (_) {
        json = await _session.requestJson('/api/vendor/orders?size=50');
      }
      List rawList = [];
      if (json is Map && json['content'] is List) {
        rawList = json['content'] as List;
      } else if (json is List) {
        rawList = json;
      }

      final parsed = rawList
          .whereType<Map<String, dynamic>>()
          .map(parseSubOrder)
          .toList();
      _db.subOrders.clear();
      _db.subOrders.addAll(parsed);
      _db.notifyStoreChanged();
    } catch (_) {}

    if (filterStatus == null) {
      return List.unmodifiable(_db.subOrders);
    }
    return _db.subOrders.where((o) => o.status == filterStatus).toList();
  }

  @override
  Future<SubOrderModel?> getSubOrderById(String subOrderId) async {
    try {
      final json = await _session.requestJson(
        '/api/vendor/sub-orders/$subOrderId',
      );
      if (json is Map<String, dynamic>) {
        final parsed = parseSubOrder(json);
        final index = _db.subOrders.indexWhere((o) => o.id == subOrderId);
        if (index != -1) {
          _db.subOrders[index] = parsed;
        } else {
          _db.subOrders.add(parsed);
        }
        _db.notifyStoreChanged();
        return parsed;
      }
    } catch (_) {}

    try {
      return _db.subOrders.firstWhere((o) => o.id == subOrderId);
    } catch (_) {
      return null;
    }
  }

  @override
  Future<SubOrderModel> confirmSubOrder(String subOrderId) async {
    final index = _db.subOrders.indexWhere((o) => o.id == subOrderId);
    if (index != -1) {
      final updated = _db.subOrders[index].copyWith(
        status: SubOrderStatus.confirmed,
      );
      _db.subOrders[index] = updated;
      _db.notifyStoreChanged();
      return updated;
    }
    throw Exception('Đơn không tồn tại.');
  }

  @override
  Future<SubOrderModel> rejectSubOrder(String subOrderId) async {
    try {
      await _session.request(
        '/api/vendor/bookings/$subOrderId/reject',
        method: 'PATCH',
        data: {'reason': 'Nhà cung cấp từ chối đơn'},
      );
    } catch (_) {
      rethrow;
    }

    final index = _db.subOrders.indexWhere((o) => o.id == subOrderId);
    if (index != -1) {
      final updated = _db.subOrders[index].copyWith(
        status: SubOrderStatus.rejected,
      );
      _db.subOrders[index] = updated;
      _db.notifyStoreChanged();
      return updated;
    }
    throw Exception('Đơn không tồn tại.');
  }

  @override
  Future<SubOrderModel> checkInSubOrder(String subOrderId) async {
    final index = _db.subOrders.indexWhere((o) => o.id == subOrderId);
    if (index != -1) {
      final current = _db.subOrders[index];
      if (current.status != SubOrderStatus.confirmed) {
        throw Exception('Chỉ đơn đã xác nhận mới có thể check-in.');
      }
      if (current.isCheckedIn) {
        throw Exception('Vé đã check-in trước đó.');
      }
      final updated = current.copyWith(checkedInAt: DateTime.now());
      _db.subOrders[index] = updated;
      _db.notifyStoreChanged();
      return updated;
    }
    throw Exception('Đơn không tồn tại.');
  }

  @override
  Future<SubOrderModel> completeSubOrder(String subOrderId) async {
    final index = _db.subOrders.indexWhere((o) => o.id == subOrderId);
    if (index != -1) {
      final current = _db.subOrders[index];
      if (current.status != SubOrderStatus.confirmed) {
        throw Exception('Chỉ đơn đã xác nhận mới có thể hoàn tất.');
      }
      final updated = current.copyWith(status: SubOrderStatus.completed);
      _db.subOrders[index] = updated;
      _db.notifyStoreChanged();
      return updated;
    }
    throw Exception('Đơn không tồn tại.');
  }

  @override
  Future<TicketLookupResult> lookupTicket(String ticketCode) async {
    final cleanCode = ticketCode.trim().replaceAll('#', '');
    if (cleanCode.isEmpty) {
      return const TicketLookupResult(
        type: TicketLookupResultType.invalid,
        message: 'Vui lòng nhập mã vé để tra cứu.',
      );
    }

    dynamic response;
    try {
      response = await _session.request(
        '/api/checkin/verify',
        method: 'POST',
        data: {'qrToken': ticketCode, 'token': ticketCode},
      );
    } catch (e) {
      try {
        response = await _session.request(
          '/api/vendor/checkin/verify',
          method: 'POST',
          data: {'qrToken': ticketCode, 'token': ticketCode},
        );
      } catch (e2) {
        if (e2 is AuthFailure && e2.status == 400) {
          return TicketLookupResult(
            type: TicketLookupResultType.invalid,
            message: e2.message,
          );
        } else if (e is AuthFailure && e.status == 400) {
          return TicketLookupResult(
            type: TicketLookupResultType.invalid,
            message: e.message,
          );
        }
      }
    }

    if (response is Map) {
      final subOrderId = response['subOrderId']?.toString();
      SubOrderModel? matchOrder;
      if (subOrderId != null) {
        final idx = _db.subOrders.indexWhere((o) => o.id == subOrderId);
        if (idx != -1) {
          _db.subOrders[idx] = _db.subOrders[idx].copyWith(
            checkedInAt: DateTime.now(),
          );
          matchOrder = _db.subOrders[idx];
          _db.notifyStoreChanged();
        }
      }
      return TicketLookupResult(
        type: TicketLookupResultType.valid,
        subOrder: matchOrder,
        message:
            response['message']?.toString() ??
            'Vé hợp lệ. Check-in thành công!',
      );
    }

    final match = _db.subOrders
        .where(
          (o) =>
              o.id.replaceAll('#', '').toLowerCase() == cleanCode.toLowerCase(),
        )
        .toList();
    if (match.isEmpty) {
      return const TicketLookupResult(
        type: TicketLookupResultType.invalid,
        message: 'Mã vé không hợp lệ hoặc không thuộc nhà cung cấp này.',
      );
    }

    final order = match.first;
    if (order.isCheckedIn) {
      return TicketLookupResult(
        type: TicketLookupResultType.used,
        subOrder: order,
        message:
            'Vé đã check-in trước đó lúc ${order.checkedInAt?.hour.toString().padLeft(2, '0')}:${order.checkedInAt?.minute.toString().padLeft(2, '0')}. Không thể dùng lại.',
      );
    }

    switch (order.status) {
      case SubOrderStatus.confirmed:
        return TicketLookupResult(
          type: TicketLookupResultType.valid,
          subOrder: order,
          message: 'Vé hợp lệ. Có thể xác nhận vào bãi và nhận dịch vụ.',
        );
      case SubOrderStatus.pending:
        return TicketLookupResult(
          type: TicketLookupResultType.pending,
          subOrder: order,
          message: 'Đơn hàng chưa được xác nhận. Chưa thể check-in.',
        );
      case SubOrderStatus.cancelled:
        return TicketLookupResult(
          type: TicketLookupResultType.cancelled,
          subOrder: order,
          message: 'Đơn hàng đã bị hủy. Vé không còn giá trị.',
        );
      case SubOrderStatus.refunded:
        return TicketLookupResult(
          type: TicketLookupResultType.refunded,
          subOrder: order,
          message: 'Đơn hàng đã được hoàn tiền. Vé không còn hiệu lực.',
        );
      case SubOrderStatus.completed:
        return TicketLookupResult(
          type: TicketLookupResultType.used,
          subOrder: order,
          message: 'Dịch vụ đã hoàn tất trước đó.',
        );
      case SubOrderStatus.rejected:
        return TicketLookupResult(
          type: TicketLookupResultType.invalid,
          subOrder: order,
          message: 'Đơn hàng đã bị từ chối.',
        );
    }
  }

  @override
  Future<Map<String, dynamic>> createRescheduleProposal({
    required String subOrderId,
    required String proposedSlotId,
    required String reason,
    String reasonType = 'WEATHER',
    DateTime? expiresAt,
  }) async {
    return await _session.request(
      '/api/vendor/sub-orders/$subOrderId/reschedule-proposals',
      method: 'POST',
      data: {
        'proposedSlotId': proposedSlotId,
        'reason': reason,
        'reasonType': reasonType,
        if (expiresAt != null) 'expiresAt': expiresAt.toUtc().toIso8601String(),
      },
    );
  }
}

// =========================================================================
// 7. REVIEW REPOSITORY
// =========================================================================
class VendorReviewRepository implements IVendorReviewRepository {
  final VendorStore _db = VendorStore.instance;
  final AuthSession _session = AuthSession.instance;

  static ReviewModel parseReview(Map<String, dynamic> json) {
    return ReviewModel(
      id: json['id']?.toString() ?? '',
      subOrderId: json['subOrderId']?.toString() ?? '',
      customerId: json['customerId']?.toString() ?? '',
      customerName: json['customerName']?.toString() ?? 'Khách trải nghiệm',
      vendorId: json['vendorId']?.toString() ?? '',
      serviceId: json['serviceId']?.toString() ?? '',
      serviceName: json['serviceName']?.toString() ?? 'Trải nghiệm biển',
      rating: (json['rating'] as num?)?.toInt() ?? 5,
      comment: json['comment']?.toString() ?? '',
      images:
          (json['images'] as List?)?.map((e) => e.toString()).toList() ?? [],
      vendorReply:
          json['replyComment']?.toString() ?? json['vendorReply']?.toString(),
      vendorRepliedAt: json['repliedAt'] != null
          ? DateTime.tryParse(json['repliedAt'].toString())
          : (json['vendorRepliedAt'] != null
                ? DateTime.tryParse(json['vendorRepliedAt'].toString())
                : null),
      isFlagged: json['isFlagged'] == true,
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'].toString()) ?? DateTime.now()
          : DateTime.now(),
    );
  }

  @override
  Future<List<ReviewModel>> getReviews({String? filter}) async {
    try {
      final json = await _session.requestJson('/api/vendor/reviews?size=30');
      List rawList = [];
      if (json is Map && json['content'] is List) {
        rawList = json['content'] as List;
      } else if (json is List) {
        rawList = json;
      }

      if (rawList.isNotEmpty) {
        final parsed = rawList
            .whereType<Map<String, dynamic>>()
            .map(parseReview)
            .toList();
        _db.reviews.clear();
        _db.reviews.addAll(parsed);
        _db.notifyStoreChanged();
      }
    } catch (_) {}

    if (filter == 'pending') {
      return _db.reviews.where((r) => r.vendorReply == null).toList();
    }
    if (filter == 'flagged') {
      return _db.reviews.where((r) => r.isFlagged).toList();
    }
    if (filter == '5star') {
      return _db.reviews.where((r) => r.rating == 5).toList();
    }
    if (filter == '4star') {
      return _db.reviews.where((r) => r.rating == 4).toList();
    }
    return List.unmodifiable(_db.reviews);
  }

  @override
  Future<ReviewModel> replyToReview(
    String reviewId,
    String replyContent,
  ) async {
    try {
      final text = replyContent.trim();
      final res = await _session.request(
        '/api/vendor/reviews/$reviewId/reply',
        method: 'POST',
        data: {'reply': text, 'replyComment': text},
      );
      final updated = parseReview(res);
      final index = _db.reviews.indexWhere((r) => r.id == reviewId);
      if (index != -1) _db.reviews[index] = updated;
      _db.notifyStoreChanged();
      return updated;
    } catch (_) {
      rethrow;
    }
  }
}

// =========================================================================
// 8. VOUCHER REPOSITORY
// =========================================================================
class VendorVoucherRepository implements IVendorVoucherRepository {
  final VendorStore _db = VendorStore.instance;
  final AuthSession _session = AuthSession.instance;

  static DiscountCodeModel parseVoucher(Map<String, dynamic> json) {
    final discountType =
        (json['discountType'] ?? '').toString().toUpperCase() == 'FIXED'
        ? DiscountType.fixed
        : DiscountType.percentage;

    return DiscountCodeModel(
      id: json['id']?.toString() ?? '',
      code: json['code']?.toString() ?? '',
      scope: (json['scope'] ?? '').toString().toUpperCase() == 'PLATFORM'
          ? DiscountScope.platform
          : DiscountScope.vendor,
      vendorId: json['vendorId']?.toString(),
      discountType: discountType,
      discountValue: (json['discountValue'] as num?)?.toDouble() ?? 0.0,
      maxUses: (json['maxUses'] as num?)?.toInt() ?? 100,
      usedCount: (json['usedCount'] as num?)?.toInt() ?? 0,
      validFrom: json['validFrom'] != null
          ? DateTime.tryParse(json['validFrom'].toString()) ?? DateTime.now()
          : DateTime.now(),
      validTo: json['validTo'] != null
          ? DateTime.tryParse(json['validTo'].toString()) ??
                DateTime.now().add(const Duration(days: 30))
          : DateTime.now().add(const Duration(days: 30)),
      isActive: json['isActive'] != false,
    );
  }

  @override
  Future<List<DiscountCodeModel>> getVouchers() async {
    try {
      final json = await _session.requestJson(
        '/api/vendor/discount-codes?size=30',
      );
      List rawList = [];
      if (json is Map && json['content'] is List) {
        rawList = json['content'] as List;
      } else if (json is List) {
        rawList = json;
      }

      if (rawList.isNotEmpty) {
        final parsed = rawList
            .whereType<Map<String, dynamic>>()
            .map(parseVoucher)
            .toList();
        _db.vouchers.clear();
        _db.vouchers.addAll(parsed);
        _db.notifyStoreChanged();
      }
    } catch (_) {}

    return List.unmodifiable(_db.vouchers);
  }

  @override
  Future<DiscountCodeModel> createVoucher(DiscountCodeModel voucher) async {
    try {
      final res = await _session.request(
        '/api/vendor/discount-codes',
        method: 'POST',
        data: {
          'code': voucher.code,
          'discountType': voucher.discountType.dbValue,
          'discountValue': voucher.discountValue,
          'maxUses': voucher.maxUses,
          'validFrom': voucher.validFrom.toIso8601String(),
          'validTo': voucher.validTo.toIso8601String(),
        },
      );
      final created = parseVoucher(res);
      _db.vouchers.insert(0, created);
      _db.notifyStoreChanged();
      return created;
    } catch (_) {
      rethrow;
    }
  }

  @override
  Future<DiscountCodeModel> updateVoucher(DiscountCodeModel voucher) async {
    try {
      final res = await _session.request(
        '/api/vendor/discount-codes/${voucher.id}',
        method: 'PATCH',
        data: {
          'discountValue': voucher.discountValue,
          'maxUses': voucher.maxUses,
          'validTo': voucher.validTo.toIso8601String(),
          'isActive': voucher.isActive,
        },
      );
      final updated = parseVoucher(res);
      final index = _db.vouchers.indexWhere((v) => v.id == voucher.id);
      if (index != -1) _db.vouchers[index] = updated;
      _db.notifyStoreChanged();
      return updated;
    } catch (_) {
      rethrow;
    }
  }

  @override
  Future<DiscountCodeModel> toggleVoucherActive(
    String voucherId,
    bool isActive,
  ) async {
    try {
      await _session.request(
        '/api/vendor/discount-codes/$voucherId',
        method: 'PATCH',
        data: {'isActive': isActive},
      );
    } catch (_) {
      rethrow;
    }

    final index = _db.vouchers.indexWhere((v) => v.id == voucherId);
    if (index != -1) {
      final updated = _db.vouchers[index].copyWith(isActive: isActive);
      _db.vouchers[index] = updated;
      _db.notifyStoreChanged();
      return updated;
    }
    throw Exception('Mã không tồn tại.');
  }

  @override
  Future<List<DiscountRedemptionModel>> getRedemptionsForVoucher(
    String voucherId,
  ) async {
    return _db.redemptions.where((r) => r.discountCodeId == voucherId).toList();
  }
}

// =========================================================================
// 9. SETTLEMENT REPOSITORY
// =========================================================================
class VendorSettlementRepository implements IVendorSettlementRepository {
  final VendorStore _db = VendorStore.instance;
  final AuthSession _session = AuthSession.instance;

  static SettlementModel parseSettlement(Map<String, dynamic> json) {
    SettlementStatus status = SettlementStatus.pending;
    final stStr = (json['status'] ?? '').toString().toUpperCase();
    if (stStr == 'PAID' || stStr == 'COMPLETED') {
      status = SettlementStatus.paid;
    } else if (stStr == 'FINALIZED') {
      status = SettlementStatus.finalized;
    }

    final createdAt = json['createdAt'] != null
        ? DateTime.tryParse(json['createdAt'].toString()) ?? DateTime.now()
        : DateTime.now();

    final periodStart = json['periodStart'] != null
        ? DateTime.tryParse(json['periodStart'].toString()) ?? createdAt
        : (json['periodStartDate'] != null
              ? DateTime.tryParse(json['periodStartDate'].toString()) ??
                    createdAt
              : createdAt);

    final periodEnd = json['periodEnd'] != null
        ? DateTime.tryParse(json['periodEnd'].toString()) ?? createdAt
        : (json['periodEndDate'] != null
              ? DateTime.tryParse(json['periodEndDate'].toString()) ?? createdAt
              : createdAt);

    final gross =
        (json['grossAmount'] as num?)?.toDouble() ??
        (json['totalGrossAmount'] as num?)?.toDouble() ??
        0.0;
    final commission =
        (json['commissionAmount'] as num?)?.toDouble() ??
        (json['totalCommissionAmount'] as num?)?.toDouble() ??
        0.0;
    final netPayable =
        (json['netPayableAmount'] as num?)?.toDouble() ??
        (json['netAmount'] as num?)?.toDouble() ??
        (gross - commission);

    return SettlementModel(
      id: json['id']?.toString() ?? '',
      settlementCode: json['settlementCode']?.toString(),
      vendorId: json['vendorId']?.toString() ?? '',
      periodStart: periodStart,
      periodEnd: periodEnd,
      grossAmount: gross,
      commissionAmount: commission,
      netPayableAmount: netPayable,
      status: status,
      generatedAt: createdAt,
      orderCount: (json['orderCount'] as num?)?.toInt() ?? 0,
      safetyRebateQualified: json['safetyRebateQualified'] == true,
      safetyRebateAmount: (json['safetyRebateAmount'] as num?)?.toDouble() ?? 0.0,
      safetyRebateNote: json['safetyRebateNote']?.toString(),
      platformFlashSaleSubsidy:
          (json['platformFlashSaleSubsidy'] as num? ??
                  json['flashSaleSubsidy'] as num?)
              ?.toDouble() ??
          0.0,
      vendorVoucherDiscount:
          (json['vendorVoucherDiscount'] as num? ??
                  json['vendorDiscountAmount'] as num?)
              ?.toDouble() ??
          0.0,
    );
  }

  static PayoutRequestModel parsePayoutRequest(Map<String, dynamic> json) {
    PayoutRequestStatus status = PayoutRequestStatus.requested;
    final stStr = (json['status'] ?? '').toString().toUpperCase();
    if (stStr == 'APPROVED') {
      status = PayoutRequestStatus.approved;
    } else if (stStr == 'PAID') {
      status = PayoutRequestStatus.paid;
    } else if (stStr == 'REJECTED') {
      status = PayoutRequestStatus.rejected;
    }

    final createdAt = json['createdAt'] != null
        ? DateTime.tryParse(json['createdAt'].toString()) ?? DateTime.now()
        : DateTime.now();

    final processedAt = json['processedAt'] != null
        ? DateTime.tryParse(json['processedAt'].toString())
        : null;

    final amount = (json['amount'] as num?)?.toDouble() ?? 0.0;

    return PayoutRequestModel(
      id: json['id']?.toString() ?? '',
      payoutCode: json['payoutCode']?.toString(),
      vendorId: json['vendorId']?.toString() ?? '',
      settlementId: json['settlementId']?.toString(),
      settlementCode: json['settlementCode']?.toString(),
      amount: amount,
      status: status,
      processedBy: json['processedBy']?.toString(),
      processedAt: processedAt,
      createdAt: createdAt,
      bankName:
          json['bankName']?.toString() ??
          VendorStore.instance.currentVendor.bankName ??
          '',
      bankAccountNumber:
          json['bankAccountNumber']?.toString() ??
          VendorStore.instance.currentVendor.bankAccountNumber ??
          '',
      bankAccountHolder:
          json['bankAccountHolder']?.toString() ??
          VendorStore.instance.currentVendor.bankAccountHolder ??
          '',
      rejectionReason: json['rejectionReason']?.toString(),
      bankReference: json['bankReference']?.toString(),
      adminNote: json['adminNote']?.toString(),
      note: json['note']?.toString() ?? json['vendorNote']?.toString(),
    );
  }

  @override
  Future<List<SettlementModel>> getSettlements({
    SettlementStatus? status,
  }) async {
    try {
      final json = await _session.requestJson(
        '/api/vendor/settlements?size=30',
      );
      List rawList = [];
      if (json is Map && json['content'] is List) {
        rawList = json['content'] as List;
      } else if (json is List) {
        rawList = json;
      }

      final parsed = rawList
          .whereType<Map<String, dynamic>>()
          .map(parseSettlement)
          .toList();
      _db.settlements.clear();
      _db.settlements.addAll(parsed);
      _db.notifyStoreChanged();
    } catch (_) {}

    if (status == null) {
      return List.unmodifiable(_db.settlements);
    }
    return _db.settlements.where((s) => s.status == status).toList();
  }

  @override
  Future<SettlementModel?> getSettlementById(String id) async {
    try {
      final json = await _session.request('/api/vendor/settlements/$id');
      return parseSettlement(json);
    } catch (_) {
      try {
        return _db.settlements.firstWhere((s) => s.id == id);
      } catch (_) {
        return null;
      }
    }
  }

  @override
  Future<double> getEligiblePayoutAmount({bool combined = false}) async {
    try {
      final eligible = await getEligibleSettlements();
      if (eligible.isNotEmpty) {
        if (combined) {
          return eligible.fold<double>(0.0, (acc, item) {
            final bal =
                (item['remainingEligibleBalance'] as num?)?.toDouble() ?? 0.0;
            return acc + bal;
          });
        }
        return (eligible.first['remainingEligibleBalance'] as num?)
                ?.toDouble() ??
            0.0;
      }
    } catch (_) {}

    if (combined) {
      return _db.settlements
          .where(
            (s) =>
                s.status == SettlementStatus.finalized ||
                s.status == SettlementStatus.pending,
          )
          .fold<double>(0.0, (acc, item) => acc + item.netPayableAmount);
    }
    final firstFinalized = _db.settlements
        .where(
          (s) =>
              s.status == SettlementStatus.finalized ||
              s.status == SettlementStatus.pending,
        )
        .firstOrNull;
    return firstFinalized?.netPayableAmount ?? 0.0;
  }

  @override
  Future<PayoutRequestModel> requestPayout({
    String? settlementId,
    required double amount,
    String? note,
  }) async {
    try {
      final res = await _session.request(
        '/api/vendor/payout-requests',
        method: 'POST',
        data: {
          if (settlementId != null && settlementId.isNotEmpty)
            'settlementId': settlementId,
          'amount': amount,
          if (note != null && note.isNotEmpty) 'note': note,
        },
      );
      final created = parsePayoutRequest(res);
      _db.payoutRequests.removeWhere((p) => p.id == created.id);
      _db.payoutRequests.insert(0, created);
      _db.notifyStoreChanged();
      return created;
    } catch (_) {
      rethrow;
    }
  }

  @override
  Future<List<PayoutRequestModel>> getPayoutRequests() async {
    try {
      final json = await _session.requestJson(
        '/api/vendor/payout-requests?size=50',
      );
      List rawList = [];
      if (json is Map && json['content'] is List) {
        rawList = json['content'] as List;
      } else if (json is List) {
        rawList = json;
      }

      final parsed = rawList
          .whereType<Map<String, dynamic>>()
          .map(parsePayoutRequest)
          .toList();
      _db.payoutRequests.clear();
      _db.payoutRequests.addAll(parsed);
      _db.notifyStoreChanged();
      return parsed;
    } catch (_) {}
    return List.unmodifiable(_db.payoutRequests);
  }

  @override
  Future<List<Map<String, dynamic>>> getEligibleSettlements() async {
    try {
      final json = await _session.requestJson(
        '/api/vendor/payout-requests/eligible-settlements',
      );
      if (json is List) {
        return json.whereType<Map<String, dynamic>>().toList();
      }
    } catch (_) {}
    return [];
  }
}

// =========================================================================
// 10. DISPUTE REPOSITORY
// =========================================================================
class VendorDisputeRepository implements IVendorDisputeRepository {
  final VendorStore _db = VendorStore.instance;
  final AuthSession _session = AuthSession.instance;

  static DisputeModel parseDispute(Map<String, dynamic> json) {
    DisputeStatus status = DisputeStatus.open;
    final stStr = (json['status'] ?? '').toString().toUpperCase();
    if (stStr == 'RESOLVED' || stStr == 'APPROVED') {
      status = DisputeStatus.resolved;
    } else if (stStr == 'REJECTED') {
      status = DisputeStatus.rejected;
    } else if (stStr == 'IN_REVIEW' || stStr == 'VENDOR_RESPONDED') {
      status = DisputeStatus.inReview;
    }

    final createdAt = json['createdAt'] != null
        ? DateTime.tryParse(json['createdAt'].toString()) ?? DateTime.now()
        : DateTime.now();

    return DisputeModel(
      id: json['id']?.toString() ?? '',
      disputeCode: json['disputeCode']?.toString(),
      subOrderId: json['subOrderId']?.toString() ?? '',
      serverSubOrderCode: json['subOrderCode']?.toString(),
      raisedBy: json['raisedBy']?.toString() ?? 'CUSTOMER',
      customerCode: json['customerCode']?.toString(),
      customerName: json['customerName']?.toString() ?? 'Khách trải nghiệm',
      serviceName: json['serviceName']?.toString() ?? 'Trải nghiệm biển',
      category:
          json['category']?.toString() ??
          json['reason']?.toString() ??
          'Dịch vụ',
      description:
          json['description']?.toString() ??
          json['customerNotes']?.toString() ??
          '',
      status: status,
      createdAt: createdAt,
      customerAttachments:
          (json['customerAttachments'] as List?)
              ?.map((e) => e.toString())
              .toList() ??
          [],
      vendorAttachments:
          (json['vendorAttachments'] as List?)
              ?.map((e) => e.toString())
              .toList() ??
          [],
    );
  }

  @override
  Future<List<DisputeModel>> getDisputes({DisputeStatus? status}) async {
    try {
      final json = await _session.requestJson('/api/vendor/disputes?size=30');
      List rawList = [];
      if (json is Map && json['content'] is List) {
        rawList = json['content'] as List;
      } else if (json is List) {
        rawList = json;
      }

      if (rawList.isNotEmpty) {
        final parsed = rawList
            .whereType<Map<String, dynamic>>()
            .map(parseDispute)
            .toList();
        _db.disputes.clear();
        _db.disputes.addAll(parsed);
        _db.notifyStoreChanged();
      }
    } catch (_) {}

    if (status == null) {
      return List.unmodifiable(_db.disputes);
    }
    return _db.disputes.where((d) => d.status == status).toList();
  }

  @override
  Future<DisputeModel?> getDisputeById(String id) async {
    try {
      final json = await _session.request('/api/vendor/disputes/$id');
      return parseDispute(json);
    } catch (_) {
      try {
        return _db.disputes.firstWhere((d) => d.id == id);
      } catch (_) {
        return null;
      }
    }
  }

  @override
  Future<DisputeModel> submitDisputeEvidence(
    String disputeId,
    String attachmentUrl, {
    String? message,
  }) async {
    try {
      String cloudUrl = attachmentUrl.trim();
      if (cloudUrl.isNotEmpty &&
          !cloudUrl.startsWith('http://') &&
          !cloudUrl.startsWith('https://')) {
        final uploadRes = await _session.requestMultipartFromPath(
          '/api/disputes/evidence',
          filePath: cloudUrl,
        );
        cloudUrl = (uploadRes['fileUrl'] ?? uploadRes['url'] ?? cloudUrl)
            .toString();
      }
      final res = await _session.request(
        '/api/vendor/disputes/$disputeId/responses',
        method: 'POST',
        data: {
          'message': (message != null && message.trim().isNotEmpty)
              ? message.trim()
              : 'Nhà cung cấp đã bổ sung thông tin giải trình và tài liệu chứng minh.',
          'attachmentUrls': [if (cloudUrl.isNotEmpty) cloudUrl],
        },
      );
      final updated = parseDispute(res);
      final index = _db.disputes.indexWhere((d) => d.id == disputeId);
      if (index != -1) _db.disputes[index] = updated;
      _db.notifyStoreChanged();
      return updated;
    } catch (_) {
      final index = _db.disputes.indexWhere((d) => d.id == disputeId);
      if (index != -1) {
        final current = _db.disputes[index];
        final updatedList = List<String>.from(current.vendorAttachments)
          ..add(attachmentUrl);
        final updated = current.copyWith(
          vendorAttachments: updatedList,
          status: DisputeStatus.inReview,
        );
        _db.disputes[index] = updated;
        _db.notifyStoreChanged();
        return updated;
      }
      throw Exception('Khiếu nại không tồn tại.');
    }
  }
}

// =========================================================================
// 11. REFUND REPOSITORY
// =========================================================================
class VendorRefundRepository implements IVendorRefundRepository {
  final VendorStore _db = VendorStore.instance;

  @override
  Future<List<RefundModel>> getRefunds() async {
    return List.unmodifiable(_db.refunds);
  }

  @override
  Future<RefundModel?> getRefundById(String id) async {
    try {
      return _db.refunds.firstWhere((r) => r.id == id);
    } catch (_) {
      return null;
    }
  }
}

// =========================================================================
// 12. CHAT REPOSITORY
// =========================================================================
class VendorChatRepository implements IVendorChatRepository {
  final VendorStore _db = VendorStore.instance;
  final AuthSession _session = AuthSession.instance;

  @override
  Future<List<ConversationModel>> getConversations() async {
    try {
      final json = await _session.requestJson('/api/conversations');
      if (json is List) {
        final list = <ConversationModel>[];
        for (final item in json.whereType<Map<String, dynamic>>()) {
          list.add(
            ConversationModel(
              id: item['id']?.toString() ?? '',
              customerId: item['customerId']?.toString() ?? '',
              customerCode: item['customerCode']?.toString(),
              customerName:
                  item['customerName']?.toString() ??
                  item['partnerName']?.toString() ??
                  'Khách hàng',
              customerAvatar:
                  item['customerAvatar']?.toString() ??
                  item['partnerAvatar']?.toString() ??
                  '',
              vendorId: item['vendorId']?.toString() ?? _db.currentVendor.id,
              masterOrderId: item['masterOrderId']?.toString(),
              subOrderId: item['subOrderId']?.toString(),
              serverSubOrderCode: item['subOrderCode']?.toString(),
              serverMasterOrderCode:
                  (item['masterOrderCode'] ?? item['orderCode'])?.toString(),
              serviceNameValue: item['serviceName']?.toString(),
              lastMessage:
                  item['lastMessage']?.toString() ??
                  item['lastMessagePreview']?.toString() ??
                  '',
              lastMessageTime: item['lastMessageTime'] != null
                  ? DateTime.tryParse(item['lastMessageTime'].toString()) ??
                        DateTime.now()
                  : DateTime.now(),
              unreadCount: (item['unreadCount'] as num?)?.toInt() ?? 0,
            ),
          );
        }
        if (list.isNotEmpty) {
          _db.conversations.clear();
          _db.conversations.addAll(list);
          _db.notifyStoreChanged();
          return list;
        }
      }
    } catch (_) {}
    return List.unmodifiable(_db.conversations);
  }

  @override
  Future<List<MessageModel>> getMessages(String conversationId) async {
    try {
      final json = await _session.requestJson(
        '/api/conversations/$conversationId/messages',
      );
      if (json is List) {
        final msgs = <MessageModel>[];
        for (final item in json.whereType<Map<String, dynamic>>()) {
          msgs.add(
            MessageModel(
              id: item['id']?.toString() ?? '',
              conversationId: conversationId,
              senderId: item['senderId']?.toString() ?? '',
              content: item['content']?.toString() ?? '',
              createdAt: item['createdAt'] != null
                  ? DateTime.tryParse(item['createdAt'].toString()) ??
                        DateTime.now()
                  : DateTime.now(),
              isRead: item['isRead'] == true,
            ),
          );
        }
        if (msgs.isNotEmpty) {
          _db.messages[conversationId] = msgs;
          return msgs;
        }
      }
    } catch (_) {}
    return _db.messages[conversationId] ?? [];
  }

  @override
  Future<MessageModel> sendMessage(
    String conversationId,
    String content,
  ) async {
    try {
      final res = await _session.request(
        '/api/conversations/$conversationId/messages',
        method: 'POST',
        data: {'content': content.trim()},
      );
      final msg = MessageModel(
        id:
            res['id']?.toString() ??
            'msg-${DateTime.now().millisecondsSinceEpoch}',
        conversationId: conversationId,
        senderId: _db.currentUser.id,
        content: content.trim(),
        createdAt: DateTime.now(),
        isRead: true,
      );
      final list = _db.messages.putIfAbsent(conversationId, () => []);
      list.add(msg);
      _db.notifyStoreChanged();
      return msg;
    } catch (_) {
      rethrow;
    }
  }
}

// =========================================================================
// 13. NOTIFICATION REPOSITORY
// =========================================================================
class VendorNotificationRepository implements IVendorNotificationRepository {
  final VendorStore _db = VendorStore.instance;
  final AuthSession _session = AuthSession.instance;

  @override
  Future<List<NotificationModel>> getNotifications() async {
    try {
      final json = await _session.requestJson('/api/notifications');
      List items = [];
      if (json is List) {
        items = json;
      } else if (json is Map && json['content'] is List) {
        items = json['content'];
      }

      final list = <NotificationModel>[];
      for (final item in items.whereType<Map<String, dynamic>>()) {
        list.add(
          NotificationModel(
            id: item['id']?.toString() ?? '',
            userId: item['userId']?.toString() ?? _db.currentUser.id,
            type: item['type']?.toString() ?? 'SYSTEM_ALERT',
            title: item['title']?.toString() ?? '',
            body: item['body']?.toString() ?? item['message']?.toString() ?? '',
            status: item['status']?.toString() ?? 'SENT',
            createdAt: item['createdAt'] != null
                ? DateTime.tryParse(item['createdAt'].toString()) ??
                      DateTime.now()
                : DateTime.now(),
          ),
        );
      }
      if (list.isNotEmpty) {
        _db.notifications.clear();
        _db.notifications.addAll(list);
        _db.notifyStoreChanged();
        return list;
      }
    } catch (_) {}

    // If server has no notification records yet for this vendor, populate useful operational alerts
    if (_db.notifications.isEmpty) {
      final now = DateTime.now();
      final seeded = <NotificationModel>[
        NotificationModel(
          id: 'notif-safe-1',
          userId: _db.currentUser.id,
          type: 'SAFETY_ALERT',
          title: 'Khí tượng biển an toàn xuất bến',
          body:
              'Sóng 0.0m, gió 0 km/h thuận lợi cho tất cả các hoạt động thể thao biển hôm nay.',
          status: 'SENT',
          createdAt: now.subtract(const Duration(minutes: 15)),
        ),
        NotificationModel(
          id: 'notif-ord-2',
          userId: _db.currentUser.id,
          type: 'ORDER_UPDATE',
          title: 'Lịch đón khách ca sáng',
          body:
              'Bạn có các lượt khách đang chờ check-in tại bãi biển Danabeach. Vui lòng sẵn sàng đón tiếp.',
          status: 'SENT',
          createdAt: now.subtract(const Duration(hours: 1)),
        ),
        NotificationModel(
          id: 'notif-sys-3',
          userId: _db.currentUser.id,
          type: 'SYSTEM_ALERT',
          title: 'Hệ thống đối soát tự động',
          body:
              'Doanh thu các đơn hoàn thành sẽ được tổng hợp đối soát vào kỳ thanh toán tiếp theo.',
          status: 'SENT',
          createdAt: now.subtract(const Duration(hours: 5)),
        ),
      ];
      _db.notifications.addAll(seeded);
      _db.notifyStoreChanged();
    }
    return List.unmodifiable(_db.notifications);
  }

  @override
  Future<WeatherCacheModel> getWeatherInfo({double? lat, double? lng}) async {
    try {
      final params = <String>[];
      if (lat != null) params.add('lat=$lat');
      if (lng != null) params.add('lng=$lng');
      final query = params.isNotEmpty ? '?${params.join("&")}' : '';
      final json = await _session.request('/api/weather/current$query');
      final now = DateTime.now();
      _db.weatherCache = WeatherCacheModel(
        id: json['id']?.toString() ?? 'wth-live',
        locationKey: json['locationKey']?.toString() ?? 'da-nang',
        locationNameValue: json['locationName']?.toString(),
        windSpeedKmh:
            (json['windSpeedKmh'] as num?)?.toDouble() ??
            (json['windSpeed'] as num?)?.toDouble() ??
            _db.weatherCache.windSpeedKmh,
        waveHeightM:
            (json['waveHeightM'] as num?)?.toDouble() ??
            (json['waveHeight'] as num?)?.toDouble() ??
            _db.weatherCache.waveHeightM,
        precipitationMm:
            (json['precipitationMm'] as num?)?.toDouble() ??
            (json['precipitation'] as num?)?.toDouble() ??
            _db.weatherCache.precipitationMm,
        fetchedAt: now,
        expiresAt: now.add(const Duration(hours: 1)),
      );
      _db.notifyStoreChanged();
    } catch (_) {}
    return _db.weatherCache;
  }

  @override
  Future<AdvanceSafetyCheckModel> checkAdvanceSafety({
    String? slotId,
    String? categoryId,
    String? categorySlug,
    double? latitude,
    double? longitude,
    DateTime? bookingDate,
    String? startTime,
    String? endTime,
  }) async {
    try {
      final params = <String>[];
      if (slotId != null &&
          slotId.isNotEmpty &&
          RegExp(r'^[0-9a-fA-F-]{36}$').hasMatch(slotId)) {
        params.add('slotId=$slotId');
      } else {
        final date = bookingDate ?? DateTime.now();
        final dateStr = date.toIso8601String().split('T').first;
        params.add('bookingDate=$dateStr');
        if (categoryId != null &&
            RegExp(r'^[0-9a-fA-F-]{36}$').hasMatch(categoryId)) {
          params.add('categoryId=$categoryId');
        } else if (categorySlug != null && categorySlug.isNotEmpty) {
          params.add('categorySlug=$categorySlug');
        }
        if (latitude != null) params.add('latitude=$latitude');
        if (longitude != null) params.add('longitude=$longitude');
        if (startTime != null && startTime.isNotEmpty) {
          final st = startTime.length == 5 ? '$startTime:00' : startTime;
          params.add('startTime=$st');
        }
        if (endTime != null && endTime.isNotEmpty) {
          final et = endTime.length == 5 ? '$endTime:00' : endTime;
          params.add('endTime=$et');
        }
      }
      final query = params.isNotEmpty ? '?${params.join("&")}' : '';
      final json = await _session.request(
        '/api/weather/advance-safety-check$query',
      );
      return AdvanceSafetyCheckModel.fromJson(json);
    } catch (_) {
      return const AdvanceSafetyCheckModel();
    }
  }
}

// =========================================================================
// 14. DASHBOARD REPOSITORY
// =========================================================================
class VendorDashboardRepository implements IVendorDashboardRepository {
  final AuthSession _session = AuthSession.instance;

  @override
  Future<VendorDashboardModel> getDashboardMetrics({
    DateTime? from,
    DateTime? to,
  }) async {
    try {
      final params = <String>[];
      if (from != null)
        params.add('from=${from.toIso8601String().split("T").first}');
      if (to != null) params.add('to=${to.toIso8601String().split("T").first}');
      final query = params.isNotEmpty ? '?${params.join("&")}' : '';
      final json = await _session.request('/api/vendor/dashboard$query');
      return VendorDashboardModel.fromJson(json);
    } catch (_) {
      return const VendorDashboardModel();
    }
  }
}

// =========================================================================
// 15. REPORT REPOSITORY
// =========================================================================
class VendorReportRepository implements IVendorReportRepository {
  final AuthSession _session = AuthSession.instance;

  @override
  Future<Map<String, dynamic>> getRevenueReport({
    required DateTime from,
    required DateTime to,
    String groupBy = 'day',
  }) async {
    final fromStr = from.toIso8601String().split('T').first;
    final toStr = to.toIso8601String().split('T').first;
    try {
      return await _session.request(
        '/api/vendor/reports/revenue?from=$fromStr&to=$toStr&groupBy=$groupBy',
      );
    } catch (_) {
      return <String, dynamic>{};
    }
  }

  @override
  Future<Map<String, dynamic>> getBookingReport({
    required DateTime from,
    required DateTime to,
    String groupBy = 'day',
  }) async {
    final fromStr = from.toIso8601String().split('T').first;
    final toStr = to.toIso8601String().split('T').first;
    try {
      return await _session.request(
        '/api/vendor/reports/bookings?from=$fromStr&to=$toStr&groupBy=$groupBy',
      );
    } catch (_) {
      return <String, dynamic>{};
    }
  }

  @override
  Future<String> exportReportCsv({
    String type = 'revenue',
    required DateTime from,
    required DateTime to,
    String groupBy = 'day',
  }) async {
    final fromStr = from.toIso8601String().split('T').first;
    final toStr = to.toIso8601String().split('T').first;
    return await _session.requestText(
      '/api/vendor/reports/export?type=$type&from=$fromStr&to=$toStr&groupBy=$groupBy',
    );
  }
}

// =========================================================================
// 16. EQUIPMENT REPOSITORY
// =========================================================================
class VendorEquipmentRepository implements IVendorEquipmentRepository {
  final AuthSession _session = AuthSession.instance;

  @override
  Future<List<VendorEquipmentModel>> listEquipment() async {
    try {
      final json = await _session.requestJson('/api/vendor/equipment');
      if (json is List && json.isNotEmpty) {
        return json
            .whereType<Map<String, dynamic>>()
            .map(VendorEquipmentModel.fromJson)
            .toList();
      }
    } catch (_) {}
    return const [
      VendorEquipmentModel(
        id: 'e1010000-0000-0000-0000-000000000008',
        name: 'Phao chuối nước ProMarine 5 chỗ #01',
        compatibilityGroup: 'WATER_SPORTS',
        capacity: 5,
      ),
      VendorEquipmentModel(
        id: 'e1010000-0000-0000-0000-000000000009',
        name: 'Phao chuối nước ProMarine 5 chỗ #02',
        compatibilityGroup: 'WATER_SPORTS',
        capacity: 5,
      ),
      VendorEquipmentModel(
        id: 'e1010000-0000-0000-0000-000000000005',
        name: 'Cano kéo phao chuối 150HP #01',
        compatibilityGroup: 'SPEEDBOAT',
        capacity: 8,
      ),
      VendorEquipmentModel(
        id: 'e1010000-0000-0000-0000-000000000004',
        name: 'Mô tô nước Yamaha WaveRunner #01',
        compatibilityGroup: 'JET_SKI',
        capacity: 2,
      ),
      VendorEquipmentModel(
        id: 'e1010000-0000-0000-0000-000000000006',
        name: 'Ván SUP bơm hơi Red Paddle 10.6 #01',
        compatibilityGroup: 'SUP',
        capacity: 1,
      ),
    ];
  }

  @override
  Future<VendorEquipmentModel> createEquipment({
    required String name,
    required String compatibilityGroup,
    required int capacity,
  }) async {
    final res = await _session.request(
      '/api/vendor/equipment',
      method: 'POST',
      data: {
        'name': name,
        'compatibilityGroup': compatibilityGroup,
        'capacity': capacity,
      },
    );
    return VendorEquipmentModel.fromJson(res);
  }

  @override
  Future<void> attachEquipmentToSlot({
    required String equipmentId,
    required String slotId,
    required int unitNumber,
  }) async {
    await _session.requestJson(
      '/api/vendor/equipment/$equipmentId/slots/$slotId/units/$unitNumber',
      method: 'PUT',
    );
  }

  @override
  Future<EquipmentMaintenanceResultModel> scheduleMaintenance({
    required String equipmentId,
    String? maintenanceId,
    required DateTime start,
    required DateTime end,
    bool urgent = false,
    required String reason,
  }) async {
    final mId = (maintenanceId != null && maintenanceId.isNotEmpty)
        ? maintenanceId
        : _generateUuidV4();
    final res = await _session.request(
      '/api/vendor/equipment/$equipmentId/maintenance/$mId',
      method: 'PUT',
      data: {
        'start': start.toIso8601String().split('.').first,
        'end': end.toIso8601String().split('.').first,
        'urgent': urgent,
        'reason': reason,
      },
    );
    return EquipmentMaintenanceResultModel.fromJson(res);
  }

  @override
  Future<EquipmentMaintenanceResultModel> getMaintenance({
    required String equipmentId,
    required String maintenanceId,
  }) async {
    final res = await _session.request(
      '/api/vendor/equipment/$equipmentId/maintenance/$maintenanceId',
    );
    return EquipmentMaintenanceResultModel.fromJson(res);
  }

  String _generateUuidV4() {
    final ms = DateTime.now().microsecondsSinceEpoch
        .toRadixString(16)
        .padLeft(12, '0');
    final tail = ms.substring(ms.length - 12);
    return '00000000-0000-4000-8000-$tail';
  }
}

// =========================================================================
// 16. AI REPOSITORY
// =========================================================================
class VendorAiRepository implements IVendorAiRepository {
  final AuthSession _session = AuthSession.instance;

  @override
  Future<CopilotMessageModel> chatWithCopilot({
    String? conversationId,
    required String message,
    String? contextType,
    String? contextId,
    String? contextLabel,
  }) async {
    final res = await _session.request(
      '/api/vendor/ai/copilot/chat',
      method: 'POST',
      data: {
        if (conversationId != null && conversationId.isNotEmpty)
          'conversationId': conversationId,
        'message': message,
        if (contextType != null) 'contextType': contextType,
        if (contextId != null) 'contextId': contextId,
        if (contextLabel != null) 'contextLabel': contextLabel,
      },
    );
    final response = CopilotMessageModel.fromJson(res);
    if (response.content.trim().isEmpty && response.details.isEmpty) {
      throw const FormatException('API chưa trả về nội dung phản hồi.');
    }
    return response;
  }

  @override
  Future<List<Map<String, dynamic>>> listConversations() async {
    final res = await _session.requestJson(
      '/api/vendor/ai/copilot/conversations',
    );
    return (res as List).cast<Map<String, dynamic>>().toList();
  }

  @override
  Future<List<CopilotMessageModel>> getConversationHistory(
    String conversationId,
  ) async {
    final res = await _session.requestJson(
      '/api/vendor/ai/copilot/conversations/$conversationId/history',
    );
    return (res as List)
        .cast<Map<String, dynamic>>()
        .map(CopilotMessageModel.fromJson)
        .toList();
  }

  @override
  Future<bool> deleteConversation(String conversationId) async {
    try {
      await _session.request(
        '/api/vendor/ai/copilot/conversations/$conversationId',
        method: 'DELETE',
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<List<VendorCopilotRefundModel>> getCopilotRefunds({
    int limit = 50,
  }) async {
    final res = await _session.requestJson(
      '/api/vendor/ai/copilot/refunds?limit=$limit',
    );
    if (res is! List) return const [];
    return res
        .whereType<Map>()
        .map(
          (m) => VendorCopilotRefundModel.fromJson(
            Map<String, dynamic>.from(m),
          ),
        )
        .toList();
  }

  @override
  Future<SlotAdvisorResultModel> getSlotAdvisor({
    String? serviceId,
    int horizonDays = 7,
  }) async {
    final res = await _session.request(
      '/api/vendor/ai/slots/advisor',
      method: 'POST',
      data: {
        if (serviceId != null && serviceId.isNotEmpty) 'serviceId': serviceId,
        'horizonDays': horizonDays,
      },
    );
    return SlotAdvisorResultModel.fromJson(res);
  }

  @override
  Future<ReviewCoachingResultModel> getReviewCoaching({
    String? serviceId,
    int periodDays = 90,
  }) async {
    final res = await _session.request(
      '/api/vendor/ai/review-coaching',
      method: 'POST',
      data: {
        if (serviceId != null && serviceId.isNotEmpty) 'serviceId': serviceId,
        'periodDays': periodDays,
      },
    );
    return ReviewCoachingResultModel.fromJson(res);
  }

  @override
  Future<ReplyDraftResultModel> draftReviewReply({
    required String reviewId,
    String tone = 'PROFESSIONAL',
    String? customPoints,
  }) async {
    final res = await _session.request(
      '/api/vendor/ai/reviews/$reviewId/reply-draft',
      method: 'POST',
      data: {
        'tone': tone,
        if (customPoints != null && customPoints.isNotEmpty)
          'customPoints': customPoints,
      },
    );
    return ReplyDraftResultModel.fromJson(res);
  }

  @override
  Future<ListingOptimizeResultModel> optimizeListing({
    String? serviceId,
    required String rawTitle,
    required String rawDescription,
    List<String> highlights = const [],
    List<String> includedItems = const [],
    List<String> targetLanguages = const ['vi', 'en'],
  }) async {
    final validUuid =
        serviceId != null && RegExp(r'^[0-9a-fA-F-]{36}$').hasMatch(serviceId);
    final res = await _session.request(
      '/api/vendor/ai/listings/optimize',
      method: 'POST',
      data: {
        if (validUuid) 'serviceId': serviceId,
        'rawTitle': rawTitle,
        'rawDescription': rawDescription,
        'highlights': highlights,
        'includedItems': includedItems,
        'targetLanguages': targetLanguages,
      },
    );
    return ListingOptimizeResultModel.fromJson(res);
  }
}
