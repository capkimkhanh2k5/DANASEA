// Repositories for DANASEA Vendor App
// Connected directly to unified Spring Boot REST backend APIs (/api/vendor/...)

import 'dart:io';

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
          isEmailVerified: profile['isEmailVerified'] == true,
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
// A repository belongs to the signed-in shop that created it. Check again
// on each store access, including writes after awaits and error fallbacks.
mixin _StoreScope {
  final int _revision = VendorStore.instance.revision;

  VendorStore get _db {
    final store = VendorStore.instance;
    if (_revision != store.revision) {
      throw AuthFailure('Phiên cửa hàng đã thay đổi.');
    }
    return store;
  }
}

class VendorProfileRepository with _StoreScope implements IVendorProfileRepository {
  final AuthSession _session;

  VendorProfileRepository({AuthSession? session})
      : _session = session ?? AuthSession.instance;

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
          orElse: () => _db.currentVendor.verificationStatus,
        ),
        badgeTier: VendorBadgeTier.fromApi(json['badgeTier']?.toString()),
        ratingAvg: (json['ratingAvg'] as num?)?.toDouble() ?? 0.0,
        ratingCount: (json['ratingCount'] as num?)?.toInt() ?? 0,
        createdAt: json['createdAt'] != null
            ? DateTime.tryParse(json['createdAt'].toString()) ??
                  _db.currentVendor.createdAt
            : _db.currentVendor.createdAt,
      );
      _db.currentVendor = vendor;
      _db.markRead('Hồ sơ', failed: false);
      _db.notifyStoreChanged();
      return vendor;
    } catch (_) {
      _db.markRead('Hồ sơ', failed: true);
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
  }) async {
    final data = <String, dynamic>{
      if (businessName != null) 'businessName': businessName,
      if (taxCode != null) 'taxCode': taxCode,
      if (address != null) 'address': address,
    };
    if (data.isNotEmpty) {
      final saved = await _session.request('/api/vendor/profile', method: 'PATCH', data: data);
      if (saved['id'] == null || data.keys.any((key) => saved[key] != data[key])) {
        throw AuthFailure('Chưa xác nhận thay đổi hồ sơ doanh nghiệp.');
      }
      _db.currentVendor = _db.currentVendor.copyWith(
        businessName: saved['businessName'] as String?,
        taxCode: saved['taxCode'] as String?,
        address: saved['address'] as String?,
      );
    }
    if (fullName != null || avatarUrl != null) {
      final userData = {
        if (fullName != null) 'fullName': fullName,
        if (avatarUrl != null) 'avatarUrl': avatarUrl,
      };
      final saved = await _session.request('/api/users/me', method: 'PATCH', data: userData);
      if (userData.keys.any((key) => saved[key] != userData[key])) {
        throw AuthFailure('Chưa xác nhận thay đổi thông tin người đại diện.');
      }
      _db.currentUser = _db.currentUser.copyWith(
        fullName: saved['fullName'] as String?,
        avatarUrl: saved['avatarUrl'] as String?,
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
    final data = {
      'bankName': bankName,
      'bankAccountNumber': bankAccountNumber,
      'bankAccountHolder': bankAccountHolder,
    };
    final saved = await _session.request(
      '/api/vendor/profile',
      method: 'PATCH',
      data: data,
    );
    if (saved['id'] == null ||
        (_db.currentVendor.id.isNotEmpty && saved['id'] != _db.currentVendor.id) ||
        data.keys.any((key) => saved[key] != data[key])) {
      throw AuthFailure('Chưa xác nhận thay đổi tài khoản ngân hàng.');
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
DocumentReviewStatus _documentStatus(Map<String, dynamic> data) {
  return switch (data['status']?.toString().toUpperCase()) {
    'APPROVED' => DocumentReviewStatus.approved,
    'PENDING' => DocumentReviewStatus.pending,
    'REJECTED' => DocumentReviewStatus.rejected,
    _ => throw AuthFailure('Trạng thái tài liệu không hợp lệ.'),
  };
}

DateTime? _documentDate(Map<String, dynamic> data) =>
    DateTime.tryParse((data['uploadedAt'] ?? data['createdAt'])?.toString() ?? '')?.toLocal();

String _documentUrl(Map<String, dynamic> data) {
  final url = (data['fileUrl'] ?? data['documentUrl'] ?? data['url'] ?? '').toString().trim();
  if ((data['id']?.toString().trim() ?? '').isEmpty || url.isEmpty) {
    throw AuthFailure('Thiếu thông tin tài liệu.');
  }
  return url;
}

class VendorDocumentRepository with _StoreScope implements IVendorDocumentRepository {
  final AuthSession _session = AuthSession.instance;

  @override
  Future<List<VendorDocumentModel>> getVendorDocuments() async {
    try {
      final json = await _session.requestJson('/api/vendor/documents');
      if (json is! List) throw AuthFailure('Dữ liệu danh sách không hợp lệ.');
      final docs = <VendorDocumentModel>[];
      for (final item in json.whereType<Map<String, dynamic>>()) {
        final docTypeStr = (item['documentType'] ?? item['docType'] ?? '')
            .toString()
            .toUpperCase();
        if (const {'WITHDRAWN', 'SUPERSEDED'}.contains(item['status'])) {
          continue;
        }
        final docType = VendorDocType.values.where((type) => type.dbValue == docTypeStr).firstOrNull;
        if (docType == null) continue;
        final status = _documentStatus(item);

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
            uploadedAt: _documentDate(item),
          ),
        );
      }
      _db.vendorDocuments.clear();
      _db.vendorDocuments.addAll(docs);
      _db.markRead('Giấy tờ', failed: false);
      _db.notifyStoreChanged();
      return docs;
    } catch (_) {
      _db.markRead('Giấy tờ', failed: true);
    }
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
    final status = _documentStatus(res);
    final uploaded = VendorDocumentModel(
      id: res['id'].toString(),
      vendorId: res['vendorId']?.toString() ?? _db.currentVendor.id,
      docType: docType,
      fileUrl: _documentUrl(res),
      status: status,
      fileName: res['fileName']?.toString() ?? fileName,
      fileSize: fileSize,
      uploadedAt: _documentDate(res),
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
class VendorServiceRepository with _StoreScope implements IVendorServiceRepository {
  final AuthSession _session;

  VendorServiceRepository({AuthSession? session})
      : _session = session ?? AuthSession.instance;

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
      durationMinutes: (json['durationMinutes'] as num?)?.toInt() ?? (json['duration'] as num?)?.toInt() ?? 0,
      capacityPerSlot: (json['capacityPerSlot'] as num?)?.toInt() ?? (json['capacity'] as num?)?.toInt() ?? 0,
      locationName: json['locationName']?.toString() ?? '',
      address: json['address']?.toString() ?? '',
      latitude: (json['latitude'] as num?)?.toDouble() ?? 0.0,
      longitude: (json['longitude'] as num?)?.toDouble() ?? 0.0,
      status: status,
      waiverContent: json['waiverContent']?.toString(),
      weatherSensitive: json['weatherSensitive'] == true,
      minWindKmh: (json['minWindKmh'] as num?)?.toDouble() ?? 0.0,
      maxWaveM: (json['maxWaveM'] as num?)?.toDouble() ?? 0.0,
      avgRating: (json['avgRating'] as num?)?.toDouble() ?? (json['averageRating'] as num?)?.toDouble() ?? 0.0,
      ratingCount: (json['ratingCount'] as num?)?.toInt() ?? (json['reviewCount'] as num?)?.toInt() ?? 0,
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
    final json = await _session.requestJson('/api/categories');
    if (json is! List) throw AuthFailure('Danh mục không hợp lệ.');
    final items = <String, CategoryModel>{};
    void visit(List nodes) {
      for (final node in nodes.cast<Map<String, dynamic>>()) {
        if (node['isActive'] == false) continue;
        final id = node['id'] as String;
        items[id] = CategoryModel(
          id: id,
          name: node['name'] as String,
          nameEn: node['nameEn'] as String? ?? '',
          slug: node['slug'] as String? ?? '',
          parentId: node['parentId'] as String?,
          iconUrl: node['iconUrl'] as String?,
        );
        visit(node['children'] as List? ?? const []);
      }
    }

    visit(json);
    _db.categories
      ..clear()
      ..addAll(items.values);
    _db.notifyStoreChanged();
    return List.unmodifiable(_db.categories);
  }

  @override
  Future<List<ServiceModel>> getServices() async {
    try {
      final json = await _session.requestJson('/api/vendor/services');
      if (json is! List) throw AuthFailure('Dữ liệu danh sách không hợp lệ.');
      final items = json
          .whereType<Map<String, dynamic>>()
          .map(parseService)
          .toList();
      _db.services.clear();
      _db.services.addAll(items);
      _db.markRead('Dịch vụ', failed: false);
      _db.notifyStoreChanged();
      return items;
    } catch (_) {
      _db.markRead('Dịch vụ', failed: true);
    }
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
    } on AuthFailure catch (error) {
      if (error.status == 404) return null;
      rethrow;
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
      if (created.id.isEmpty || created.categoryId != service.categoryId) {
        throw AuthFailure('Máy chủ chưa xác nhận dịch vụ và danh mục đã chọn.');
      }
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
          if (service.capacityPerSlot > 0)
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
      if (updated.id != service.id || updated.id.isEmpty ||
          (service.categoryId.isNotEmpty && updated.categoryId != service.categoryId)) {
        throw AuthFailure('Máy chủ chưa xác nhận cập nhật dịch vụ và danh mục.');
      }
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
    final (action, method) = switch (status) {
      ServiceStatus.pendingReview => ('submit', 'POST'),
      ServiceStatus.paused => ('pause', 'PATCH'),
      ServiceStatus.published => ('resume', 'PATCH'),
      _ => throw AuthFailure('Không thể chuyển sang trạng thái này.'),
    };
    final json = await _session.request(
      '/api/vendor/services/$serviceId/$action',
      method: method,
    );
    final updated = parseService(json);
    if (updated.id != serviceId || updated.status != status) {
      throw AuthFailure('Máy chủ chưa xác nhận trạng thái dịch vụ.');
    }
    _db.saveService(updated);
    return updated;
  }

  Future<String?> getServiceVideo(String serviceId) async {
    final data = await _session.request('/api/vendor/services/$serviceId');
    return data['videoUrl'] as String?;
  }

  Future<String> uploadServiceVideo(String serviceId, String filePath) async {
    final file = File(filePath);
    if (await file.length() > 30 * 1024 * 1024) {
      throw AuthFailure('Video tối đa 30 MB.');
    }
    final filename = file.uri.pathSegments.last;
    final contentType = switch (filename.split('.').last.toLowerCase()) {
      'mp4' || 'm4v' => 'video/mp4',
      'mov' => 'video/quicktime',
      'webm' => 'video/webm',
      _ => throw AuthFailure('Chọn video MP4, MOV hoặc WebM.'),
    };
    final data = await _session.requestMultipart(
      '/api/vendor/services/$serviceId/video',
      fileBytes: await file.readAsBytes(),
      filename: filename,
      contentType: contentType,
      retry: false,
    );
    final url = data['videoUrl'];
    if (url is! String || url.isEmpty) {
      throw AuthFailure('Máy chủ chưa xác nhận video dịch vụ.');
    }
    return url;
  }

  Future<void> deleteServiceVideo(String serviceId) async {
    await _session.requestJson(
      '/api/vendor/services/$serviceId/video',
      method: 'DELETE',
    );
  }

  Future<void> deleteService(String serviceId) async {
    await _session.requestJson(
      '/api/vendor/services/${Uri.encodeComponent(serviceId)}',
      method: 'DELETE',
    );
    _db.services.removeWhere((service) => service.serviceId == serviceId);
    _db.notifyStoreChanged();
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
    final json = await _session.requestJson(
      '/api/vendor/services/$serviceId/safety-documents',
    );
    if (json is! List) throw AuthFailure('Dữ liệu danh sách không hợp lệ.');
    final docs = <ServiceSafetyDocumentModel>[];
    for (final item in json.cast<Map<String, dynamic>>()) {
      final status = _documentStatus(item);
      final url = (item['fileUrl'] ?? item['url'] ?? '').toString();
      docs.add(
        ServiceSafetyDocumentModel(
          id: item['id']?.toString() ?? '',
          serviceId: serviceId,
          fileUrl: url,
          status: status,
          fileName: item['fileName']?.toString() ?? url.split('/').last,
          uploadedAt: _documentDate(item),
        ),
      );
    }
    _db.serviceSafetyDocs.removeWhere((d) => d.serviceId == serviceId);
    _db.serviceSafetyDocs.addAll(docs);
    _db.notifyStoreChanged();
    return docs;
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
    final status = _documentStatus(res);
    final url = _documentUrl(res);
    final doc = ServiceSafetyDocumentModel(
      id: res['id'].toString(),
      serviceId: serviceId,
      fileUrl: url,
      status: status,
      fileName: res['fileName']?.toString() ?? fileName,
      uploadedAt: _documentDate(res),
    );
    _db.serviceSafetyDocs.add(doc);
    _db.notifyStoreChanged();
    return doc;
  }

  String _safetyDocumentPath(ServiceSafetyDocumentModel doc) {
    if (doc.id.isEmpty || doc.serviceId.isEmpty ||
        doc.status == DocumentReviewStatus.approved) {
      throw AuthFailure('Không thể thay đổi chứng chỉ này.');
    }
    return '/api/vendor/services/${doc.serviceId}/safety-documents/${doc.id}';
  }

  @override
  Future<void> withdrawSafetyDocument(ServiceSafetyDocumentModel doc) =>
      _removeSafetyDocument(doc, delete: false);

  @override
  Future<void> deleteSafetyDocument(ServiceSafetyDocumentModel doc) =>
      _removeSafetyDocument(doc, delete: true);

  Future<void> _removeSafetyDocument(ServiceSafetyDocumentModel doc, {required bool delete}) async {
    final path = _safetyDocumentPath(doc);
    final res = await _session.request(
      delete ? path : '$path/withdraw',
      method: delete ? 'DELETE' : 'POST',
    );
    // Both endpoints return the withdrawn record.
    if (res['id'] != doc.id || res['serviceId'] != doc.serviceId ||
        res['status'] != 'WITHDRAWN') {
      throw AuthFailure('Máy chủ chưa xác nhận việc gỡ chứng chỉ.');
    }
  }

  @override
  Future<void> replaceSafetyDocument(ServiceSafetyDocumentModel doc, String filePath) async {
    final res = await _session.requestMultipartFromPath(
      '${_safetyDocumentPath(doc)}/replace',
      filePath: filePath,
    );
    if (res['serviceId'] != doc.serviceId || res['id'] == doc.id ||
        res['status'] != 'PENDING') {
      throw AuthFailure('Máy chủ chưa xác nhận chứng chỉ thay thế.');
    }
    _documentUrl(res);
  }

  Future<List<Map<String, String>>> getServiceImagesWithIds(
    String serviceId,
  ) async {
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
class VendorSlotRepository with _StoreScope implements IVendorSlotRepository {
  final AuthSession _session;

  VendorSlotRepository({AuthSession? session}) : _session = session ?? AuthSession.instance;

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
              'capacity': (u['capacity'] as num?)?.toInt(),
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
    final json = await _session.requestJson(
      '/api/vendor/services/$serviceId/slots',
    );
    if (json is! List) throw AuthFailure('Dữ liệu danh sách không hợp lệ.');
    final parsed = json
        .cast<Map<String, dynamic>>()
        .map((row) {
          if (DateTime.tryParse(row['date']?.toString() ?? '') == null) {
            throw AuthFailure('Ngày khởi hành không hợp lệ.');
          }
          return parseSlot(row);
        })
        .toList();
    _db.slots.removeWhere((s) => s.serviceId == serviceId);
    _db.slots.addAll(parsed);
    _db.notifyStoreChanged();
    return parsed;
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
                          'capacity': (u['capacity'] as num?)?.toInt(),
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
      if ((res['id']?.toString() ?? '').isEmpty ||
          (editing && (res['id'] != slot.id ||
              res['status'] != (slot.isBlocked ? 'CLOSED' : 'OPEN')))) {
        throw AuthFailure('Thiếu xác nhận lưu ca.');
      }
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
    final slot = await getSlotById(slotId);
    if (slot == null) throw AuthFailure('Khung giờ không tồn tại.');
    if (newCapacity < slot.bookedCount) {
      throw AuthFailure('Sức chứa không được nhỏ hơn số khách đã đặt (${slot.bookedCount}).');
    }
    final json = await _session.request(
      '/api/vendor/services/${slot.serviceId}/slots/$slotId',
      method: 'PATCH',
      data: {'capacity': newCapacity},
    );
    final saved = parseSlot(json);
    if (saved.id != slotId || saved.serviceId != slot.serviceId ||
        json['capacity'] != newCapacity) {
      throw AuthFailure('Máy chủ chưa xác nhận sức chứa.');
    }
    final index = _db.slots.indexWhere((s) => s.id == slotId);
    if (index >= 0) {
      _db.slots[index] = saved;
      _db.notifyStoreChanged();
    }
    return saved;
  }

  @override
  Future<ServiceSlotModel> toggleBlockSlot(String slotId, bool blocked) async {
    final current = _db.slots.where((s) => s.id == slotId).firstOrNull;
    if (current == null || slotId.isEmpty) {
      throw AuthFailure('Khung giờ không tồn tại.');
    }
    final res = await _session.request(
      '/api/vendor/services/${current.serviceId}/slots/$slotId',
      method: 'PATCH',
      data: {'status': blocked ? 'CLOSED' : 'OPEN'},
    );
    final status = res['status']?.toString().toUpperCase();
    if (res['id'] != slotId ||
        status != (blocked ? 'CLOSED' : 'OPEN')) {
      throw AuthFailure('Chưa xác nhận trạng thái ca.');
    }
    final updated = parseSlot({...res, 'serviceId': current.serviceId});
    final index = _db.slots.indexWhere((s) => s.id == slotId);
    if (index >= 0) {
      _db.slots[index] = updated;
      _db.notifyStoreChanged();
    }
    return updated;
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
    if (res['slotId'] != slotId ||
        DateTime.tryParse(res['cancelledAt']?.toString() ?? '') == null) {
      throw AuthFailure('Máy chủ chưa xác nhận hủy ca.');
    }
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
    } on AuthFailure catch (error) {
      if (error.status == 404) return null;
      rethrow;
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
    final json = await _session.requestJson(
      '/api/vendor/services/$serviceId/operating-schedule/exceptions',
    );
    if (json is! List) throw AuthFailure('Dữ liệu ngoại lệ không hợp lệ.');
    return json.cast<Map<String, dynamic>>()
        .map(OperatingScheduleExceptionModel.fromJson).toList();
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
class VendorOrderRepository with _StoreScope implements IVendorOrderRepository {
  final AuthSession _session;

  VendorOrderRepository({AuthSession? session}) : _session = session ?? AuthSession.instance;

  static SubOrderModel parseSubOrder(Map<String, dynamic> json) {
    SubOrderStatus status = SubOrderStatus.pending;
    final stStr = (json['status'] ?? json['bookingStatus'] ?? '')
        .toString()
        .toUpperCase();
    if (stStr == 'CONFIRMED' || stStr == 'CHECKED_IN') {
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
    final rawRate = (json['commissionRate'] as num?)?.toDouble();
    final commissionRate = rawRate != null && rawRate <= 1 ? rawRate * 100 : rawRate;
    final commissionAmount = (json['commissionAmount'] as num?)?.toDouble();
    final vendorPayout = (json['vendorPayoutAmount'] as num?)?.toDouble();

    final id = json['id']?.toString() ?? json['itemId']?.toString() ?? '';
    final masterId = json['masterOrderId']?.toString() ?? '';
    final slotDate =
        json['slotDate']?.toString() ??
        json['bookingDate']?.toString() ??
        'Chưa có ngày khởi hành';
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
      bookingItemId: (json['bookingItemId'] ?? json['itemId'])?.toString(),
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
      customerName: json['customerName']?.toString() ?? json['customerCode']?.toString() ?? 'Chưa có tên khách',
      customerPhone: json['customerPhone']?.toString() ?? '',
      customerEmail: customerEmail,
      serviceName:
          json['serviceName']?.toString() ?? json['serviceTitle']?.toString() ??
          VendorStore.instance.services.where((s) => s.serviceId == json['serviceId'])
              .firstOrNull?.nameVi ??
          json['serviceCode']?.toString() ?? 'Chưa có tên dịch vụ',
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
    final query =
        '?page=$page&size=$size${status != null ? '&status=$status' : ''}';
    final json = await _session.requestJson('/api/vendor/bookings$query');
    final rows = json is Map ? json['content'] : json;
    if (rows is! List) throw AuthFailure('Danh sách đặt chỗ không hợp lệ.');
    // A filtered booking page cannot replace the merged order list.
    return rows.cast<Map<String, dynamic>>().map(parseSubOrder).toList();
  }

  Future<List<Map<String, dynamic>>> _vendorPages(String resource) async {
    final rows = <Map<String, dynamic>>[];
    for (var page = 0; ; page++) {
      final data = await _session.requestJson('/api/vendor/$resource?page=$page&size=100');
      final items = data is Map ? data['content'] : data;
      if (items is! List) throw AuthFailure('Dữ liệu đơn hàng không hợp lệ.');
      rows.addAll(items.cast<Map<String, dynamic>>());
      if (items.isEmpty || data is! Map || page + 1 >= (data['totalPages'] ?? 1)) {
        return rows;
      }
    }
  }

  static List<SubOrderModel> mergeVendorOrders(
    List<Map<String, dynamic>> orders,
    List<Map<String, dynamic>> bookings,
  ) {
    final remaining = {for (final b in bookings) if (b['itemId'] != null) b['itemId']: b};
    final result = <SubOrderModel>[];
    for (final order in orders) {
      final booking = remaining.remove(order['bookingItemId']);
      final row = <String, dynamic>{
        ...?booking,
        for (final e in order.entries) if (e.value != null && e.value != '') e.key: e.value,
      };
      if (row['masterOrderStatus'] == 'CANCELLED') row['status'] = 'CANCELLED';
      result.add(parseSubOrder(row));
    }
    return result..addAll(remaining.values.map(parseSubOrder));
  }

  @override
  Future<List<SubOrderModel>> getSubOrders({
    SubOrderStatus? filterStatus,
  }) async {
    try {
      final pages = await Future.wait([
        for (final resource in ['orders', 'bookings'])
          _vendorPages(resource).then<List<Map<String, dynamic>>?>(
            (rows) => rows, onError: (_) => null,
          ),
      ]);
      if (pages.any((page) => page == null)) {
        throw AuthFailure('Không tải được danh sách đơn hàng.');
      }
      final orders = pages.first ?? <Map<String, dynamic>>[];
      // Limit concurrent detail requests when a vendor has many orders.
      for (var start = 0; start < orders.length; start += 6) {
        await Future.wait(orders.skip(start).take(6).map((row) async {
          final id = row['id'];
          if (id == null || (row['bookingItemId'] != null &&
              row['customerName'] != null && row['serviceName'] != null)) return;
          try {
            final detail = await _session.requestJson('/api/vendor/sub-orders/$id');
            if (detail is Map<String, dynamic> && detail['id'] == id &&
                detail['masterOrderId'] != null) {
              row.addAll(Map.of(detail)..removeWhere((_, value) => value == null || value == ''));
            }
          } on AuthFailure {
            // Retain the list response if a detail is unavailable.
          }
        }));
      }
      final parsed = mergeVendorOrders(orders, pages.last ?? const []);
      _db.subOrders.clear();
      _db.subOrders.addAll(parsed);
      _db.markRead('Đơn hàng', failed: false);
      _db.notifyStoreChanged();
    } catch (_) {
      _db.markRead('Đơn hàng', failed: true);
    }

    if (filterStatus == null) {
      return List.unmodifiable(_db.subOrders);
    }
    return _db.subOrders.where((o) => o.status == filterStatus).toList();
  }

  @override
  Future<SubOrderModel?> getSubOrderById(String subOrderId) async {
    final json = await _session.request('/api/vendor/sub-orders/$subOrderId');
    if (json['id'] != subOrderId || json['status'] == null) {
      throw AuthFailure('Thiếu trạng thái đơn hàng.');
    }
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

  @override
  Future<void> rejectSubOrder(String subOrderId, String reason) async {
    final itemId = _db.subOrders.where((o) => o.id == subOrderId).firstOrNull?.bookingItemId;
    if (itemId == null || itemId.isEmpty || reason.trim().isEmpty || reason.trim().length > 500) {
      throw AuthFailure('Thiếu mã lượt đặt hoặc lý do từ chối không hợp lệ.');
    }
    final response = await _session.request(
      '/api/vendor/bookings/$itemId/reject',
      method: 'PATCH',
      data: {'reason': reason.trim()},
    );
    // The server records a disruption. It may leave the order confirmed
    // while the customer chooses a refund or a new departure.
    if (response['id'] != subOrderId || response['status'] == null) {
      throw AuthFailure('Thiếu xác nhận của máy chủ.');
    }
  }

  Future<void> earlyDispatch({
    required String subOrderId,
    required String targetSlotId,
  }) async {
    await _session.requestJson(
      '/api/vendor/checkin/early-dispatch',
      method: 'POST',
      data: {'subOrderId': subOrderId, 'targetSlotId': targetSlotId},
      retry: false,
    );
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
class VendorReviewRepository with _StoreScope implements IVendorReviewRepository {
  VendorReviewRepository({AuthSession? session}) : _session = session ?? AuthSession.instance;

  final AuthSession _session;

  static ReviewModel parseReview(Map<String, dynamic> json) {
    return ReviewModel(
      id: json['id']?.toString() ?? '',
      subOrderId: json['subOrderId']?.toString() ?? '',
      customerId: json['customerId']?.toString() ?? '',
      customerName: json['customerName']?.toString() ?? 'Khách trải nghiệm',
      vendorId: json['vendorId']?.toString() ?? '',
      serviceId: json['serviceId']?.toString() ?? '',
      serviceName: json['serviceName']?.toString() ?? 'Trải nghiệm biển',
      rating: const {1, 2, 3, 4, 5}.contains(json['rating'])
          ? (json['rating'] as num).toInt()
          : throw const FormatException('Thiếu điểm đánh giá hợp lệ.'),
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

  Future<void> flagReview(String id, String reason) async {
    final result = await _session.request(
      '/api/reviews/${Uri.encodeComponent(id)}/flag',
      method: 'POST',
      data: {'reason': reason},
    );
    if (result['isFlagged'] != true) {
      throw AuthFailure('Máy chủ chưa xác nhận báo cáo đánh giá.');
    }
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
      } else {
        throw AuthFailure('Dữ liệu danh sách không hợp lệ.');
      }

      if (json is List || (json is Map && json['content'] is List)) {
        final parsed = rawList
            .whereType<Map<String, dynamic>>()
            .where((row) => const {1, 2, 3, 4, 5}.contains(row['rating']))
            .map(parseReview)
            .toList();
        _db.reviews.clear();
        _db.reviews.addAll(parsed);
        _db.markRead('Đánh giá', failed: false);
        _db.notifyStoreChanged();
      }
    } catch (_) {
      _db.markRead('Đánh giá', failed: true);
    }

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
class VendorVoucherRepository with _StoreScope implements IVendorVoucherRepository {
  final AuthSession _session;

  VendorVoucherRepository({AuthSession? session})
      : _session = session ?? AuthSession.instance;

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
      maxUses: (json['maxUses'] as num?)?.toInt() ?? 0,
      usedCount: (json['usedCount'] as num?)?.toInt() ?? 0,
      validFrom: DateTime.tryParse(json['validFrom']?.toString() ?? ''),
      validTo: DateTime.tryParse(json['validTo']?.toString() ?? ''),
      isActive: json['isActive'] != false,
    );
  }

  @override
  Future<List<DiscountCodeModel>> getVouchers() async {
    final revision = ++_db.voucherRevision;
    final items = <String, DiscountCodeModel>{};
    try {
      for (var page = 0; ; page++) {
        final response = await _session.requestJson(
          '/api/vendor/discount-codes?page=$page&size=30',
        );
        if (response is! Map || response['content'] is! List ||
            response['number'] != page || response['totalPages'] is! int) {
          throw AuthFailure('Trang mã giảm giá không hợp lệ.');
        }
        final rows = response['content'] as List;
        for (final row in rows.cast<Map<String, dynamic>>()) {
          final voucher = parseVoucher(row);
          if (voucher.id.isEmpty || voucher.code.isEmpty || row['usedCount'] is! int ||
              row['isActive'] is! bool) {
            throw AuthFailure('Thiếu thông tin sử dụng mã giảm giá.');
          }
          items[voucher.id] = voucher;
        }
        if (revision != _db.voucherRevision) return List.unmodifiable(_db.vouchers);
        if (page + 1 >= (response['totalPages'] as int)) break;
        if (rows.isEmpty) throw AuthFailure('Thiếu trang mã giảm giá.');
      }
      _db.vouchers
        ..clear()
        ..addAll(items.values);
      _db.markRead('Mã giảm giá', failed: false);
      _db.notifyStoreChanged();
      return List.unmodifiable(_db.vouchers);
    } catch (_) {
      if (revision == _db.voucherRevision) _db.markRead('Mã giảm giá', failed: true);
      rethrow;
    }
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
          'validFrom': voucher.validFrom?.toIso8601String(),
          'validTo': voucher.validTo?.toIso8601String(),
        },
      );
      final created = parseVoucher(res);
      _db.voucherRevision++;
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
          'validTo': voucher.validTo?.toIso8601String(),
          'isActive': voucher.isActive,
        },
      );
      final updated = parseVoucher(res);
      _db.voucherRevision++;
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
    final saved = await _session.request(
      '/api/vendor/discount-codes/$voucherId',
      method: 'PATCH',
      data: {'isActive': isActive},
    );
    if (saved['id'] != voucherId || saved['isActive'] != isActive) {
      throw AuthFailure('Chưa xác nhận trạng thái mã giảm giá.');
    }
    final updated = parseVoucher(saved);
    _db.voucherRevision++;
    final index = _db.vouchers.indexWhere((v) => v.id == voucherId);
    if (index >= 0) {
      _db.vouchers[index] = updated;
      _db.notifyStoreChanged();
    }
    return updated;
  }
}

// =========================================================================
// 9. SETTLEMENT REPOSITORY
// =========================================================================
class VendorSettlementRepository with _StoreScope implements IVendorSettlementRepository {
  final AuthSession _session = AuthSession.instance;

  static SettlementModel parseSettlement(Map<String, dynamic> json) {
    final lines = json['lineItems'];
    final included = lines is List ? lines.whereType<Map>().where((row) =>
        row['isExcluded'] != true && row['excluded'] != true &&
        row['subOrderId'] != null).map((row) => (
          id: row['subOrderId'].toString(),
          net: (row['netAmount'] as num?)?.toDouble(),
        )).toList() : null;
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
      orderCount: included?.map((o) => o.id).toSet().length ?? (json['orderCount'] as num?)?.toInt(),
      includedOrders: included,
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
      } else {
        throw AuthFailure('Dữ liệu đối soát không hợp lệ.');
      }

      final parsed = rawList
          .whereType<Map<String, dynamic>>()
          .map(parseSettlement)
          .toList();
      _db.settlements.clear();
      _db.settlements.addAll(parsed);
      _db.markRead('Đối soát', failed: false);
      _db.notifyStoreChanged();
    } catch (_) {
      _db.markRead('Đối soát', failed: true);
    }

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
    } on AuthFailure catch (error) {
      if (error.status == 404) return null;
      rethrow;
    }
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
      } else {
        throw AuthFailure('Dữ liệu danh sách không hợp lệ.');
      }

      final parsed = rawList
          .whereType<Map<String, dynamic>>()
          .map(parsePayoutRequest)
          .toList();
      _db.payoutRequests.clear();
      _db.payoutRequests.addAll(parsed);
      _db.markRead('Yêu cầu chi', failed: false);
      _db.notifyStoreChanged();
      return parsed;
    } catch (_) {
      _db.markRead('Yêu cầu chi', failed: true);
    }
    return List.unmodifiable(_db.payoutRequests);
  }

  @override
  Future<List<Map<String, dynamic>>> getEligibleSettlements() async {
    final json = await _session.requestJson(
      '/api/vendor/payout-requests/eligible-settlements',
    );
    if (json is! List) throw AuthFailure('Dữ liệu đối soát không hợp lệ.');
    return json.cast<Map<String, dynamic>>().toList();
  }
}

// =========================================================================
// 10. DISPUTE REPOSITORY
// =========================================================================
class VendorDisputeRepository with _StoreScope implements IVendorDisputeRepository {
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
      } else {
        throw AuthFailure('Dữ liệu danh sách không hợp lệ.');
      }

      if (json is List || (json is Map && json['content'] is List)) {
        final parsed = rawList
            .whereType<Map<String, dynamic>>()
            .map(parseDispute)
            .toList();
        _db.disputes.clear();
        _db.disputes.addAll(parsed);
        _db.markRead('Khiếu nại', failed: false);
        _db.notifyStoreChanged();
      }
    } catch (_) {
      _db.markRead('Khiếu nại', failed: true);
    }

    if (status == null) {
      return List.unmodifiable(_db.disputes);
    }
    return _db.disputes.where((d) => d.status == status).toList();
  }

  @override
  Future<DisputeModel> submitDisputeEvidence(
    String disputeId,
    String attachmentUrl, {
    String? message,
  }) async {
    String cloudUrl = attachmentUrl.trim();
    if (cloudUrl.isNotEmpty &&
        !cloudUrl.startsWith('http://') &&
        !cloudUrl.startsWith('https://')) {
      final uploadRes = await _session.requestMultipartFromPath(
        '/api/disputes/evidence',
        filePath: cloudUrl,
      );
      cloudUrl = (uploadRes['fileUrl'] ?? uploadRes['url'] ?? '').toString().trim();
      if (cloudUrl.isEmpty) throw const FormatException('Thiếu liên kết minh chứng.');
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
    if (updated.id != disputeId) throw const FormatException('Thiếu xác nhận giải trình.');
    final index = _db.disputes.indexWhere((d) => d.id == disputeId);
    if (index != -1) _db.disputes[index] = updated;
    _db.notifyStoreChanged();
    return updated;
  }
}

