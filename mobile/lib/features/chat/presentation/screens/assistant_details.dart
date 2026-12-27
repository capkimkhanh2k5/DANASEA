import 'package:flutter/material.dart';
import '../../../../core/data/assistant_repository.dart';
import '../../../../core/widgets/feedback_dialog.dart';
import '../../../../core/l10n/app_localizations.dart';

String itineraryLabel(BuildContext context, Object? value) {
  final code = value?.toString().trim() ?? '';
  final label = switch (code) {
    'DRAFT' => 'Bản nháp',
    'PENDING' => 'Chờ duyệt',
    'REJECTED' => 'Đã từ chối',
    'ACCEPTED' => 'Đã chấp nhận',
    'ARCHIVED' => 'Đã lưu trữ',
    'STALE' => 'Cần cập nhật',
    'SUPERSEDED' => 'Đã được thay thế',
    'DRAFT_CREATED' => 'Đã tạo bản nháp',
    'CUSTOMER_EDIT' => 'Đã chỉnh sửa lịch trình',
    'CUSTOMER_ACCEPTED' => 'Đã chốt lịch trình',
    'CUSTOMER_ARCHIVED' => 'Đã lưu trữ lịch trình',
    'PROPOSAL_ACCEPTED' => 'Đã chấp nhận đề xuất',
    _ => null,
  };
  if (label != null) return tr(context, label);
  return RegExp(r'^[A-Z0-9_]+$').hasMatch(code)
      ? tr(context, 'Lịch trình có thay đổi')
      : code;
}

class AssistantDetails extends StatefulWidget {
  const AssistantDetails.itinerary({
    super.key,
    required this.repository,
    required this.id,
  }) : support = false;
  const AssistantDetails.support({
    super.key,
    required this.repository,
    required this.id,
  }) : support = true;
  final AssistantRepository repository;
  final String id;
  final bool support;

  @override
  State<AssistantDetails> createState() => _AssistantDetailsState();
}

class _AssistantDetailsState extends State<AssistantDetails> {
  late Future<AiSupportRequestModel> _support;
  late Future<AiSavedItineraryModel> _itinerary;
  late Future<List<Map<String, dynamic>>> _proposals, _history;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _load() {
    final repo = widget.repository;
    if (widget.support) {
      _support = repo.getSupportRequest(widget.id);
    } else {
      _itinerary = repo.getItinerary(widget.id);
      _proposals = repo.listItineraryProposals(widget.id);
      _history = repo.listItineraryRevisions(widget.id);
    }
  }

