import '../auth/auth_session.dart';
import '../models/danasea_models.dart';

class CatalogPage {
  final List<ServiceModel> items;
  final int page;
  final int total;
  const CatalogPage(this.items, this.page, this.total);
}

class CatalogRepository {
  CatalogRepository({AuthSession? session})
    : session = session ?? AuthSession.instance;
  final AuthSession session;

  Future<List<CategoryModel>> categories() async {
    final json = await session.requestJson('/api/categories');
    if (json is! List) throw AuthFailure('Dữ liệu máy chủ không hợp lệ.');
    final result = <CategoryModel>[];
    void visit(List nodes) {
      for (final node in nodes) {
        final map = node as Map<String, dynamic>;
        if (map['isActive'] == false) continue;
        result.add(
          CategoryModel(
            id: map['id'] as String,
            name: map['name'] as String,
            nameEn: map['nameEn'] as String? ?? '',
            slug: map['slug'] as String? ?? '',
            parentId: map['parentId'] as String?,
            iconUrl: map['iconUrl'] as String?,
          ),
        );
        visit(map['children'] as List? ?? []);
      }
    }

    visit(json);
    return result;
  }

  Future<List<FlashSaleModel>> flashSales() async {
    final json = await session.requestJson('/api/flash-sales/active');
    if (json is! List) throw AuthFailure('Dữ liệu ưu đãi không hợp lệ.');
    return json
        .cast<Map<String, dynamic>>()
        .map(FlashSaleModel.fromJson)
        .where((sale) => sale.availability.toUpperCase() == 'AVAILABLE' && sale.purchaseLimit > 0)
        .toList();
  }

  Future<CatalogPage> search({
    String? keyword,
    String? categoryId,
    int? maxPrice,
    int page = 0,
    int size = 20,
    String? sortBy,
    String? badgeTier,
    bool? onSale,
    DateTime? date,
    int? guests,
  }) async {
    final query = <String, String>{
      if (date != null) 'date': date.toIso8601String().split('T').first,
      if (guests != null && guests > 0) 'guests': '$guests',
      'page': '$page',
      'size': '$size',
      if (keyword != null && keyword.trim().isNotEmpty)
        'keyword': keyword.trim(),
      'categoryId': ?categoryId,
      if (maxPrice != null) 'maxPrice': '$maxPrice',
      if (sortBy != null && sortBy.trim().isNotEmpty) 'sortBy': sortBy.trim(),
      if (badgeTier != null && badgeTier.trim().isNotEmpty)
        'badgeTier': badgeTier.trim(),
      if (onSale == true) 'onSale': 'true',
    };
    final path = Uri(path: '/api/services', queryParameters: query).toString();
    final json = await session.request(path);
    if (json['content'] is! List || json['totalElements'] is! num) {
      throw AuthFailure('Dữ liệu máy chủ không hợp lệ.');
    }
    return CatalogPage(
      (json['content'] as List)
          .map((e) => serviceFromJson(e as Map<String, dynamic>))
          .toList(),
      (json['page'] as num).toInt(),
      (json['totalElements'] as num).toInt(),
    );
  }

  Future<ServiceModel> summary(String id) async => serviceFromJson(
    await session.request('/api/services/${Uri.encodeComponent(id)}'),
  );

  Future<ServiceModel> detail(String id) async {
    final service = await summary(id);
    return service.copyWith(catalogSlots: await slotsForService(service));
  }

  Future<List<CatalogSlot>> slotsForService(ServiceModel service) async {
    final id = service.id;
    return service.options.isEmpty
        ? await slots(id)
        : (await Future.wait(
            service.options.map((option) => slots(id, optionId: option.id)),
          )).expand((items) => items).toList();
  }

  Future<List<CatalogSlot>> slots(String id, {String? optionId}) async {
    final path = '/api/services/${Uri.encodeComponent(id)}/slots';
    final query = optionId == null
        ? ''
        : '?${Uri(queryParameters: {'optionId': optionId}).query}';
    final json = await session.requestJson('$path$query', authenticated: false);
    if (json is! List) throw AuthFailure('Dữ liệu máy chủ không hợp lệ.');
    return json.map((item) {
      if (item is! Map<String, dynamic> ||
          item['slotId'] is! String ||
          item['date'] is! String ||
          item['startTime'] is! String ||
          item['endTime'] is! String ||
          item['availablePaxOrPackages'] is! num ||
          item['bookable'] is! bool) {
        throw AuthFailure('Dữ liệu máy chủ không hợp lệ.');
      }
      return CatalogSlot(
        id: item['slotId'] as String,
        optionId: item['optionId'] as String? ?? optionId,
        date: item['date'] as String,
        startTime: item['startTime'] as String,
        endTime: item['endTime'] as String,
        availableCapacity: (item['availablePaxOrPackages'] as num).toInt(),
        maxPaxPerPackage: (item['maxPaxPerPackage'] as num?)?.toInt(),
        price: item['price'] as num?,
        pricingUnit: item['pricingUnit'] as String?,
        bookable: item['bookable'] as bool,
      );
    }).toList();
  }

