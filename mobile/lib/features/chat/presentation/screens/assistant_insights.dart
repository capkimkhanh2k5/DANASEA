import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/core/data/assistant_repository.dart';
import 'package:mobile/core/l10n/app_localizations.dart';
import 'package:mobile/core/theme/app_shapes.dart';
import 'package:mobile/features/experience_detail/presentation/screens/catalog_detail_screen.dart';

typedef _Json = Map<String, dynamic>;

String _date(Object? raw, {bool local = false}) {
  final parsed = DateTime.tryParse('$raw');
  if (parsed == null) return '—';
  final time = local ? parsed.toLocal() : parsed;
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(time.day)}/${two(time.month)}/${time.year} · ${two(time.hour)}:${two(time.minute)}';
}

String _price(num value) =>
    '${value.round().toString().replaceAllMapped(RegExp(r"(\d)(?=(\d{3})+$)"), (m) => "${m[1]}.")} đ';

Future<void> _details(
  BuildContext context,
  String title,
  Future<_Json> request,
  Widget Function(_Json) content,
) {
  HapticFeedback.selectionClick();
  return showDialog<void>(
    context: context,
    builder: (ctx) => AlertDialog(
      scrollable: true,
      title: LocalizedText(title),
      content: FutureBuilder<_Json>(
        future: request,
        builder: (_, snapshot) {
          if (snapshot.connectionState != ConnectionState.done) {
            return const LinearProgressIndicator();
          }
          final data = snapshot.data;
          if (data == null || data.isEmpty) {
            return LocalizedText(
              snapshot.error is AuthFailure
                  ? (snapshot.error as AuthFailure).message
                  : 'Không thể tải thông tin. Vui lòng thử lại.',
            );
          }
          return content(data);
        },
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(ctx),
          child: const LocalizedText('Đóng'),
        ),
      ],
    ),
  );
}

Future<void> showConversationInfo(
  BuildContext context,
  AssistantRepository repository,
  String id,
  String title,
) => _details(
  context,
  'Thông tin hội thoại',
  repository.getAssistantConversation(id),
  (data) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        (data['title'] as String?)?.trim().isNotEmpty == true
            ? data['title']
            : title,
        style: Theme.of(context).textTheme.titleMedium,
      ),
      const SizedBox(height: AppShapes.spaceSm),
      Text(
        '${tr(context, "Bắt đầu")} · ${_date(data["startedAt"] ?? data["createdAt"], local: true)}',
      ),
      if (data['updatedAt'] != null)
        Text(
          '${tr(context, "Cập nhật")} · ${_date(data["updatedAt"], local: true)}',
        ),
      if (data['locale'] != null)
        Text('${tr(context, "Ngôn ngữ")} · ${data["locale"]}'),
      if (data['pinned'] == true) const LocalizedText('Đã ghim'),
      if (data['archived'] == true) const LocalizedText('Đã lưu trữ'),
    ],
  ),
);

class SlotWeatherButton extends StatelessWidget {
  const SlotWeatherButton({
    super.key,
    required this.slotId,
    required this.serviceId,
  });
  final String slotId, serviceId;

  @override
  Widget build(BuildContext context) {
    if (AuthSession.instance.profile == null || slotId.isEmpty) {
      return const SizedBox.shrink();
    }
    return TextButton.icon(
      icon: const Icon(Icons.cloud_outlined),
      label: const LocalizedText('Thời tiết AI cho khung giờ này'),
      // Slot lookup resolves the option and date even outside the default search range.
      onPressed: () => _details(
        context,
        'Thời tiết theo khung giờ',
        AssistantRepository.instance.checkAiWeather(
          slotId: slotId,
          serviceId: serviceId,
          query: tr(context, 'Thời tiết cho khung giờ đã chọn'),
        ),
        (data) => WeatherAssessment(data: data),
      ),
    );
  }
}

