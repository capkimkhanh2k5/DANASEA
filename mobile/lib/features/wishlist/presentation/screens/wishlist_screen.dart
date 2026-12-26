import 'package:mobile/core/widgets/feedback_dialog.dart';
import 'package:mobile/shared/widgets/missing_service_image.dart';
import 'package:flutter/material.dart';
import 'package:mobile/core/l10n/app_localizations.dart';
import '../../../../core/data/catalog_repository.dart';
import '../../../../core/data/library_store.dart';
import '../../../../core/models/danasea_models.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';
import '../../../../shared/widgets/app_pill_button.dart';
import '../../../experience_detail/presentation/screens/catalog_detail_screen.dart';

class WishlistScreen extends StatefulWidget {
  final VoidCallback? onExplore;
  final LibraryStore? store;

  const WishlistScreen({super.key, this.onExplore, this.store});

  @override
  State<WishlistScreen> createState() => _WishlistScreenState();
}

class _WishlistScreenState extends State<WishlistScreen> {
  late final LibraryStore store;
  final CatalogRepository _catalog = CatalogRepository();
  final Map<String, ServiceModel> _serviceCache = {};

  @override
  void initState() {
    super.initState();
    store = widget.store ?? LibraryStore.instance;
    store.addListener(_onStoreChanged);
    AppLanguage.instance.addListener(_languageChanged);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) store.loadWishlist();
    });
  }

  @override
  void dispose() {
    AppLanguage.instance.removeListener(_languageChanged);
    store.removeListener(_onStoreChanged);
    super.dispose();
  }

  int _revision = 0;
  final _fetching = <String>{};

  void _languageChanged() {
    _revision++;
    _serviceCache.clear();
    _fetching.clear();
    store.loadWishlist();
    _onStoreChanged();
  }

  void _onStoreChanged() {
    for (final item in store.wishlist) {
      if (!_serviceCache.containsKey(item.serviceId)) {
        _hydrateService(item.serviceId);
      }
    }
    if (mounted) setState(() {});
  }

  Future<void> _hydrateService(String serviceId) async {
    if (!_fetching.add(serviceId)) return;
    final revision = _revision;
    try {
      final detail = await _catalog.detail(serviceId);
      if (mounted && revision == _revision) {
        setState(() {
          _serviceCache[serviceId] = detail;
        });
      }
    } catch (_) {
      // Retry on the next store update.
    } finally {
      if (revision == _revision) _fetching.remove(serviceId);
    }
  }

  Future<void> _removeFromWishlist(SavedService saved) async {
    try {
      await store.toggle(saved);
      if (!mounted) return;
      FeedbackDialog.success.show(context, 'Đã bỏ ${saved.name} khỏi danh sách yêu thích.');
    } catch (e) {
      if (mounted) {
        FeedbackDialog.error.show(context, e.toString());
      }
    }
  }

  String _formatPrice(int price) {
    final str = price.toString();
    final buffer = StringBuffer();
    int count = 0;
    for (int i = str.length - 1; i >= 0; i--) {
      buffer.write(str[i]);
      count++;
      if (count % 3 == 0 && i > 0) {
        buffer.write('.');
      }
    }
    return '${buffer.toString().split('').reversed.join()} đ';
  }

  @override
  Widget build(BuildContext context) {
    final items = store.wishlist;

    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        automaticallyImplyLeading: false,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            LocalizedText(
              'Yêu thích (${items.length})',
              style: AppTypography.headlineSm(color: AppColors.onSurface),
            ),
            LocalizedText(
              'Trải nghiệm biển bạn quan tâm & lưu lại',
              style: AppTypography.bodySm(
                color: AppColors.onSurfaceVariant,
              ).copyWith(fontSize: 11),
            ),
          ],
        ),
      ),
      body: items.isEmpty
          ? _buildEmptyState()
          : RefreshIndicator(
              onRefresh: store.loadWishlist,
              child: ListView.separated(
                padding: const EdgeInsets.fromLTRB(
                  AppShapes.gutterMobile,
                  AppShapes.gutterMobile,
                  AppShapes.gutterMobile,
                  110.0,
                ),
                itemCount: items.length,
                separatorBuilder: (_, unused) =>
                    const SizedBox(height: AppShapes.spaceMd),
                itemBuilder: (context, index) {
                  final saved = items[index];
                  final srv = _serviceCache[saved.serviceId];
                  if (srv == null) {
                    return ListTile(
                      title: Text(saved.name),
                      subtitle: Text(Localizations.localeOf(context).languageCode=='en' ? 'Service details unavailable.' : 'Chưa tải được thông tin dịch vụ.'),
                      trailing: Row(mainAxisSize:MainAxisSize.min,children:[
                        IconButton(icon: const Icon(Icons.refresh_rounded), onPressed: () => _hydrateService(saved.serviceId)),
                        IconButton(icon: const Icon(Icons.favorite_rounded, color: AppColors.iconFavorite),
                          tooltip: Localizations.localeOf(context).languageCode=='en'?'Remove from wishlist':'Bỏ yêu thích',
                          onPressed: store.busy(saved.serviceId) ? null : ()=>_removeFromWishlist(saved)),
                      ]));
                  }
                  return _buildWishlistCard(srv, saved);
                },
              ),
            ),
    );
  }

  Widget _buildWishlistCard(ServiceModel item, SavedService saved) {
    return Container(
      decoration: BoxDecoration(
        color: AppColors.surfaceContainerLowest,
        borderRadius: AppShapes.radiusDefault,
        boxShadow: AppShapes.shadowLevel1,
        border: Border.all(color: AppColors.borderSubtle),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Image with Favorite active button
          AspectRatio(
            aspectRatio: 16 / 9,
            child: Stack(
              fit: StackFit.expand,
              children: [
                if (item.imageUrls.isEmpty || item.imageUrls.first.trim().isEmpty)
                  const MissingServiceImage()
                else
                  Image.network(
                    item.imageUrls.first,
                    fit: BoxFit.cover,
                    errorBuilder: (_, _, _) => Container(
                      color: AppColors.surfaceContainerHigh,
                      child: const Icon(Icons.waves_rounded, color: AppColors.secondary),
                    ),
                  ),                // Vendor pill
                Positioned(
                  top: 10,
                  left: 10,
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.secondary.withValues(alpha: 0.9),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Row(
                      children: [
                        const Icon(
                          Icons.verified_rounded,
                          size: 22,
                          color: AppColors.onSecondary,
                        ),
                        const SizedBox(width: 4),
                        LocalizedText(
                          item.vendorName.isNotEmpty
                              ? item.vendorName
                              : 'Chưa có thông tin nhà cung cấp',
                          style: AppTypography.labelSm(
                            color: AppColors.onSecondary,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                // Remove favorite button
                Positioned(
                  top: 8,
                  right: 8,
                  child: CircleAvatar(
                    backgroundColor: Colors.white.withValues(alpha: 0.85),
                    radius: 18,
                    child: IconButton(
                      icon: const Icon(
                        Icons.favorite_rounded,
                        color: AppColors.iconFavorite,
                        size: 22,
                      ),
                      splashRadius: 18,
                      onPressed: store.busy(saved.serviceId)
                          ? null
                          : () => _removeFromWishlist(saved),
                    ),
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(AppShapes.spaceSm),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(
                      Icons.star_rounded,
                      size: 22,
                      color: AppColors.iconRating,
                    ),
                    const SizedBox(width: 4),
                    LocalizedText(
                      item.avgRating.toStringAsFixed(1),
                      style: AppTypography.labelMd(
                        color: AppColors.onSurface,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(width: 4),
                    LocalizedText(
                      '(${item.ratingCount})',
                      style: AppTypography.bodySm(color: AppColors.outline),
                    ),
                    if (item.durationMinutes > 0) ...[
                      const Spacer(),
                      LocalizedText(
                        item.durationMinutes >= 60
                            ? '${item.durationMinutes ~/ 60}h${item.durationMinutes % 60 > 0 ? '${item.durationMinutes % 60}p' : ''}'
                            : '${item.durationMinutes}p',
                        style: AppTypography.labelSm(color: AppColors.secondary),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 4),
                LocalizedText(
                  item.name,
                  style: AppTypography.headlineSm(color: AppColors.onSurface),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                const SizedBox(height: 4),
                Row(
                  children: [
                    const Icon(
                      Icons.location_on_rounded,
                      size: 22,
                      color: AppColors.tertiary,
                    ),
                    const SizedBox(width: 4),
                    Expanded(
                      child: LocalizedText(
                        item.locationName.trim().isNotEmpty
                            ? item.locationName.trim()
                            : (item.address.trim().isNotEmpty
                                ? item.address.trim()
                                : 'Bãi biển Đà Nẵng'),
                        style: AppTypography.bodySm(
                          color: AppColors.onSurfaceVariant,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          LocalizedText(
                            'Giá trọn gói',
                            style: AppTypography.labelSm(
                              color: AppColors.onSurfaceVariant,
                            ),
                          ),
                          LocalizedText(
                            _formatPrice(item.price),
                            style: AppTypography.headlineSm(
                              color: AppColors.primary,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    AppPillButton(
                      label: 'Xem & Đặt chỗ',
                      variant: AppButtonVariant.primary,
                      onPressed: () {
                        Navigator.push(
                          context,
                          MaterialPageRoute(
                            builder: (_) => CatalogDetailScreen(
                              serviceId: item.id,
                              library: store,
                            ),
                          ),
                        );
                      },
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildEmptyState() {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(AppShapes.gutterMobile),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            SizedBox(
              width: 72,
              height: 72,
              child: const Icon(
                Icons.favorite_border_rounded,
                size: 24,
                color: AppColors.iconFavoriteOutline,
              ),
            ),
            const SizedBox(height: 16),
            LocalizedText(
              'Chưa có trải nghiệm yêu thích',
              style: AppTypography.headlineSm(color: AppColors.onSurface),
            ),
            const SizedBox(height: 8),
            LocalizedText(
              'Khám phá các hoạt động chèo SUP, lặn biển, cano tại Đà Nẵng và nhấn biểu tượng trái tim để lưu lại.',
              textAlign: TextAlign.center,
              style: AppTypography.bodySm(color: AppColors.onSurfaceVariant),
            ),
            const SizedBox(height: 20),
            if (widget.onExplore != null)
              AppPillButton(
                label: 'Khám phá ngay',
                variant: AppButtonVariant.primary,
                onPressed: widget.onExplore,
              ),
          ],
        ),
      ),
    );
  }
}
