import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../../core/data/assistant_repository.dart';
import '../../../../core/l10n/app_localizations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';
import 'assistant_details.dart';

/// Renders both structured assistant artifacts and older flat chat cards.
class AssistantItineraryCard extends StatelessWidget {
  const AssistantItineraryCard({
    super.key,
    required this.card,
    required this.repository,
  });

  final AssistantCardModel card;
  final AssistantRepository repository;

  static Map _map(Object? value) => value is Map ? value : const {};
  static Iterable<Map> _rows(Object? value) =>
      value is List ? value.whereType<Map>() : const [];
  static String? _text(Object? value) {
    final text = value?.toString().trim();
    return text == null || text.isEmpty ? null : text;
  }

  String _copy(BuildContext context, String vi, String en) =>
      Localizations.localeOf(context).languageCode == 'en' ? en : vi;

  String? _version(Object? value) {
    final version = int.tryParse(value?.toString() ?? '');
    return version == null ? null : 'v$version';
  }

  String? _price(BuildContext context, Object? value) {
    final amount = num.tryParse(value?.toString() ?? '');
    if (amount == null || !amount.isFinite) return null;
    return '${MaterialLocalizations.of(context).formatDecimal(amount.round())} đ';
  }

  String? _date(BuildContext context, Object? value) {
    final date = DateTime.tryParse(value?.toString() ?? '')?.toLocal();
    if (date == null) return null;
    final localizations = MaterialLocalizations.of(context);
    return '${localizations.formatShortDate(date)} · '
        '${localizations.formatTimeOfDay(TimeOfDay.fromDateTime(date), alwaysUse24HourFormat: true)}';
  }