// =========================================================================
// 11. REFUND REPOSITORY
// =========================================================================
class VendorRefundRepository implements IVendorRefundRepository {
  static const historyLimit = 100;
  final AuthSession _session;

  VendorRefundRepository({AuthSession? session})
      : _session = session ?? AuthSession.instance;

  @override
  Future<List<RefundModel>> getRefunds() async {
    final rows = await _session.requestJson('/api/vendor/ai/copilot/refunds?limit=$historyLimit');
    if (rows is! List) throw AuthFailure('Dữ liệu hoàn tiền không hợp lệ.');
    return rows.cast<Map<String, dynamic>>().map((row) {
      final id = row['id'] as String;
      final subOrderId = row['subOrderId'] as String;
      if (id.isEmpty || subOrderId.isEmpty) {
        throw AuthFailure('Thiếu mã hoàn tiền hoặc mã đơn.');
      }
      return RefundModel(
        id: id,
        subOrderId: subOrderId,
        amount: (row['amount'] as num).toDouble(),
        refundPercentage: (row['refundPercentage'] as num?)?.toDouble(),
        reason: RefundReason.values.firstWhere((r) => r.dbValue == row['reason']),
        status: RefundStatus.values.firstWhere((s) => s.dbValue == row['status']),
        serviceName: row['serviceTitle'] as String?,
        createdAt: DateTime.tryParse(row['createdAt']?.toString() ?? ''),
        processedAt: DateTime.tryParse(row['processedAt']?.toString() ?? ''),
      );
    }).toList();
  }

