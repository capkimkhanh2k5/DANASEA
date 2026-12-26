import 'package:mobile/core/theme/app_colors.dart';
import 'package:flutter/material.dart';
import '../../../../core/data/catalog_repository.dart';
import '../../../../core/models/danasea_models.dart';

class SaleRatings {
  final _catalog = CatalogRepository();
  final _services = <String, Future<ServiceModel>>{};
  void seed(Iterable<ServiceModel> services) {
    for (final s in services) {
      _services[s.id] = Future.value(s);
    }
  }

  Future<ServiceModel> forService(String id) =>
      _services.putIfAbsent(id, () => _catalog.summary(id));
}

class FlashSaleRating extends StatelessWidget {
  const FlashSaleRating({
    super.key,
    required this.serviceId,
    required this.ratings,
  });
  final String serviceId;
  final SaleRatings ratings;

  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: ratings.forService(serviceId),
    builder: (context, snapshot) {
      final service = snapshot.data;
      if (service == null ||
          service.id != serviceId ||
          service.ratingCount <= 0)
        return const SizedBox.shrink();
      return Row(
        children: [
          const Icon(Icons.star_rounded, size: 22, color: AppColors.iconRating),
          const SizedBox(width: 3),
          Flexible(
            child: Text(
              '${service.avgRating.toStringAsFixed(1)} (${service.ratingCount})',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.labelSmall,
            ),
          ),
        ],
      );
    },
  );
}
