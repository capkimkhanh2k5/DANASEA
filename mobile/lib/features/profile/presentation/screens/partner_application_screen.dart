import 'package:mobile/core/widgets/feedback_dialog.dart';
import 'package:flutter/material.dart';
import '../../../../core/data/partner_application_repository.dart';
import '../../../../core/theme/app_shapes.dart';

class PartnerApplicationScreen extends StatefulWidget {
  const PartnerApplicationScreen({super.key, this.repository});
  final PartnerApplicationRepository? repository;
  @override
  State<PartnerApplicationScreen> createState() =>
      _PartnerApplicationScreenState();
}

class _PartnerApplicationScreenState extends State<PartnerApplicationScreen> {
  static const fields = {
    'businessName': ('Tên doanh nghiệp', 'Business name'),
    'taxCode': ('Mã số thuế', 'Tax ID'),
    'address': ('Địa chỉ doanh nghiệp', 'Business address'),
    'bankName': ('Ngân hàng', 'Bank'),
    'bankAccountNumber': ('Số tài khoản', 'Account number'),
    'bankAccountHolder': ('Tên chủ tài khoản', 'Account holder'),
  };
  final form = GlobalKey<FormState>();
  late final repo = widget.repository ?? PartnerApplicationRepository();
  final controllers = {
    for (final key in fields.keys) key: TextEditingController(),
  };
  bool loading = true, saving = false;
  bool failed = false;
  String? status, reason;
  bool get en => Localizations.localeOf(context).languageCode == 'en';
  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final field in controllers.values) {
      field.dispose();
    }
    super.dispose();
  }

  void _populate(Map<String, dynamic>? data) {
    final state = data?['status'];
    if (data != null && !['PENDING', 'REJECTED', 'APPROVED'].contains(state))
      throw const FormatException();
    status = state;
    reason = data?['rejectionReason']?.toString();
    for (final entry in controllers.entries) {
      entry.value.text = data?[entry.key]?.toString() ?? '';
    }
  }

  Future<void> _load() async {
    setState(() {
      loading = true;
      failed = false;
    });
    try {
      final result = await repo.current();
      if (mounted) _populate(result);
    } catch (_) {
      failed = true;
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> _submit() async {
    if (saving || form.currentState?.validate() != true) return;
    setState(() => saving = true);
    try {
      final result = await repo.submit({
        for (final item in controllers.entries)
          item.key: item.value.text.trim(),
      }, resubmit: status == 'REJECTED');
      if (!mounted) return;
      _populate(result);
      FocusScope.of(context).unfocus();
    } catch (e) {
      if (mounted)
        FeedbackDialog.error.show(context, e.toString());
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final locked = status == 'APPROVED' || status == 'PENDING';
    final label = switch (status) {
      'APPROVED' => en ? 'Approved' : 'Đã duyệt',
      'PENDING' => en ? 'Awaiting review' : 'Đang chờ duyệt',
      'REJECTED' =>
        en
            ? 'Rejected · Update and resubmit'
            : 'Đã từ chối · Cập nhật và gửi lại',
      _ => en ? 'Business details' : 'Thông tin doanh nghiệp',
    };
    final styles = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(en ? 'Become a partner' : 'Đăng ký đối tác'),
        actions: [
          if (locked)
            IconButton(
              onPressed: loading ? null : _load,
              icon: const Icon(Icons.refresh_rounded),
            ),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 600),
            child: loading
                ? const Center(child: CircularProgressIndicator())
                : failed
                ? Center(
                    child: TextButton.icon(
                      onPressed: _load,
                      icon: const Icon(Icons.refresh_rounded),
                      label: Text(
                        en
                            ? 'Unable to load · Retry'
                            : 'Không tải được hồ sơ · Thử lại',
                      ),
                    ),
                  )
                : Form(
                    key: form,
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.all(AppShapes.gutterMobile),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text(label, style: styles.titleMedium),
                          if (status == 'REJECTED' &&
                              reason?.isNotEmpty == true)
                            Text(
                              reason!,
                              style: TextStyle(
                                color: Theme.of(context).colorScheme.error,
                              ),
                            ),
                          for (final field in fields.entries) ...[
                            if (field.key == 'bankName')
                              Padding(
                                padding: const EdgeInsets.only(top: 24),
                                child: Text(
                                  en ? 'Bank details' : 'Thông tin ngân hàng',
                                  style: styles.titleMedium,
                                ),
                              ),
                            const SizedBox(height: 16),
                            TextFormField(
                              controller: controllers[field.key],
                              readOnly: locked || saving,
                              keyboardType: field.key == 'bankAccountNumber'
                                  ? TextInputType.number
                                  : TextInputType.text,
                              decoration: InputDecoration(
                                labelText: en ? field.value.$2 : field.value.$1,
                                border: const OutlineInputBorder(),
                              ),
                              validator: (value) =>
                                  value == null || value.trim().isEmpty
                                  ? (en
                                        ? 'Required'
                                        : 'Vui lòng nhập thông tin')
                                  : null,
                            ),
                          ],
                          const SizedBox(height: 24),
                          if (saving)
                            const LinearProgressIndicator()
                          else if (!locked)
                            FilledButton(
                              onPressed: _submit,
                              child: Text(
                                status == 'REJECTED'
                                    ? (en ? 'Resubmit' : 'Gửi lại hồ sơ')
                                    : (en ? 'Submit application' : 'Gửi hồ sơ'),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
          ),
        ),
      ),
    );
  }
}