  @override
  Future<RefundModel?> getRefundById(String id) async {
    return (await getRefunds()).where((r) => r.id == id).firstOrNull;
  }
}

// =========================================================================
// 12. CHAT REPOSITORY
// =========================================================================
class VendorChatRepository with _StoreScope implements IVendorChatRepository {
  final AuthSession _session;

  VendorChatRepository({AuthSession? session}) : _session = session ?? AuthSession.instance;

  @override
  Future<String> openForOrder(String masterOrderId) async {
    if (masterOrderId.trim().isEmpty) throw AuthFailure('Thiếu mã đơn hàng.');
    final result = await _session.request(
      '/api/conversations',
      method: 'POST',
      data: {'masterOrderId': masterOrderId},
    );
    final id = result['id']?.toString() ?? '';
    if (result['masterOrderId'] != masterOrderId || id.isEmpty ||
        (_db.currentVendor.id.isNotEmpty && result['vendorId'] != _db.currentVendor.id)) {
      throw AuthFailure('Hội thoại không khớp với đơn hàng.');
    }
    return id;
  }

  @override
  Future<List<ConversationModel>> getConversations() async {
    try {
      final page = await _session.requestJson('/api/conversations');
      final json = page is Map ? page['content'] : page;
      if (json is! List) throw AuthFailure('Dữ liệu danh sách không hợp lệ.');
      final list = <ConversationModel>[];
      for (final item in json.whereType<Map<String, dynamic>>()) {
        final last = item['lastMessage'];
        final time = DateTime.tryParse(
          ((last is Map ? last['createdAt'] : null) ?? item['updatedAt'] ?? item['createdAt'] ?? '').toString(),
        );
        if (time == null || (item['id'] ?? '').toString().isEmpty) continue;
        final masterId = item['masterOrderId']?.toString();
        final orders = _db.subOrders.where((o) => masterId != null && masterId.isNotEmpty &&
            o.masterOrderId == masterId && (item['vendorId'] == null || item['vendorId'] == o.vendorId));
        final linked = orders.length == 1 ? orders.single : null;
        list.add(
          ConversationModel(
            id: item['id']?.toString() ?? '',
            customerId: item['customerId']?.toString() ?? '',
            customerCode: item['customerCode']?.toString(),
            customerName:
                item['customerName']?.toString() ??
                item['partnerName']?.toString() ??
                linked?.customerName ?? 'Khách hàng',
            customerAvatar:
                item['customerAvatar']?.toString() ??
                item['partnerAvatar']?.toString() ??
                '',
            vendorId: item['vendorId']?.toString() ?? _db.currentVendor.id,
            masterOrderId: item['masterOrderId']?.toString(),
            subOrderId: item['subOrderId']?.toString() ?? linked?.id,
            serverSubOrderCode: item['subOrderCode']?.toString() ?? linked?.serverSubOrderCode,
            serverMasterOrderCode:
                (item['masterOrderCode'] ?? item['orderCode'])?.toString(),
            serviceNameValue: item['serviceName']?.toString() ?? linked?.serviceName,
            lastMessage: (last is Map ? last['content'] : last)?.toString() ?? '',
            lastMessageTime: time.toLocal(),
            unreadCount: (item['unreadCount'] as num?)?.toInt() ?? 0,
          ),
        );
      }
      _db.conversations.clear();
      _db.conversations.addAll(list);
      _db.markRead('Tin nhắn', failed: false);
      _db.notifyStoreChanged();
      return list;
    } catch (_) {
      _db.markRead('Tin nhắn', failed: true);
    }
    return List.unmodifiable(_db.conversations);
  }

