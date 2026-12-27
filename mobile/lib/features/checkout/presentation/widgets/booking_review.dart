import 'package:flutter/material.dart';
import '../../../../core/l10n/app_localizations.dart';
import '../../../../shared/widgets/app_pill_button.dart';

typedef BookingContact = ({String name, String email, String phone});

String _phone(String text) => text.replaceAll(RegExp(r'[ ().-]'), '');

BookingContact profileContact(Map<String, dynamic>? profile) => (
  name: profile?['fullName']?.toString().trim() ?? '',
  phone: _phone(profile?['phone']?.toString() ?? ''),
  email: profile?['email']?.toString().trim() ?? '',
);

bool _nameValid(String value) =>
    value.trim().isNotEmpty && value.trim().length <= 150;
bool _phoneValid(String value) => RegExp(
  r'^(?:(?:0|\+84)[35789][0-9]{8}|\+(?!84)[1-9][0-9]{7,14})$',
).hasMatch(_phone(value));
bool _emailValid(String value) =>
    value.trim().length <= 254 &&
    RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(value.trim());
bool validContact(BookingContact c) =>
    _nameValid(c.name) && _phoneValid(c.phone) && _emailValid(c.email);

class BookingContactEditor extends StatefulWidget {
  const BookingContactEditor({super.key, required this.contact});
  final BookingContact contact;

  @override
  State<BookingContactEditor> createState() => _BookingContactEditorState();
}

class _BookingContactEditorState extends State<BookingContactEditor> {
  final form = GlobalKey<FormState>();
  late String name = widget.contact.name;
  late String phone = widget.contact.phone;
  late String email = widget.contact.email;
  @override
  Widget build(BuildContext context) => SafeArea(
    child: SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 20),
      child: Form(
        key: form,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: LocalizedText(
                    'Thông tin người đặt',
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                ),
                IconButton(
                  tooltip: MaterialLocalizations.of(context).closeButtonTooltip,
                  onPressed: () => Navigator.pop(context),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const LocalizedText('Thay đổi chỉ áp dụng cho lần đặt này.'),
            TextFormField(
              initialValue: name,
              decoration: InputDecoration(labelText: tr(context, 'Họ và tên')),
              autofillHints: const [AutofillHints.name],
              textInputAction: TextInputAction.next,
              validator: (v) => _nameValid(v!)
                  ? null
                  : tr(context, 'Vui lòng nhập họ và tên hợp lệ.'),
              onSaved: (v) => name = v!.trim(),
            ),
            TextFormField(
              initialValue: phone,
              decoration: InputDecoration(
                labelText: tr(context, 'Số điện thoại'),
              ),
              keyboardType: TextInputType.phone,
              autofillHints: const [AutofillHints.telephoneNumber],
              textInputAction: TextInputAction.next,
              validator: (v) => _phoneValid(v!)
                  ? null
                  : tr(context, 'Số điện thoại không hợp lệ.'),
              onSaved: (v) => phone = _phone(v!),
            ),
            TextFormField(
              initialValue: email,
              decoration: const InputDecoration(labelText: 'Email'),
              keyboardType: TextInputType.emailAddress,
              autofillHints: const [AutofillHints.email],
              validator: (v) =>
                  _emailValid(v!) ? null : tr(context, 'Email không hợp lệ.'),
              onSaved: (v) => email = v!.trim(),
            ),
            const SizedBox(height: 20),
            AppPillButton(
              label: 'Lưu thông tin',
              onPressed: () {
                if (!form.currentState!.validate()) return;
                form.currentState!.save();
                Navigator.pop(context, (
                  name: name,
                  phone: phone,
                  email: email,
                ));
              },
            ),
          ],
        ),
      ),
    ),
  );
}
