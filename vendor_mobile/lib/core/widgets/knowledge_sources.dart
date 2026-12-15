import 'package:flutter/material.dart';

import '../auth/auth_session.dart';

class KnowledgeSources extends StatelessWidget {
  const KnowledgeSources({super.key, required this.results});

  final Object? results;
  static final _id = RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$');

  @override
  Widget build(BuildContext context) {
    final english = Localizations.localeOf(context).languageCode == 'en';
    final hits = results;
    if (hits is! List) return const SizedBox.shrink();
    final buttons = <Widget>[];
    final seen = <String>{};
    for (final hit in hits.whereType<Map>()) {
      final docId = hit['docId'];
      final sectionId = hit['sectionId'];
      final title = hit['sectionTitle'];
      final locale = hit['locale'];
      if (docId is! String ||
          !_id.hasMatch(docId) ||
          sectionId is! String ||
          !_id.hasMatch(sectionId) ||
          title is! String ||
          (locale != 'vi' && locale != 'en') ||
          !seen.add('$docId/$sectionId/$locale')) {
        continue;
      }
      buttons.add(
        ActionChip(
          label: Text('$title · ${(locale as String).toUpperCase()}'),
          onPressed: () => _open(context, docId, sectionId, locale, english),
        ),
      );
    }
    if (buttons.isEmpty) return const SizedBox.shrink();

    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(english ? 'Sources' : 'Nguồn tham khảo'),
          Wrap(spacing: 6, runSpacing: 4, children: buttons),
        ],
      ),
    );
  }

  void _open(
    BuildContext context,
    String docId,
    String sectionId,
    String locale,
    bool english,
  ) {
    final request = AuthSession.instance.request(
      '/api/ai/knowledge/$docId?locale=$locale',
    );
    showDialog<void>(
      context: context,
      builder: (context) => FutureBuilder<Map<String, dynamic>>(
        future: request,
        builder: (context, snapshot) {
          Map? section;
          final sections = snapshot.data?['sections'];
          if (sections is List) {
            for (final candidate in sections.whereType<Map>()) {
              if (candidate['sectionId'] == sectionId) {
                section = candidate;
                break;
              }
            }
          }
          return AlertDialog(
            scrollable: true,
            title: Text(
              section?['sectionTitle']?.toString() ??
                  (english ? 'Source' : 'Nguồn tham khảo'),
            ),
            content: snapshot.connectionState != ConnectionState.done
                ? const Center(child: CircularProgressIndicator())
                : SelectableText(
                    section?['content']?.toString() ??
                        (english
                            ? 'Source unavailable.'
                            : 'Nguồn không khả dụng.'),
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
