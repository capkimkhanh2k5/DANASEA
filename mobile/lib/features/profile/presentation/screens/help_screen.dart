import 'package:mobile/core/theme/app_colors.dart';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../../core/theme/app_shapes.dart';

class HelpScreen extends StatelessWidget {
  const HelpScreen({super.key});

  static Map<String, dynamic>? _cached;
  static Future<Map<String, dynamic>> loadPolicies() async {
    return _cached ??=
        jsonDecode(await rootBundle.loadString('assets/policies.json'))
            as Map<String, dynamic>;
  }

  @override
  Widget build(BuildContext context) {
    final en = Localizations.localeOf(context).languageCode == 'en';
    return Scaffold(
      appBar: AppBar(
        title: Text(en ? 'Help & policies' : 'Trợ giúp và chính sách'),
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: FutureBuilder(
              initialData: _cached,
              future: loadPolicies(),
              builder: (context, snapshot) {
                if (snapshot.hasError) {
                  return Text(
                    en ? 'Unable to load documents' : 'Không thể tải tài liệu',
                  );
                }
                if (!snapshot.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }
                final docs = snapshot.data![en ? 'en' : 'vi'] as List;
                return ListView.separated(
                  itemCount: docs.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: (context, i) {
                    final doc = docs[i];
                    return ListTile(
                      title: Text(doc['label']),
                      trailing: const Icon(Icons.chevron_right_rounded, color: AppColors.tertiary),
                      onTap: () => Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => _Document(doc: doc)),
                      ),
                    );
                  },
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}

class _Document extends StatelessWidget {
  const _Document({required this.doc});
  final Map<String, dynamic> doc;

  @override
  Widget build(BuildContext context) {
    final styles = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: Text(doc['label'])),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: SelectionArea(
              child: ListView(
                padding: const EdgeInsets.all(AppShapes.gutterMobile),
                children: [
                  Text(doc['title'], style: styles.titleLarge),
                  const SizedBox(height: 8),
                  Text(doc['updated'], style: styles.bodySmall),
                  for (final block in doc['blocks'] as List)
                    Padding(
                      padding: EdgeInsets.only(top: block['heading'] ? 24 : 12),
                      child: Text(
                        block['text'],
                        style: block['heading']
                            ? styles.titleMedium
                            : styles.bodyMedium?.copyWith(height: 1.55),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