  static MessageModel parseMessage(String conversationId, Map<String, dynamic> row) {
    final created = DateTime.tryParse(row['createdAt']?.toString() ?? '');
    if (created == null || row['conversationId'] != conversationId ||
        (row['id'] ?? '').toString().isEmpty || (row['senderId'] ?? '').toString().isEmpty ||
        row['content'] is! String) {
      throw AuthFailure('Tin nhắn không hợp lệ.');
    }
    return MessageModel(
      id: row['id'].toString(),
      conversationId: conversationId,
      senderId: row['senderId'].toString(),
      content: row['content'] as String,
      attachmentUrl: row['attachmentUrl']?.toString(),
      createdAt: created.toLocal(),
      isRead: row['isRead'] == true,
    );
  }

  @override
  Future<List<MessageModel>> getMessages(String conversationId) async {
    const pageSize = 50;
    final path = '/api/conversations/${Uri.encodeComponent(conversationId)}/messages';
    final messages = <MessageModel>[];
    int? afterSequence;
    while (true) {
      final cursor = afterSequence == null ? '' : '&afterSequence=$afterSequence';
      final json = await _session.requestJson('$path?size=$pageSize$cursor');
      if (json is! List) throw AuthFailure('Không tải được hội thoại.');
      final rows = json.cast<Map<String, dynamic>>();
      messages.addAll(rows.map((row) => parseMessage(conversationId, row)));
      if (rows.length < pageSize) break;
      final next = rows.last['sequence'];
      if (next is! int || next <= (afterSequence ?? 0)) {
        throw AuthFailure('Thứ tự tin nhắn không hợp lệ.');
      }
      afterSequence = next;
    }
    _db.messages[conversationId] = messages;
    _db.notifyStoreChanged();
    return messages;
  }