class WeatherAssessment extends StatelessWidget {
  const WeatherAssessment({super.key, required this.data});
  final Map<String, dynamic> data;
  @override
  Widget build(BuildContext context) {
    final assessment = data['assessment'];
    if (assessment is! Map) {
      return const LocalizedText('Chưa có dự báo cho khung giờ này.');
    }
    final alternatives = data['alternatives'];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (assessment['status'] == 'WAITING_FOR_FORECAST' ||
            assessment['dataCoverage'] == 'OUT_OF_RANGE')
          const LocalizedText('Chưa có dự báo cho khung giờ này.')
        else if (assessment['provisional'] == true)
          const LocalizedText('Dự báo tạm thời')
        else if (assessment['status'] == 'CAUTION' ||
            assessment['acceptable'] != true)
          const LocalizedText('Cần thận trọng')
        else
          const LocalizedText('Điều kiện phù hợp'),
        if (assessment['message'] case final String message) Text(message),
        if (alternatives is List && alternatives.isNotEmpty) ...[
          const SizedBox(height: AppShapes.spaceSm),
          const LocalizedText('Khung giờ khác để tham khảo'),
          for (final alt in alternatives.whereType<Map>().take(3))
            if (alt['slot'] case {'date': String date, 'start': String start})
              Text(_date('${date}T$start')),
        ],
        const SizedBox(height: AppShapes.spaceSm),
        const LocalizedText(
          'Kiểm tra lại thời tiết và chỗ trống trước khi đặt.',
        ),
      ],
    );
  }
}

class ItineraryChoices extends StatelessWidget {
  const ItineraryChoices({
    super.key,
    required this.preview,
    required this.onSave,
    required this.onCancel,
  });
  final Map<String, dynamic> preview;
  final void Function(String, String)? onSave;
  final VoidCallback? onCancel;

  @override
  Widget build(BuildContext context) {
    final id = preview['id'];
    final alternatives = preview['alternatives'];
    final plans = <String, Map>{};
    if (id is String && id.isNotEmpty && alternatives is List) {
      for (final alt in alternatives) {
        if (alt case {'id': String key, 'plan': Map plan}
            when key.isNotEmpty &&
                plan['items'] is List &&
                (plan['items'] as List).whereType<Map>().isNotEmpty) {
          plans[key] = plan;
        }
      }
    }
    return ListView(
      children: [
        if (plans.isEmpty)
          const LocalizedText(
            'Chưa có lịch trình phù hợp. Hãy thử đổi ngày hoặc ngân sách.',
          )
        else
          const LocalizedText('Các phương án chưa giữ chỗ'),
        for (final (index, entry) in plans.entries.indexed)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(AppShapes.spaceSm),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${tr(context, "Phương án")} ${index + 1}',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  for (final item
                      in (entry.value['items'] as List).whereType<Map>()) ...[
                    const SizedBox(height: AppShapes.spaceSm),
                    Text(item['serviceName']?.toString() ?? '—'),
                    Text(
                      _date(item['start']),
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    if (item['weatherWarning'] case final String warning
                        when warning.isNotEmpty)
                      Text(warning),
                  ],
                  const Divider(),
                  if (entry.value['totalPrice'] case final num price)
                    Text(
                      _price(price),
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  FilledButton(
                    onPressed: onSave == null
                        ? null
                        : () => onSave!(id as String, entry.key),
                    child: const LocalizedText('Lưu phương án này'),
                  ),
                ],
              ),
            ),
          ),
        TextButton(
          onPressed: onCancel,
          child: const LocalizedText('Xem lịch trình đã lưu'),
        ),
      ],
    );
  }
}

class RecommendationSheet extends StatefulWidget {
  const RecommendationSheet({super.key, required this.repository});
  final AssistantRepository repository;
  @override
  State<RecommendationSheet> createState() => _RecommendationSheetState();
}

class _RecommendationSheetState extends State<RecommendationSheet> {
  final query = TextEditingController();
  final votes = <String, String>{};
  final sending = <String>{};
  bool loading = false;
  String? error;
  _Json? result;

  @override
  void dispose() {
    query.dispose();
    super.dispose();
  }