  static ServiceModel serviceFromJson(Map<String, dynamic> json) {
    num number(String key) => json[key] is num ? json[key] as num : 0;
    final rawAddress = (json['address'] as String? ?? '').trim();
    final rawLocation = (json['locationName'] as String? ??
            json['locationDisplay'] as String? ??
            rawAddress)
        .trim();
    final address = rawAddress.isNotEmpty ? rawAddress : rawLocation;
    final location = rawLocation.isNotEmpty ? rawLocation : address;
    final primary = json['primaryImageUrl'] as String?;
    final duration = (json['duration'] as num? ??
            json['durationMinutes'] as num? ??
            0)
        .toInt();
    final basePrice = number('price').round();
    final flashSales = (json['flashSales'] as List? ?? [])
        .whereType<Map>()
        .map((m) => FlashSaleModel.fromJson(Map<String, dynamic>.from(m)))
        .toList();
    final vendorPromotions = (json['vendorPromotions'] as List? ?? [])
        .whereType<Map>()
        .map(
          (m) => PublicVendorPromotionModel.fromJson(
            Map<String, dynamic>.from(m),
          ),
        )
        .where((p) => p.code.trim().isNotEmpty)
        .toList();

    return ServiceModel(
      id: json['id'] as String,
      serviceCode: (json['serviceCode'] ?? json['displayCode'])?.toString(),
      options: (json['options'] as List? ?? [])
          .cast<Map<String, dynamic>>()
          .where((option) => option['status'] == 'ACTIVE')
          .map(
            (option) => CatalogOption(
              id: option['id'] as String,
              name: option['name'] as String,
              price: num.tryParse(option['price']?.toString() ?? ''),
            ),
          )
          .toList(),
      name: json['name'] as String,
      vendorId: json['vendorId'] as String? ?? '',
      vendorName: json['businessName'] as String? ?? '',
      vendorBadge: switch (json['vendorBadgeTier'] ?? json['badgeTier']) {
        'VERIFIED' => VendorBadgeTier.verified,
        'TOP_RATED' => VendorBadgeTier.topRated,
        _ => VendorBadgeTier.none,
      },
      categoryId: json['categoryId'] as String? ?? '',
      categoryName: json['categoryName'] as String? ?? '',
      slug: json['slug'] as String? ?? '',
      description:
          (json['description'] ?? json['shortDescription'] ?? '') as String,
      price: basePrice,
      basePrice: basePrice,
      durationMinutes: duration,
      capacityPerSlot: number('capacity').toInt(),
      locationName: location,
      address: address,
      latitude: number('latitude').toDouble(),
      longitude: number('longitude').toDouble(),
      waiverContent: json['waiverContent'] as String? ?? '',
      participantConditions: json['participantConditions'] as String? ?? '',
      refundPolicy: json['refundPolicy'] as String? ?? '',
      cancellationPolicy: json['cancellationPolicy'] as String? ?? '',
      safetyRules: json['safetyRules'] as String? ?? '',
      waiverRequired: json['waiverRequired'] as bool?,
      availableSlots: (json['availableSlots'] as List? ?? [])
          .whereType<String>()
          .toList(),
      catalogSlots: (json['slots'] as List? ?? [])
          .whereType<Map>()
          .map(
            (slot) => CatalogSlot(
              id: slot['slotId'] as String? ?? '',
              slotCode: (slot['slotCode'] ?? slot['displayCode'])?.toString(),
              optionId: slot['optionId']?.toString(),
              date: slot['date'] as String? ?? '',
              startTime: slot['startTime'] as String? ?? '',
              endTime: slot['endTime'] as String? ?? '',
              availableCapacity: (slot['availableCapacity'] as num?)?.toInt(),
              price: slot['price'] as num?,
              pricingUnit: slot['pricingUnit'] as String?,
              maxPaxPerPackage: (slot['maxPaxPerPackage'] as num?)?.toInt(),
              bookable: slot['bookable'] == true,
            ),
          )
          .toList(),
      flashSales: flashSales,
      vendorPromotions: vendorPromotions,
      weatherSensitive: switch (json['weatherSensitive']) {
        bool value => value,
        _ => null,
      },
      avgRating: number('averageRating').toDouble(),
      ratingCount: number('reviewCount').toInt(),
      viewCount: number('viewCount').toInt(),
      imageUrls: json['imageUrls'] is List
          ? (json['imageUrls'] as List)
                .whereType<String>()
                .where((s) => s.isNotEmpty)
                .toList()
          : [if (primary != null && primary.isNotEmpty) primary],
    );
  }
}