  @override
  Future<MessageModel> sendMessage(
    String conversationId,
    String content, {
    String? attachmentUrl,
  }) async {
    final res = await _session.request(
      '/api/conversations/$conversationId/messages',
      method: 'POST',
      data: {'content': content.trim(), if (attachmentUrl != null) 'attachmentUrl': attachmentUrl},
    );
    final msg = parseMessage(conversationId, res);
    final list = _db.messages.putIfAbsent(conversationId, () => []);
    if (!list.any((item) => item.id == msg.id)) list.add(msg);
    _db.notifyStoreChanged();
    return msg;
  }
}

// =========================================================================
// 13. NOTIFICATION REPOSITORY
// =========================================================================
class VendorNotificationRepository with _StoreScope implements IVendorNotificationRepository {
  final AuthSession _session;

  VendorNotificationRepository({AuthSession? session}) : _session = session ?? AuthSession.instance;

  @override
  Future<void> markRead({String? notificationId}) async {
    if (notificationId != null && notificationId.trim().isEmpty) {
      throw AuthFailure('Mã thông báo không hợp lệ.');
    }
    final result = await _session.request(
      notificationId == null
          ? '/api/notifications/read-all'
          : '/api/notifications/${Uri.encodeComponent(notificationId)}/read',
      method: 'PATCH',
    );
    final count = result['updatedCount'];
    final confirmed = notificationId == null
        ? count is int && count >= 0
        : result['id'] == notificationId &&
            (result['status'] == 'READ' || result['isRead'] == true || result['read'] == true);
    if (!confirmed) throw AuthFailure('Chưa xác nhận trạng thái đã đọc.');
    await getNotifications();
  }