  Widget _detail(BuildContext context, String id) => TextButton.icon(
    onPressed: () {
      HapticFeedback.selectionClick();
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) =>
              AssistantDetails.itinerary(repository: repository, id: id),
        ),
      );
    },
    icon: const Icon(Icons.arrow_forward_rounded, size: 17),
    label: const LocalizedText('Xem chi tiết'),
    style: TextButton.styleFrom(
      foregroundColor: AppColors.primary,
      minimumSize: const Size(48, 48),
    ),
  );

  Widget _section(
    BuildContext context,
    String title,
    IconData icon,
    List<Widget> children,
  ) {
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(top: AppShapes.spaceXs),
      padding: const EdgeInsets.all(AppShapes.spaceSm),
      decoration: BoxDecoration(
        color: AppColors.surfaceContainerLowest,
        border: Border.all(color: AppColors.borderSubtle),
        borderRadius: AppShapes.radiusDefault,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 18, color: AppColors.primary),
              const SizedBox(width: AppShapes.spaceXs),
              Expanded(
                child: Text(
                  title,
                  style: AppTypography.labelLg(fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppShapes.space2xs),
          ...children,
        ],
      ),
    );
  }

  Widget _row(String title, Iterable<String?> details, {String? warning}) {
    final subtitle = details
        .whereType<String>()
        .where((value) => value.isNotEmpty)
        .join(' · ');
    if (title.isEmpty && subtitle.isEmpty && warning == null) {
      return const SizedBox.shrink();
    }
    return Padding(
      padding: const EdgeInsets.only(top: AppShapes.spaceXs),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (title.isNotEmpty)
            Text(
              title,
              style: AppTypography.labelMd(fontWeight: FontWeight.w700),
            ),
          if (subtitle.isNotEmpty)
            Text(
              subtitle,
              style: AppTypography.bodySm(color: AppColors.onSurfaceVariant),
            ),
          if (warning != null)
            Padding(
              padding: const EdgeInsets.only(top: AppShapes.space2xs),
              child: Text(
                warning,
                style: AppTypography.bodySm(color: AppColors.error),
              ),
            ),
        ],
      ),
    );
  }

  List<Widget> _activities(BuildContext context, Iterable<Map> items) => [
    for (final item in items.take(3))
      _row(
        _text(item['serviceName'] ?? item['serviceTitle'] ?? item['name']) ??
            _copy(context, 'Hoạt động', 'Activity'),
        [
          _date(context, item['start'] ?? item['startTime']),
          if (item['quantity'] != null) '× ${item['quantity']}',
        ],
        warning: _text(item['weatherWarning']),
      ),
    if (items.length > 3)
      _row(
        _copy(
          context,
          '+ ${items.length - 3} hoạt động',
          '+ ${items.length - 3} activities',
        ),
        const [],
      ),
  ];

  @override
  Widget build(BuildContext context) {
    final structuredFacts = _map(card.raw['facts']);
    final facts = {...card.raw, ...structuredFacts};
    final sections = <Widget>[];
    final type = card.type.toUpperCase();
    final id = _text(facts['itineraryId'] ?? structuredFacts['id']);
    if (type == 'ITINERARY_LIST') {
      final itineraries = _rows(facts['itineraries']);
      return _section(
        context,
        _copy(context, 'Lịch trình đã lưu', 'Saved itineraries'),
        Icons.route_outlined,
        [
          if (itineraries.isEmpty)
            _row(
              _copy(
                context,
                'Chưa có lịch trình đã lưu',
                'No saved itineraries',
              ),
              const [],
            ),
          for (final (position, item) in itineraries.take(5).indexed) ...[
            _row(
              _copy(
                context,
                'Lịch trình #${item['index'] ?? position + 1}',
                'Itinerary #${item['index'] ?? position + 1}',
              ),
              [
                _version(item['version']),
                itineraryLabel(context, item['lifecycle']),
                _price(context, item['totalPrice']),
              ],
            ),
            if (_text(item['itineraryId'] ?? item['id'])
                case final String itemId)
              _detail(context, itemId),
          ],
        ],
      );
    }

    final plan = _map(facts['plan']);
    final items = _rows(plan['items'] ?? facts['items']);
    final directProposal = _map(facts['proposal'] ?? facts['restoredProposal']);
    final seenProposals = <String>{};
    final proposals =
        [
          if (directProposal.isNotEmpty) directProposal,
          ..._rows(facts['pendingProposals']),
          ..._rows(facts['proposals']),
        ].where((proposal) {
          final proposalId = _text(proposal['id']);
          return proposalId == null || seenProposals.add(proposalId);
        }).toList();
    final detailId = id ?? _text(proposals.firstOrNull?['itineraryId']);

    if (type == 'ITINERARY' &&
        (items.isNotEmpty ||
            facts['version'] != null ||
            (id != null && proposals.isEmpty))) {
      sections.add(
        _section(
          context,
          _copy(context, 'Tóm tắt lịch trình', 'Itinerary summary'),
          Icons.route_outlined,
          [
            _row(
              _text(
                    [
                          _version(facts['version']),
                          itineraryLabel(context, facts['lifecycle']),
                        ]
                        .whereType<String>()
                        .where((value) => value.isNotEmpty)
                        .join(' · '),
                  ) ??
                  card.title,
              [_price(context, plan['totalPrice'] ?? facts['totalPrice'])],
            ),
            ..._activities(context, items),
            if (detailId != null) _detail(context, detailId),
          ],
        ),
      );
    }

    if (type == 'ITINERARY' && sections.isEmpty && proposals.isEmpty) {
      final alternatives = _rows(facts['alternatives']);
      for (final (index, alternative) in alternatives.take(3).indexed) {
        final candidate = _map(alternative['plan']);
        sections.add(
          _section(
            context,
            _copy(context, 'Phương án ${index + 1}', 'Option ${index + 1}'),
            Icons.route_outlined,
            [
              if (_price(context, candidate['totalPrice'])
                  case final String price)
                _row(price, const []),
              ..._activities(context, _rows(candidate['items'])),
            ],
          ),
        );
      }
    }

    if (proposals.isNotEmpty) {
      sections.add(
        _section(
          context,
          _copy(context, 'Đề xuất điều chỉnh', 'Adjustment proposals'),
          Icons.edit_calendar_outlined,
          [
            for (final proposal in proposals.take(3)) ...[
              _row(itineraryLabel(context, proposal['state']), [
                _version(proposal['baseVersion']),
                _price(context, _map(proposal['plan'])['totalPrice']),
              ]),
              if (proposals.length == 1)
                ..._activities(context, _rows(_map(proposal['plan'])['items'])),
            ],
            if (detailId != null) _detail(context, detailId),
          ],
        ),
      );
    }

    if (type == 'ITINERARY_HISTORY') {
      final revisions = _rows(facts['revisions']).toList()
        ..sort(
          (a, b) => (int.tryParse(b['version'].toString()) ?? -1).compareTo(
            int.tryParse(a['version'].toString()) ?? -1,
          ),
        );
      sections.add(
        _section(
          context,
          _copy(context, 'Lịch sử phiên bản', 'Version history'),
          Icons.history_rounded,
          [
            if (revisions.isEmpty)
              _row(
                _copy(context, 'Chưa có phiên bản', 'No versions yet'),
                const [],
              ),
            for (final revision in revisions.take(4))
              _row(
                [
                      _version(revision['version']),
                      itineraryLabel(context, revision['lifecycle']),
                    ]
                    .whereType<String>()
                    .where((value) => value.isNotEmpty)
                    .join(' · '),
                [
                  _date(context, revision['createdAt']),
                  itineraryLabel(context, revision['reason']),
                ],
              ),
            if (detailId != null) _detail(context, detailId),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: sections,
    );
  }
}
