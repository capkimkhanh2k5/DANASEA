import 'package:flutter/material.dart';
import '../../../../core/l10n/app_localizations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';
import '../../../../shared/widgets/app_pill_button.dart';
import '../../../cart/data/cart_item.dart';

typedef BookingContact = ({String name, String email, String phone});

class BookingReview extends StatefulWidget {
  const BookingReview({
    super.key,
    required this.items,
    required this.contact,
    required this.price,
    required this.error,
    required this.busy,
    required this.onContinue,
    this.discountController,
    this.openWallet,
  });
  final List<CartItemData> items;
  final BookingContact contact;
  final TextEditingController? discountController;
  final VoidCallback? openWallet;
  final String Function(int) price;
  final String? error;
  final bool busy;
  final ValueChanged<BookingContact> onContinue;

  @override
  State<BookingReview> createState() => _BookingReviewState();
}

class _BookingReviewState extends State<BookingReview> {
  final _form = GlobalKey<FormState>();
  late BookingContact contact = widget.contact;
  String phone(String value) => value.replaceAll(RegExp(r'[ ().-]'), '');
  @override
  Widget build(BuildContext context) {
    final en = Localizations.localeOf(context).languageCode == 'en';
    final total = widget.items.fold<int>(0, (sum, item) => sum + item.subtotal);
    final heading = AppTypography.labelLg(
      color: AppColors.onSurface,
      fontWeight: FontWeight.w700,
    );
    Widget card(List<Widget> children) => Container(
      padding: const EdgeInsets.all(16),
      margin: const EdgeInsets.only(bottom: 16),
      decoration: BoxDecoration(
        color: AppColors.surfaceContainerLowest,
        borderRadius: AppShapes.radiusDefault,
        border: Border.all(color: AppColors.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: children,
      ),
    );
    return PopScope(
      canPop: !widget.busy,
      child: Scaffold(
        backgroundColor: AppColors.surface,
        appBar: AppBar(title: const LocalizedText('Kiểm tra đặt chỗ')),
        body: SafeArea(
          child: Form(
            key: _form,
            child: SingleChildScrollView(
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              padding: const EdgeInsets.all(AppShapes.gutterMobile),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final item in widget.items)
                    card([
                      Text(item.service.name, style: heading),
                      for (final option in item.service.options.where(
                        (o) => o.id == item.optionId,
                      ))
                        Text(option.name),
                      const Divider(height: 24),
                      Text(
                        '${MaterialLocalizations.of(context).formatFullDate(item.slot.date)}  •  ${item.slot.startTime} – ${item.slot.endTime}',
                      ),
                      const SizedBox(height: 6),
                      Text(
                        [
                          if (item.slot.perPackage)
                            '${item.units} ${en ? (item.units == 1 ? "package" : "packages") : "gói"}',
                          '${item.quantity} ${en ? (item.quantity == 1 ? "guest" : "guests") : "khách"}',
                          widget.price(item.subtotal),
                        ].join('  •  '),
                      ),
                      if (item.service.cancellationPolicy.trim().isNotEmpty ||
                          item.service.refundPolicy.trim().isNotEmpty)
                        ExpansionTile(
                          tilePadding: EdgeInsets.zero,
                          title: const LocalizedText('Chính sách dịch vụ'),
                          children: [
                            for (final policy in {
                              item.service.cancellationPolicy,
                              item.service.refundPolicy,
                            })
                              if (policy.trim().isNotEmpty) Text(policy),
                          ],
                        )
                      else
                        const LocalizedText(
                          'Chưa có thông tin chính sách từ nhà cung cấp.',
                        ),
                    ]),
                  card([
                    LocalizedText('Thông tin liên hệ', style: heading),
                    TextFormField(
                      initialValue: contact.name,
                      enabled: !widget.busy,
                      decoration: InputDecoration(
                        labelText: tr(context, 'Họ và tên'),
                      ),
                      autofillHints: const [AutofillHints.name],
                      textInputAction: TextInputAction.next,
                      onSaved: (v) => contact = (
                        name: v!.trim(),
                        phone: contact.phone,
                        email: contact.email,
                      ),
                      validator: (v) =>
                          v!.trim().isEmpty || v.trim().length > 150
                          ? tr(context, 'Vui lòng nhập họ và tên hợp lệ.')
                          : null,
                    ),
                    TextFormField(
                      initialValue: contact.phone,
                      enabled: !widget.busy,
                      decoration: InputDecoration(
                        labelText: tr(context, 'Số điện thoại'),
                      ),
                      keyboardType: TextInputType.phone,
                      autofillHints: const [AutofillHints.telephoneNumber],
                      textInputAction: TextInputAction.next,
                      onSaved: (v) => contact = (
                        name: contact.name,
                        phone: phone(v!),
                        email: contact.email,
                      ),
                      validator: (v) =>
                          RegExp(
                            r'^(?:(?:0|\+84)[35789][0-9]{8}|\+(?!84)[1-9][0-9]{7,14})$',
                          ).hasMatch(phone(v!))
                          ? null
                          : tr(context, 'Số điện thoại không hợp lệ.'),
                    ),
                    TextFormField(
                      initialValue: contact.email,
                      enabled: !widget.busy,
                      decoration: const InputDecoration(labelText: 'Email'),
                      keyboardType: TextInputType.emailAddress,
                      autofillHints: const [AutofillHints.email],
                      onSaved: (v) => contact = (
                        name: contact.name,
                        phone: contact.phone,
                        email: v!.trim(),
                      ),
                      validator: (v) =>
                          v!.trim().length <= 254 &&
                              RegExp(
                                r'^[^\s@]+@[^\s@]+\.[^\s@]+$',
                              ).hasMatch(v.trim())
                          ? null
                          : tr(context, 'Email không hợp lệ.'),
                    ),
                  ]),
                  if (widget.discountController != null)
                    card([
                      TextField(
                        controller: widget.discountController,
                        enabled: !widget.busy,
                        textCapitalization: TextCapitalization.characters,
                        decoration: InputDecoration(
                          labelText: tr(context, 'Mã giảm giá'),
                          helperText: tr(
                            context,
                            'Mã sẽ được kiểm tra khi tiếp tục.',
                          ),
                          suffixIcon: IconButton(
                            tooltip: tr(context, 'Ví voucher của tôi'),
                            icon: const Icon(
                              Icons.account_balance_wallet_outlined,
                            ),
                            onPressed: widget.busy ? null : widget.openWallet,
                          ),
                        ),
                      ),
                    ]),
                  Text(
                    '${tr(context, "Tạm tính")}   ${widget.price(total)}',
                    style: heading,
                  ),
                  const SizedBox(height: 8),
                  const LocalizedText(
                    'Khi bạn tiếp tục, hệ thống sẽ kiểm tra giá và giữ chỗ. Nếu đã giữ chỗ, thời hạn cũ vẫn áp dụng.',
                  ),
                  if (widget.error != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: LocalizedText(
                        widget.error!,
                        style: AppTypography.bodySm(color: AppColors.error),
                      ),
                    ),
                  const SizedBox(height: 16),
                  AppPillButton(
                    label: widget.busy
                        ? 'Đang kiểm tra...'
                        : 'Tiếp tục thanh toán',
                    onPressed: widget.busy
                        ? null
                        : () {
                            if (!_form.currentState!.validate()) return;
                            _form.currentState!.save();
                            FocusScope.of(context).unfocus();
                            widget.onContinue(contact);
                          },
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