  @override
  Future<List<NotificationModel>> getNotifications() async {
    final json = await _session.requestJson('/api/notifications');
    List items = [];
    if (json is List) {
      items = json;
    } else if (json is Map && json['content'] is List) {
      items = json['content'];
    }

    if (json is! List && (json is! Map || json['content'] is! List)) {
      throw AuthFailure('Danh sách thông báo không hợp lệ.');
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
          relatedEntityType: item['relatedEntityType']?.toString(),
          relatedEntityId: item['relatedEntityId']?.toString(),
          status: item['isRead'] == true || item['read'] == true
              ? 'READ'
              : item['status']?.toString() ?? 'SENT',
          createdAt: item['createdAt'] != null
              ? DateTime.tryParse(item['createdAt'].toString()) ??
                    DateTime.now()
              : DateTime.now(),
        ),
      );
    }
    _db.notifications.clear();
    _db.notifications.addAll(list);
    _db.notifyStoreChanged();
    return List.unmodifiable(_db.notifications);
  }

  @override
  Future<WeatherCacheModel> getWeatherInfo({double? lat, double? lng}) async {
    final params = <String>[];
    if (lat != null) params.add('lat=$lat');
    if (lng != null) params.add('lng=$lng');
    final query = params.isNotEmpty ? '?${params.join("&")}' : '';
    final json = await _session.request('/api/weather/current$query');
    final weather = json['weather'] is Map ? json['weather'] as Map : json;
    final marine = json['marine'] is Map ? json['marine'] as Map : json;
    final wind = weather['windSpeedKmh'] ?? weather['windSpeed'];
    final waves = marine['waveHeightM'] ?? marine['waveHeight'];
    if (wind is! num || waves is! num || json['stale'] == true) {
      throw const FormatException('Thiếu số liệu gió hoặc sóng hiện tại');
    }
    final now = DateTime.tryParse(json['fetchedAt']?.toString() ?? '')?.toLocal();
    if (now == null) {
      throw const FormatException('Thiếu thời điểm quan trắc.');
    }
    _db.weatherCache = WeatherCacheModel(
      id: json['id']?.toString() ?? 'wth-live',
      locationKey: json['locationKey']?.toString() ?? 'da-nang',
      locationNameValue: json['locationName']?.toString(),
      windSpeedKmh: wind.toDouble(),
      waveHeightM: waves.toDouble(),
      precipitationMm: ((weather['precipitationMm'] ?? weather['precipitation']) as num?)
              ?.toDouble() ?? _db.weatherCache.precipitationMm,
      fetchedAt: now,
      expiresAt: now.add(const Duration(hours: 1)),
    );
    _db.notifyStoreChanged();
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
    final params = <String>[];
    if (from != null)
      params.add('from=${from.toIso8601String().split("T").first}');
    if (to != null) params.add('to=${to.toIso8601String().split("T").first}');
    final query = params.isNotEmpty ? '?${params.join("&")}' : '';
    final json = await _session.request('/api/vendor/dashboard$query');
    return VendorDashboardModel.fromJson(json);
  }
}

