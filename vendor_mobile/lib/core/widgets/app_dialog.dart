import 'package:flutter/material.dart';

const _dialogShape = RoundedRectangleBorder(
  borderRadius: BorderRadius.all(Radius.circular(24)),
);
const _dialogInset = EdgeInsets.symmetric(horizontal: 16, vertical: 12);

/// Presents form content using the same navigator as the calling screen.
Future<T?> showAppDialog<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  Color? backgroundColor,
  bool scrollable = true,
  bool showCloseButton = true,
}) {
  return showDialog<T>(
    context: context,
    useRootNavigator: false,
    barrierColor: Colors.black54,
    builder: (context) => Dialog(
      alignment: Alignment.center,
      insetPadding: _dialogInset,
      constraints: const BoxConstraints.tightFor(width: 560),
      backgroundColor: backgroundColor ?? Theme.of(context).colorScheme.surface,
      surfaceTintColor: Colors.transparent,
      shape: _dialogShape,
      clipBehavior: Clip.antiAlias,
      // Dialog already accounts for the keyboard and removes its view insets
      // from the content. Keep a bounded viewport for scrolling forms.
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (showCloseButton)
            const Align(
              alignment: AlignmentDirectional.centerEnd,
              child: _DialogCloseButton(),
            ),
          Flexible(
            child: scrollable
                ? SingleChildScrollView(child: Builder(builder: builder))
                : Builder(builder: builder),
          ),
        ],
      ),
    ),
  );
}

class AppAlertDialog extends StatelessWidget {
  const AppAlertDialog({
    super.key,
    required this.title,
    this.content,
    this.actions,
    this.backgroundColor,
    this.contentPadding,
    this.shape = _dialogShape,
  });

  final Widget title;
  final Widget? content;
  final List<Widget>? actions;
  final Color? backgroundColor;
  final EdgeInsetsGeometry? contentPadding;
  final ShapeBorder shape;

  @override
  Widget build(BuildContext context) => AlertDialog(
    alignment: Alignment.center,
    insetPadding: _dialogInset,
    scrollable: true,
    backgroundColor: backgroundColor,
    contentPadding: contentPadding,
    shape: shape,
    title: Row(
      children: [
        Expanded(child: title),
        const _DialogCloseButton(),
      ],
    ),
    content: content,
    actions: actions,
  );
}

class _DialogCloseButton extends StatelessWidget {
  const _DialogCloseButton();

  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: MaterialLocalizations.of(context).closeButtonTooltip,
    onPressed: () => Navigator.of(context).pop(),
    icon: const Icon(Icons.close_rounded),
  );
}
