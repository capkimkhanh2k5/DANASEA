import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';

class AssistantAnswer extends StatelessWidget {
  const AssistantAnswer({super.key, required this.text});

  final String text;

  static final _heading = RegExp(r'^(#{1,6})\s+(.+)$');
  static final _listItem = RegExp(r'^([-*•]|\d+[.)])\s+(.+)$');
  static final _inline = RegExp(r'\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`');

  Widget _paragraph(String content, TextStyle style) => Text.rich(
    TextSpan(children: _inlineParts(content).toList()),
    style: style,
  );

  Iterable<TextSpan> _inlineParts(String content) sync* {
    var start = 0;
    for (final match in _inline.allMatches(content)) {
      if (match.start > start) {
        yield TextSpan(text: content.substring(start, match.start));
      }
      yield TextSpan(
        text: match[1] ?? match[2] ?? match[3],
        style: match[1] != null
            ? const TextStyle(fontWeight: FontWeight.w700)
            : match[2] != null
            ? const TextStyle(fontStyle: FontStyle.italic)
            : const TextStyle(
                fontFamily: 'monospace',
                backgroundColor: AppColors.surfaceContainerLow,
              ),
      );
      start = match.end;
    }
    if (start < content.length) yield TextSpan(text: content.substring(start));
  }

  @override
  Widget build(BuildContext context) {
    final body = AppTypography.bodyMd(
      color: AppColors.onSurface,
    ).copyWith(height: 1.5);
    final children = <Widget>[];
    final paragraph = <String>[];
    List<String>? code;
    var afterListItem = false;

    void add(Widget child, {double gap = AppShapes.spaceXs}) {
      if (children.isNotEmpty) children.add(SizedBox(height: gap));
      children.add(child);
    }

    void flushParagraph() {
      if (paragraph.isEmpty) return;
      add(_paragraph(paragraph.join(' '), body));
      paragraph.clear();
    }

    void addCode(List<String> lines) {
      add(
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(AppShapes.spaceXs),
          decoration: const BoxDecoration(
            color: AppColors.surfaceContainerLow,
            borderRadius: AppShapes.radiusSm,
          ),
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Text(
              lines.join('\n'),
              style: body.copyWith(fontFamily: 'monospace'),
            ),
          ),
        ),
      );
    }

    for (final rawLine in text.split('\n')) {
      final line = rawLine.trim();
      if (line.startsWith('```')) {
        flushParagraph();
        if (code case final List<String> lines) {
          addCode(lines);
          code = null;
        } else {
          code = <String>[];
        }
        afterListItem = false;
        continue;
      }
      if (code != null) {
        code.add(rawLine);
        continue;
      }
      if (line.isEmpty) {
        flushParagraph();
        afterListItem = false;
        continue;
      }

      final heading = _heading.firstMatch(line);
      final item = _listItem.firstMatch(line);
      if (heading != null) {
        flushParagraph();
        add(
          _paragraph(
            heading[2]!,
            AppTypography.labelLg(
              color: AppColors.onSurface,
              fontWeight: FontWeight.w800,
            ),
          ),
          gap: AppShapes.spaceSm,
        );
      } else if (item != null) {
        flushParagraph();
        final marker = item[1]!;
        add(
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                marker.length == 1 ? '•' : marker,
                style: body.copyWith(
                  color: AppColors.primary,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(width: AppShapes.spaceXs),
              Expanded(child: _paragraph(item[2]!, body)),
            ],
          ),
          gap: afterListItem ? AppShapes.space2xs : AppShapes.spaceXs,
        );
      } else {
        paragraph.add(line);
      }
      afterListItem = item != null;
    }
    if (code != null) addCode(code);
    flushParagraph();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: children,
    );
  }
}