// =========================================================================
// 15. REPORT REPOSITORY
// =========================================================================
class VendorReportRepository implements IVendorReportRepository {
  VendorReportRepository({AuthSession? session}) : _session = session ?? AuthSession.instance;

  final AuthSession _session;

  Future<Map<String, dynamic>> getBreakdownReport(DateTime from, DateTime to) =>
      _getReport('breakdown', from, to);

  Future<Map<String, dynamic>> getCashflowReport(DateTime from, DateTime to) =>
      _getReport('cashflow', from, to);

  Future<Map<String, dynamic>> _getReport(
    String report,
    DateTime from,
    DateTime to,
  ) {
    final path = Uri(
      path: '/api/vendor/reports/$report',
      queryParameters: {
        'from': from.toIso8601String().split('T').first,
        'to': to.toIso8601String().split('T').first,
      },
    );
    return _session.request(path.toString());
  }

  @override
  Future<Map<String, dynamic>> getRevenueReport({
    required DateTime from,
    required DateTime to,
    String groupBy = 'day',
  }) async {
    final fromStr = from.toIso8601String().split('T').first;
    final toStr = to.toIso8601String().split('T').first;
    return await _session.request(
      '/api/vendor/reports/revenue?from=$fromStr&to=$toStr&groupBy=$groupBy',
    );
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
  VendorEquipmentRepository({AuthSession? session}) : _session = session ?? AuthSession.instance;

  final AuthSession _session;

  @override
  Future<List<VendorEquipmentModel>> listEquipment() async {
    final json = await _session.requestJson('/api/vendor/equipment');
    if (json is! List) throw const FormatException('Thiếu dữ liệu thiết bị.');
    return json.cast<Map<String, dynamic>>().map(VendorEquipmentModel.fromJson).toList();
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

  Future<void> detachEquipmentFromSlot({
    required String equipmentId,
    required String slotId,
    required int unitNumber,
  }) async {
    await _session.requestJson(
      '/api/vendor/equipment/$equipmentId/slots/$slotId/units/$unitNumber',
      method: 'DELETE',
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
  final AuthSession _session;
  VendorAiRepository({AuthSession? session}) : _session = session ?? AuthSession.instance;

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

  Future<void> renameConversation(
    String id, {
    String? title,
  }) async {
    await _session.requestJson(
      '/api/vendor/ai/copilot/conversations/${Uri.encodeComponent(id)}',
      method: 'PATCH',
      data: {
        if (title != null) 'title': title,
      },
    );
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
    if (res is! List) throw AuthFailure('Dữ liệu hoàn tiền không hợp lệ.');
    return res.cast<Map<String, dynamic>>().map((row) {
      if (row['amount'] is! num || (row['id'] ?? '').toString().isEmpty) {
        throw AuthFailure('Thiếu mã hoặc số tiền hoàn.');
      }
      return VendorCopilotRefundModel.fromJson(row);
    }).toList();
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

  Future<List<Map<String, dynamic>>> getReviewCoachingHistory() async {
    final result = await _session.requestJson('/api/vendor/ai/review-coaching/history');
    if (result is! List) throw AuthFailure('Dữ liệu lịch sử không hợp lệ.');
    return result.whereType<Map<String, dynamic>>().toList();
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