  Future<void> search() async {
    if (loading || sending.isNotEmpty || query.text.trim().isEmpty) return;
    FocusScope.of(context).unfocus();
    HapticFeedback.selectionClick();
    setState(() {
      loading = true;
      error = null;
      result = null;
      votes.clear();
    });
    try {
      final response = await widget.repository.discoverServices(
        query: query.text,
        mode: 'RECOMMENDATION',
      );
      if (mounted) setState(() => result = response);
    } catch (e) {
      if (mounted) {
        setState(
          () => error = e is AuthFailure
              ? e.message
              : 'Không thể tải gợi ý. Vui lòng thử lại.',
        );
      }
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> vote(
    String recommendation,
    String service,
    String signal,
  ) async {
    if (sending.contains(service) || votes.containsKey(service)) return;
    HapticFeedback.selectionClick();
    setState(() {
      sending.add(service);
      error = null;
    });
    try {
      await widget.repository.submitRecommendationFeedback(
        recommendationId: recommendation,
        serviceId: service,
        signal: signal,
        idempotencyKey: 'fb-$recommendation-$service-$signal',
      );
      if (mounted) setState(() => votes[service] = signal);
    } catch (e) {
      if (mounted) {
        setState(
          () => error = e is AuthFailure
              ? e.message
              : 'Không thể gửi phản hồi. Vui lòng thử lại.',
        );
      }
    } finally {
      if (mounted) setState(() => sending.remove(service));
    }
  }

  @override
  Widget build(BuildContext context) {
    final recommendation = result?['recommendationId']?.toString() ?? '';
    final candidates = result?['candidates'];
    final services = <String, Map>{};
    if (candidates is List) {
      for (final candidate in candidates.whereType<Map>()) {
        if (candidate['service'] case {
          'id': String id,
          'name': String _,
        } when id.isNotEmpty) {
          services[id] = candidate;
        }
      }
    }
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.only(
          bottom: MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: FractionallySizedBox(
          heightFactor: 0.8,
          child: ListView(
            padding: const EdgeInsets.all(AppShapes.gutterMobile),
            children: [
              LocalizedText(
                'Gợi ý cho bạn',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: AppShapes.spaceSm),
              TextField(
                controller: query,
                enabled: !loading,
                textInputAction: TextInputAction.search,
                onSubmitted: (_) => search(),
                decoration: InputDecoration(
                  hintText: tr(context, 'Bạn muốn trải nghiệm gì?'),
                  suffixIcon: IconButton(
                    tooltip: tr(context, 'Tìm kiếm'),
                    icon: const Icon(Icons.search),
                    onPressed: loading || sending.isNotEmpty ? null : search,
                  ),
                ),
              ),
              if (loading) const LinearProgressIndicator(),
              if (error != null)
                LocalizedText(
                  error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              if (result != null && services.isEmpty)
                const LocalizedText(
                  'Chưa có gợi ý phù hợp. Hãy thử yêu cầu khác.',
                ),
              for (final entry in services.entries)
                Card(
                  child: Column(
                    children: [
                      ListTile(
                        title: Text(entry.value['service']['name']),
                        trailing: const Icon(Icons.chevron_right),
                        subtitle: entry.value['minimumPartyTotal'] is num
                            ? Text(_price(entry.value['minimumPartyTotal']))
                            : null,
                        onTap: () => Navigator.push(
                          context,
                          MaterialPageRoute(
                            builder: (_) =>
                                CatalogDetailScreen(serviceId: entry.key),
                          ),
                        ),
                      ),
                      if (recommendation.isNotEmpty)
                        if (sending.contains(entry.key))
                          const LinearProgressIndicator()
                        else
                          Row(
                            mainAxisAlignment: MainAxisAlignment.end,
                            children: [
                              if (votes.containsKey(entry.key))
                                const Flexible(
                                  child: LocalizedText('Đã gửi phản hồi'),
                                ),
                              for (final positive in [true, false])
                                IconButton(
                                  tooltip: tr(
                                    context,
                                    positive ? 'Phù hợp' : 'Không phù hợp',
                                  ),
                                  isSelected:
                                      votes[entry.key] ==
                                      (positive ? 'POSITIVE' : 'NEGATIVE'),
                                  selectedIcon: Icon(
                                    positive
                                        ? Icons.thumb_up
                                        : Icons.thumb_down,
                                  ),
                                  icon: Icon(
                                    positive
                                        ? Icons.thumb_up_outlined
                                        : Icons.thumb_down_outlined,
                                  ),
                                  onPressed: votes.containsKey(entry.key)
                                      ? null
                                      : () => vote(
                                          recommendation,
                                          entry.key,
                                          positive ? 'POSITIVE' : 'NEGATIVE',
                                        ),
                                ),
                            ],
                          ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
