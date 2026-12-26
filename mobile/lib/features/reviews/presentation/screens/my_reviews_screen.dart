import 'package:flutter/material.dart';
import '../../../../core/data/review_repository.dart';
import '../../../../core/l10n/app_localizations.dart';
import '../../../../core/models/danasea_models.dart';
import '../../../experience_detail/presentation/screens/catalog_detail_screen.dart';

class MyReviewsScreen extends StatefulWidget {
  const MyReviewsScreen({super.key, this.repository});
  final ReviewRepository? repository;
  @override
  State<MyReviewsScreen> createState() => _MyReviewsScreenState();
}

class _MyReviewsScreenState extends State<MyReviewsScreen> {
  late final _repository = widget.repository ?? ReviewRepository();
  final _items = <ReviewModel>[];
  int _page = 0;
  bool _loading = false, _failed = false, _more = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load({bool refresh = false}) async {
    if (_loading) return;
    setState(() {
      _loading = true;
      _failed = false;
    });
    final page = refresh ? 0 : _page;
    try {
      final result = await _repository.getCustomerReviews(page: page);
      if (!mounted) return;
      setState(() {
        if (refresh) _items.clear();
        final seen = _items.map((r) => r.id).toSet();
        _items.addAll(result.content.where((r) => seen.add(r.id)));
        _page = page + 1;
        _more = _page < result.totalPages;
      });
    } catch (_) {
      if (mounted) setState(() => _failed = true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const LocalizedText('Đánh giá của tôi')),
    body: SafeArea(
      child: RefreshIndicator(
        onRefresh: () => _load(refresh: true),
        child: ListView.builder(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(16),
          itemCount: _items.length + 1,
          itemBuilder: (context, index) {
            if (index == _items.length) {
              return Padding(
                padding: const EdgeInsets.all(16),
                child: Center(
                  child: _loading
                      ? const CircularProgressIndicator()
                      : _failed
                      ? TextButton.icon(
                          onPressed: () => _load(refresh: true),
                          icon: const Icon(Icons.refresh),
                          label: const LocalizedText(
                            'Không tải được đánh giá. Thử lại',
                          ),
                        )
                      : _more
                      ? OutlinedButton(
                          onPressed: _load,
                          child: const LocalizedText('Xem thêm'),
                        )
                      : _items.isEmpty
                      ? const LocalizedText('Bạn chưa viết đánh giá nào.')
                      : const SizedBox.shrink(),
                ),
              );
            }
            final review = _items[index];
            final title = review.serviceName?.trim();
            final reply = review.vendorReply?.trim();
            return Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            title == null || title.isEmpty
                                ? tr(context, 'Trải nghiệm')
                                : title,
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                        ),
                        if (review.serviceId.isNotEmpty)
                          IconButton(
                            tooltip: tr(context, 'Xem dịch vụ'),
                            icon: const Icon(Icons.chevron_right),
                            onPressed: () => Navigator.push(
                              context,
                              MaterialPageRoute(
                                builder: (_) => CatalogDetailScreen(
                                  serviceId: review.serviceId,
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                    Wrap(
                      spacing: 8,
                      children: [
                        Text(
                          '★' * review.rating,
                          style: const TextStyle(color: Color(0xffad6100)),
                        ),
                        Text(
                          MaterialLocalizations.of(
                            context,
                          ).formatMediumDate(review.createdAt),
                        ),
                      ],
                    ),
                    if (review.comment.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 8),
                        child: Text(review.comment),
                      ),
                    if (review.images.isNotEmpty)
                      SizedBox(
                        height: 82,
                        child: ListView.separated(
                          padding: const EdgeInsets.only(top: 10),
                          scrollDirection: Axis.horizontal,
                          itemCount: review.images.length,
                          separatorBuilder: (_, _) => const SizedBox(width: 6),
                          itemBuilder: (_, i) => Image.network(
                            review.images[i],
                            width: 72,
                            fit: BoxFit.cover,
                            cacheWidth: 180,
                            errorBuilder: (_, _, _) =>
                                const Icon(Icons.broken_image_outlined),
                          ),
                        ),
                      ),
                    if (reply != null && reply.isNotEmpty) ...[
                      const Divider(),
                      const LocalizedText(
                        'Phản hồi của đối tác',
                        style: TextStyle(fontWeight: FontWeight.w600),
                      ),
                      Text(reply),
                    ],
                  ],
                ),
              ),
            );
          },
        ),
      ),
    ),
  );
}
