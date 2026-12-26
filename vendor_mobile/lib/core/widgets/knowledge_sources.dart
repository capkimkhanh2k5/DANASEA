import 'package:vendor_mobile/core/theme/app_colors.dart';
import 'package:flutter/material.dart';

import '../auth/auth_session.dart';

class KnowledgeSources extends StatefulWidget {
  const KnowledgeSources({super.key, required this.results});

  final Object? results;

  @override
  State<KnowledgeSources> createState() => _KnowledgeSourcesState();
}

class _KnowledgeDocGroup {
  _KnowledgeDocGroup({
    required this.docId,
    required this.locale,
    required this.label,
    required this.sectionIds,
  });

  final String docId;
  final String locale;
  final String label;
  final List<String> sectionIds;
}

class _KnowledgeSourcesState extends State<KnowledgeSources> {
  static final _id = RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$');
  static final _knownSopPrefix = RegExp(
    r'^(?:SOP(?:\s+(?:Admin|Vendor))?|(?:Admin|Vendor)\s+SOP|Vendor\s+guide|Cẩm\s+nang\s+Vendor)\s*·',
    caseSensitive: false,
  );
  static final _policyPrefix = RegExp(r'^Policy\s*·\s*', caseSensitive: false);

  bool _expanded = false;

  String _formatDocumentLabel(String title, bool publicPolicy) {
    final clean = title.trim();
    if (clean.isEmpty) {
      return publicPolicy ? 'Policy' : 'SOP';
    }
    if (publicPolicy) {
      final stripped = clean.replaceFirst(_policyPrefix, '').trim();
      return stripped.isNotEmpty ? 'Policy · $stripped' : 'Policy';
    }
    return _knownSopPrefix.hasMatch(clean) ? clean : 'SOP · $clean';
  }

  List<_KnowledgeDocGroup> _groupResults() {
    final hits = widget.results;
    if (hits is! List) return const [];

    final groups = <String, _KnowledgeDocGroup>{};
    for (final hit in hits.whereType<Map>()) {
      final docId = hit['docId'];
      final sectionId = hit['sectionId'];
      final sectionTitle = hit['sectionTitle'];
      final locale = hit['locale'];
      if (docId is! String ||
          !_id.hasMatch(docId) ||
          sectionId is! String ||
          !_id.hasMatch(sectionId) ||
          sectionTitle is! String ||
          (locale != 'vi' && locale != 'en')) {
        continue;
      }

      final canonicalUrl = hit['canonicalUrl']?.toString() ?? '';
      final publicPolicy = canonicalUrl.startsWith('/policy/');
      final rawTitle = hit['title'] is String && (hit['title'] as String).trim().isNotEmpty
          ? (hit['title'] as String).trim()
          : sectionTitle.trim();
      final label = _formatDocumentLabel(rawTitle, publicPolicy);
      final key = '$docId/$locale';

      final existing = groups[key];
      if (existing == null) {
        groups[key] = _KnowledgeDocGroup(
          docId: docId,
          locale: locale,
          label: label,
          sectionIds: [sectionId],
        );
      } else if (!existing.sectionIds.contains(sectionId)) {
        existing.sectionIds.add(sectionId);
      }
    }
    return groups.values.toList(growable: false);
  }

  @override
  Widget build(BuildContext context) {
    final english = Localizations.localeOf(context).languageCode == 'en';
    final groups = _groupResults();
    if (groups.isEmpty) return const SizedBox.shrink();

    final toggleLabel = english
        ? 'Sources (${groups.length})'
        : 'Nguồn (${groups.length})';

    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          InkWell(
            borderRadius: BorderRadius.circular(6),
            onTap: () => setState(() => _expanded = !_expanded),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 2, horizontal: 2),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    toggleLabel,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          fontWeight: FontWeight.w600,
                        ),
                  ),
                  const SizedBox(width: 2),
                  Icon(
                    _expanded
                        ? Icons.keyboard_arrow_up_rounded
                        : Icons.keyboard_arrow_down_rounded,
                    color: AppColors.tertiary,
                    size: 22,
                  ),
                ],
              ),
            ),
          ),
          if (_expanded) ...[
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 4,
              children: [
                for (final group in groups)
                  ActionChip(
                    label: Text(
                      group.label,
                      overflow: TextOverflow.ellipsis,
                    ),
                    onPressed: () => _open(context, group, english),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  void _open(
    BuildContext context,
    _KnowledgeDocGroup group,
    bool english,
  ) {
    final request = AuthSession.instance.request(
      '/api/ai/knowledge/${group.docId}?locale=${group.locale}',
    );
    showDialog<void>(
      context: context,
      builder: (context) => FutureBuilder<Map<String, dynamic>>(
        future: request,
        builder: (context, snapshot) {
          final matchedSections = <Map>[];
          final rawSections = snapshot.data?['sections'];
          if (rawSections is List) {
            final byId = <String, Map>{};
            for (final candidate in rawSections.whereType<Map>()) {
              final id = candidate['sectionId']?.toString();
              if (id != null && !byId.containsKey(id)) {
                byId[id] = candidate;
              }
            }
            for (final sectionId in group.sectionIds) {
              final match = byId[sectionId];
              if (match != null) {
                matchedSections.add(match);
              }
            }
          }

          return AlertDialog(
            scrollable: true,
            title: Text(group.label),
            content: snapshot.connectionState != ConnectionState.done
                ? const Center(child: CircularProgressIndicator())
                : matchedSections.isEmpty
                    ? SelectableText(
                        english
                            ? 'Source unavailable.'
                            : 'Nguồn không khả dụng.',
                      )
                    : Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          for (var i = 0; i < matchedSections.length; i++) ...[
                            if (i > 0) const SizedBox(height: 12),
                            if (matchedSections[i]['sectionTitle'] != null)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 4),
                                child: Text(
                                  matchedSections[i]['sectionTitle'].toString(),
                                  style: Theme.of(context)
                                      .textTheme
                                      .titleSmall
                                      ?.copyWith(fontWeight: FontWeight.w700),
                                ),
                              ),
                            SelectableText(
                              matchedSections[i]['content']?.toString() ?? '',
                            ),
                          ],
                        ],
                      ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(context).pop(),
                child: Text(english ? 'Close' : 'Đóng'),
              ),
            ],
          );
        },
      ),
    );
  }
}
