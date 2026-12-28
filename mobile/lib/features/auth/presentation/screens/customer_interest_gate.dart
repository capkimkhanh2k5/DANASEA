import 'dart:async';

import 'package:flutter/material.dart';

import '../../../../core/auth/auth_session.dart';
import '../../../../core/data/assistant_repository.dart';
import '../../../../core/data/catalog_repository.dart';
import '../../../../core/l10n/app_localizations.dart';
import '../../../../core/models/danasea_models.dart';
import '../../../home/presentation/screens/home_screen.dart';

class CustomerInterestGate extends StatefulWidget {
  const CustomerInterestGate({super.key});

  @override
  State<CustomerInterestGate> createState() => _CustomerInterestGateState();
}

class _CustomerInterestGateState extends State<CustomerInterestGate> {
  static const _maxInterests = 20;
  final _assistant = AssistantRepository.instance;
  final _catalog = CatalogRepository();
  final _selected = <String>{};
  AiPreferenceProfileModel? _profile;
  List<CategoryModel> _categories = [];
  bool _loading = true;
  bool _saving = false;
  bool _finished = false;
  String? _error;
  bool _saveFailed = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (AuthSession.instance.profile?['role'] != 'CUSTOMER') {
      setState(() => _finished = true);
      return;
    }

    setState(() {
      _loading = true;
      _saveFailed = false;
      _error = null;
    });
    try {
      final profile = await _assistant.getPreferences();
      if (!mounted) return;
      if (!profile.onboardingPending) {
        setState(() => _finished = true);
        return;
      }
      _profile = profile;
      final all = await _catalog.categories();
      final parentIds = all.map((category) => category.parentId).toSet();
      if (mounted) {
        setState(() {
          _categories = all
              .where((category) => !parentIds.contains(category.id))
              .toList();
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'Chưa tải được lựa chọn sở thích.');
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _skip() {
    final profile = _profile;
    if (profile != null && !_saving) {
      unawaited(_recordSkip(profile));
    }
    setState(() => _finished = true);
  }

  Future<void> _recordSkip(AiPreferenceProfileModel profile) async {
    try {
      await _assistant.updatePreferences(
        expectedVersion: profile.version,
        enabled: false,
        interests: [],
        exclusions: profile.exclusions,
      );
    } catch (_) {
      // The optional step has already finished for this sign-up session.
    }
  }

  Future<void> _confirm() async {
    final profile = _profile;
    if (profile == null || _saving || _selected.isEmpty) return;

    setState(() {
      _saving = true;
      _error = null;
      _saveFailed = false;
    });
    try {
      await _assistant.updatePreferences(
        expectedVersion: profile.version,
        enabled: true,
        interests: _selected.map((id) => '$categoryInterestPrefix$id').toList(),
        exclusions: profile.exclusions,
      );
      if (mounted) setState(() => _finished = true);
    } catch (_) {
      // Another client may have completed onboarding while this request was in flight.
      try {
        final current = await _assistant.getPreferences();
        if (!mounted) return;
        if (!current.onboardingPending) {
          setState(() => _finished = true);
          return;
        }
        _profile = current;
      } catch (_) {
        // Keep the selection so the customer can retry the original action.
      }
      if (mounted) {
        setState(() {
          _saveFailed = true;
          _error = 'Chưa lưu được lựa chọn. Vui lòng thử lại.';
        });
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_finished) return const HomeScreen();
    if (_loading) {
      return Scaffold(
        body: const Center(child: CircularProgressIndicator()),
        bottomNavigationBar: SafeArea(
          child: TextButton(
            onPressed: _skip,
            child: const LocalizedText('Bỏ qua'),
          ),
        ),
      );
    }
    final theme = Theme.of(context);
    final english = Localizations.localeOf(context).languageCode == 'en';

    return Scaffold(
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(24, 40, 24, 24),
          children: [
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: Icon(
                Icons.explore_outlined,
                size: 44,
                color: theme.colorScheme.primary,
              ),
            ),
            const SizedBox(height: 16),
            LocalizedText(
              'Bạn muốn thử trải nghiệm nào?',
              style: theme.textTheme.headlineMedium,
            ),
            const SizedBox(height: 12),
            const LocalizedText(
              'Chọn những hoạt động bạn thích. Khi xác nhận, DANASEA sẽ dùng lựa chọn của bạn để cá nhân hóa gợi ý AI.',
            ),
            const SizedBox(height: 24),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final category in _categories)
                  FilterChip(
                    label: Text(
                      english && category.nameEn.isNotEmpty
                          ? category.nameEn
                          : category.name,
                    ),
                    selected: _selected.contains(category.id),
                    onSelected:
                        _saving ||
                            (!_selected.contains(category.id) &&
                                _selected.length >= _maxInterests)
                        ? null
                        : (selected) => setState(() {
                            if (selected) {
                              _selected.add(category.id);
                            } else {
                              _selected.remove(category.id);
                            }
                          }),
                  ),
              ],
            ),
            if (_selected.length >= _maxInterests)
              const LocalizedText('Đã chọn tối đa 20 danh mục.'),
            if (_error case final error?) ...[
              const SizedBox(height: 16),
              Semantics(
                liveRegion: true,
                child: LocalizedText(
                  error,
                  style: TextStyle(color: theme.colorScheme.error),
                ),
              ),
            ] else if (_categories.isEmpty)
              const LocalizedText('Hiện chưa có hoạt động để chọn.'),
          ],
        ),
      ),
      bottomNavigationBar: SafeArea(
        minimum: const EdgeInsets.fromLTRB(24, 12, 24, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_categories.isNotEmpty)
              FilledButton(
                onPressed: _selected.isEmpty || _saving ? null : _confirm,
                child: LocalizedText(
                  _saving ? 'Đang lưu…' : 'Xác nhận sở thích',
                ),
              )
            else if (_error != null)
              OutlinedButton(
                onPressed: _saving ? null : _load,
                child: const LocalizedText('Thử lại'),
              ),
            if (_saveFailed)
              TextButton(
                onPressed: () => setState(() => _finished = true),
                child: const LocalizedText('Tiếp tục'),
              ),
            TextButton(
              onPressed: _saving ? null : _skip,
              child: LocalizedText(
                _profile == null ? 'Tạm thời tiếp tục' : 'Bỏ qua',
              ),
            ),
          ],
        ),
      ),
    );
  }
}
