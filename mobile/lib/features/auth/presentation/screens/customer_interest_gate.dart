import 'dart:async';

import 'package:flutter/material.dart';

import '../../../../core/auth/auth_session.dart';
import '../../../../core/data/assistant_repository.dart';
import '../../../../core/l10n/app_localizations.dart';
import '../../../home/presentation/screens/home_screen.dart';

class CustomerInterestGate extends StatefulWidget {
  const CustomerInterestGate({super.key});

  @override
  State<CustomerInterestGate> createState() => _CustomerInterestGateState();
}

class _CustomerInterestGateState extends State<CustomerInterestGate> {
  final _assistant = AssistantRepository.instance;
  final _selected = <String>{};
  AiPreferenceProfileModel? _profile;
  List<AiInterestTopic> _topics = [];
  bool _loading = true;
  bool _saving = false;
  bool _finished = false;
  String? _error;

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
      final topics = await _assistant.getInterestTopics();
      if (mounted) setState(() => _topics = topics);
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'Chưa tải được chủ đề sở thích.');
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
    });
    try {
      await _assistant.updatePreferences(
        expectedVersion: profile.version,
        enabled: true,
        interests: _selected.map((id) => 'topic:$id').toList(),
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
          _error = 'Chưa lưu được sở thích. Bạn có thể thử lại.';
        });
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_finished) return const HomeScreen();

    final theme = Theme.of(context);
    final english = Localizations.localeOf(context).languageCode == 'en';
    final tileHeight =
        108.0 +
        (MediaQuery.textScalerOf(context).scale(14) - 14).clamp(0.0, 80.0) * 2;

    return Scaffold(
      backgroundColor: const Color(0xFFFCFDFB),
      body: SafeArea(
        bottom: false,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 16),
          children: [
            Row(
              children: [
                Image.asset(
                  'assets/danasea-logo.png',
                  width: 35,
                  height: 35,
                  excludeFromSemantics: true,
                ),
                const SizedBox(width: 8),
                Text(
                  'DANASEA',
                  style: theme.textTheme.labelLarge?.copyWith(
                    color: const Color(0xFF00646F),
                    fontWeight: FontWeight.w800,
                    letterSpacing: 2,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),
            Semantics(
              header: true,
              child: LocalizedText(
                'Bạn thích đi biển theo cách nào?',
                style: theme.textTheme.headlineMedium?.copyWith(
                  color: const Color(0xFF12343B),
                  fontWeight: FontWeight.w800,
                  height: 1.15,
                ),
              ),
            ),
            const SizedBox(height: 8),
            const LocalizedText(
              'Chọn chủ đề bạn thích để nhận gợi ý hợp gu hơn.',
              style: TextStyle(color: Color(0xFF49636B), height: 1.45),
            ),
            const SizedBox(height: 18),
            if (_loading || _topics.isNotEmpty)
              GridView.builder(
                primary: false,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 2,
                  crossAxisSpacing: 10,
                  mainAxisSpacing: 10,
                  mainAxisExtent: tileHeight,
                ),
                itemCount: _loading ? 6 : _topics.length,
                itemBuilder: (context, index) {
                  if (_loading) {
                    return const DecoratedBox(
                      decoration: BoxDecoration(
                        color: Color(0xFFDCE9E7),
                        borderRadius: BorderRadius.all(Radius.circular(13)),
                      ),
                    );
                  }
                  final topic = _topics[index];
                  final selected = _selected.contains(topic.id);
                  return _InterestTile(
                    topicId: topic.id,
                    label: english ? topic.nameEn : topic.nameVi,
                    selected: selected,
                    onTap: _saving
                        ? null
                        : () => setState(() {
                            if (selected) {
                              _selected.remove(topic.id);
                            } else {
                              _selected.add(topic.id);
                            }
                          }),
                  );
                },
              ),
            if (_loading)
              Semantics(
                liveRegion: true,
                label: tr(context, 'Đang tải chủ đề sở thích…'),
              ),
            if (_error case final error?) ...[
              const SizedBox(height: 12),
              Semantics(
                liveRegion: true,
                child: LocalizedText(
                  error,
                  style: TextStyle(color: theme.colorScheme.error),
                ),
              ),
            ] else if (!_loading && _topics.isEmpty) ...[
              const SizedBox(height: 12),
              const LocalizedText('Chưa tải được chủ đề sở thích.'),
            ],
          ],
        ),
      ),
      bottomNavigationBar: SafeArea(
        minimum: const EdgeInsets.fromLTRB(20, 10, 20, 12),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Semantics(
              liveRegion: true,
              child: LocalizedText(
                _selected.isEmpty
                    ? 'Có thể chọn nhiều chủ đề'
                    : 'Đã chọn ${_selected.length} chủ đề',
                textAlign: TextAlign.center,
                style: const TextStyle(
                  color: Color(0xFF49636B),
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            const SizedBox(height: 8),
            if (!_loading && _topics.isEmpty)
              OutlinedButton(
                onPressed: _load,
                child: const LocalizedText('Thử lại'),
              )
            else
              FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF00646F),
                ),
                onPressed: _selected.isEmpty || _saving ? null : _confirm,
                child: LocalizedText(
                  _saving ? 'Đang lưu…' : 'Xác nhận sở thích',
                ),
              ),
            TextButton(
              onPressed: _saving ? null : _skip,
              child: const LocalizedText('Bỏ qua'),
            ),
          ],
        ),
      ),
    );
  }
}

class _InterestTile extends StatelessWidget {
  const _InterestTile({
    required this.topicId,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String topicId;
  final String label;
  final bool selected;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    const borderRadius = BorderRadius.all(Radius.circular(13));

    return Semantics(
      button: true,
      selected: selected,
      enabled: onTap != null,
      label: label,
      onTap: onTap,
      child: ExcludeSemantics(
        child: ClipRRect(
          borderRadius: borderRadius,
          child: Stack(
            fit: StackFit.expand,
            children: [
              const ColoredBox(color: Color(0xFF154E59)),
              Image.asset(
                'assets/interest_topics/$topicId.webp',
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => const SizedBox.shrink(),
              ),
              const DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [Color(0x16092A3C), Color(0xF5071F2F)],
                  ),
                ),
              ),
              if (selected)
                const DecoratedBox(
                  decoration: BoxDecoration(
                    borderRadius: borderRadius,
                    border: Border.fromBorderSide(
                      BorderSide(color: Color(0xFFFFDDA1), width: 2),
                    ),
                  ),
                ),
              PositionedDirectional(
                end: 8,
                top: 8,
                child: Container(
                  width: 23,
                  height: 23,
                  decoration: BoxDecoration(
                    color: selected
                        ? const Color(0xFFFFDDA1)
                        : const Color(0xCC132F42),
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: selected ? const Color(0xFFFFDDA1) : Colors.white,
                    ),
                  ),
                  child: selected
                      ? const Icon(
                          Icons.check_rounded,
                          size: 15,
                          color: Color(0xFF12343B),
                        )
                      : null,
                ),
              ),
              PositionedDirectional(
                start: 10,
                end: 10,
                bottom: 10,
                child: Text(
                  label,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                    height: 1.15,
                  ),
                ),
              ),
              Material(
                type: MaterialType.transparency,
                child: InkWell(onTap: onTap, excludeFromSemantics: true),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