  Future<void> _restore(int version, int revision) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await widget.repository.restoreItineraryRevision(
        id: widget.id,
        expectedVersion: version,
        revisionVersion: revision,
      );
      if (mounted) setState(_load);
    } catch (error) {
      if (mounted) FeedbackDialog.error.show(context, error.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _decide(String id, int version, bool accept) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      if (accept) {
        await widget.repository.acceptItineraryProposal(
          id: widget.id,
          proposalId: id,
          expectedVersion: version,
        );
      } else {
        await widget.repository.rejectItineraryProposal(
          id: widget.id,
          proposalId: id,
          expectedVersion: version,
        );
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: LocalizedText(
              'Chưa xác nhận được thay đổi. Hãy kiểm tra lại lịch trình.',
            ),
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _load();
        });
      }
    }
  }

  Widget _section<T>(Future<T> future, Widget Function(T) render) =>
      FutureBuilder<T>(
        future: future,
        builder: (context, state) {
          if (state.connectionState != ConnectionState.done) {
            return const LinearProgressIndicator();
          }
          if (!state.hasData) {
            return TextButton.icon(
              onPressed: _busy ? null : () => setState(_load),
              icon: const Icon(Icons.refresh),
              label: const LocalizedText('Không tải được dữ liệu. Thử lại'),
            );
          }
          return render(state.requireData);
        },
      );

  String _date(Object? raw) {
    final date = DateTime.tryParse(raw?.toString() ?? '')?.toLocal();
    if (date == null) return '';
    return '${MaterialLocalizations.of(context).formatMediumDate(date)} · ${TimeOfDay.fromDateTime(date).format(context)}';
  }

  String? _constraint(String value) {
    final code = value.split(':').first;
    return switch (code) {
      'NO_FEASIBLE_SLOTS_IN_TARGET_WINDOW' || 'NO_FEASIBLE_CURRENT_SLOTS' =>
        'Không có khung giờ phù hợp. Hãy thử đổi ngày hoặc giờ.',
      'REVALIDATE_BEFORE_ACCEPTANCE' ||
      'UNAFFECTED_ITEMS_PRESERVED_REVALIDATE_BEFORE_ACCEPTANCE' =>
        'Kiểm tra lại lịch trước khi chấp nhận.',
      'MEALS_AND_TRANSFER_COSTS_NOT_INCLUDED' =>
        'Chi phí chưa bao gồm ăn uống và di chuyển.',
      'WAITING_FOR_FORECAST_NO_SAFETY_AUTHORIZATION' =>
        'Đang chờ dự báo để kiểm tra an toàn.',
      'UNFILLED_DAY_PART' => 'Một số buổi chưa có hoạt động phù hợp.',
      'REQUIRED_INPUT' => 'Cần bổ sung thông tin để lập lịch.',
      _ when code.startsWith('WEATHER_') => 'Cần kiểm tra lại thời tiết.',
      _ => RegExp(r'^[A-Z0-9_]+$').hasMatch(code) ? null : value.trim(),
    };
  }

  Widget _plan(Map<String, dynamic> row, {required bool proposal}) {
    final plan = row['plan'];
    final rawItems = plan is Map ? plan['items'] : null;
    final changes = row['changedItems'];
    final items = rawItems is List
        ? rawItems.whereType<Map>().toList()
        : <Map>[];
    final partial = proposal && items.isEmpty;
    if (partial && changes is List) items.addAll(changes.whereType<Map>());
    final total = plan is Map ? plan['totalPrice'] : null;
    final constraints = plan is Map ? plan['unresolvedConstraints'] : null;
    final notes = constraints is List
        ? constraints
              .whereType<String>()
              .map(_constraint)
              .whereType<String>()
              .toSet()
        : const <String>{};
    final proposalId = row['id']?.toString() ?? '';
    final version = proposal ? row['baseVersion'] : row['version'];
    final state = proposal ? row['state'] : row['lifecycle'];
    return Card(
      child: ExpansionTile(
        title: Text('v${version ?? "—"} · ${itineraryLabel(context, state)}'),
        subtitle: Text(_date(row['createdAt'])),
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
        expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (row['reason'] != null)
            Text(itineraryLabel(context, row['reason'])),
          if (partial)
            LocalizedText(
              items.isEmpty
                  ? 'Chưa có lịch trình thay thế phù hợp.'
                  : 'Các hoạt động thay đổi',
            ),
          for (final note in notes)
            if (note.isNotEmpty) LocalizedText(note),
          for (final item in items)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(item['serviceName']?.toString() ?? '—'),
              subtitle: Text(_date(item['start'])),
              trailing: Text('× ${item["quantity"] ?? "—"}'),
            ),
          if (!partial && total is num)
            Text(
              '${total.round()} ₫',
              style: Theme.of(context).textTheme.titleMedium,
            ),
          if (!proposal && version is int)
            FutureBuilder<AiSavedItineraryModel>(
              future: _itinerary,
              builder: (context, result) {
                final current = result.data;
                if (current == null ||
                    current.lifecycle == 'ARCHIVED' ||
                    version >= current.version) {
                  return const SizedBox.shrink();
                }
                return OutlinedButton(
                  onPressed: _busy ? null : () => _restore(current.version, version),
                  child: const LocalizedText('Đề xuất khôi phục phiên bản này'),
                );
              },
            ),
          if (proposal && state == 'PENDING' && proposalId.isNotEmpty)
            FutureBuilder<AiSavedItineraryModel>(
              future: _itinerary,
              builder: (context, result) {
                final current = result.data;
                if (result.connectionState != ConnectionState.done ||
                    current == null ||
                    current.lifecycle == 'ARCHIVED') {
                  return const SizedBox.shrink();
                }
                return Wrap(
                  spacing: 8,
                  children: [
                    if (!partial && current.version == version)
                      FilledButton(
                        onPressed: _busy
                            ? null
                            : () => _decide(proposalId, current.version, true),
                        child: const LocalizedText('Chấp nhận'),
                      ),
                    OutlinedButton(
                      onPressed: _busy
                          ? null
                          : () => _decide(proposalId, current.version, false),
                      child: const LocalizedText('Từ chối'),
                    ),
                  ],
                );
              },
            ),
        ],
      ),
    );
  }

  Widget _heading(String text) => Padding(
    padding: const EdgeInsets.only(top: 18, bottom: 8),
    child: LocalizedText(text, style: Theme.of(context).textTheme.titleMedium),
  );

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: LocalizedText(
        widget.support ? 'Yêu cầu hỗ trợ' : 'Chi tiết lịch trình',
      ),
      actions: [
        IconButton(
          onPressed: _busy ? null : () => setState(_load),
          icon: const Icon(Icons.refresh),
          tooltip: tr(context, 'Tải lại'),
        ),
      ],
    ),
    body: SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (widget.support)
              _section(
                _support,
                (r) => Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${r.kind} · ${r.status}',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    Text(_date(r.createdAt)),
                    const SizedBox(height: 12),
                    SelectableText(r.message),
                    if (r.desiredDate != null)
                      Text('${tr(context, "Ngày dự kiến")}: ${r.desiredDate}'),
                    _heading('Phản hồi'),
                    SelectableText(
                      r.responseNote?.trim().isNotEmpty == true
                          ? r.responseNote!
                          : tr(context, 'Chưa có phản hồi.'),
                    ),
                  ],
                ),
              )
            else ...[
              _section(
                _itinerary,
                (it) => Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'v${it.version} · ${itineraryLabel(context, it.lifecycle)} · ${it.totalPrice} ₫',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    for (final activity in it.items)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(activity.serviceName),
                        subtitle: Text(
                          [
                            _date(activity.start),
                            if (activity.weatherWarning?.isNotEmpty == true)
                              activity.weatherWarning!,
                          ].join('\n'),
                        ),
                        trailing: Text('× ${activity.quantity}'),
                      ),
                  ],
                ),
              ),
              _heading('Đề xuất điều chỉnh'),
              if (_busy) const LinearProgressIndicator(),
              _section(
                _proposals,
                (rows) => rows.isEmpty
                    ? const LocalizedText('Chưa có đề xuất.')
                    : Column(
                        children: [
                          for (final row in rows) _plan(row, proposal: true),
                        ],
                      ),
              ),
              _heading('Lịch sử phiên bản'),
              _section(
                _history,
                (rows) => rows.isEmpty
                    ? const LocalizedText('Chưa có phiên bản cũ.')
                    : Column(
                        children: [
                          for (final row in rows) _plan(row, proposal: false),
                        ],
                      ),
              ),
            ],
          ],
        ),
      ),
    ),
  );
}
