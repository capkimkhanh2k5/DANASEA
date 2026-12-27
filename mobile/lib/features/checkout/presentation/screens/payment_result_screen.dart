import 'package:qr_flutter/qr_flutter.dart';
import 'checkout_screen.dart';
import '../../../../core/data/vnpay_sandbox.dart';
import 'vnpay_sandbox_screen.dart';
import '../widgets/payment_logo.dart';
import 'package:mobile/core/widgets/feedback_dialog.dart';
import 'dart:async';
import 'package:mobile/core/l10n/app_localizations.dart';
import 'package:flutter/material.dart';
import '../../../cart/data/cart_manager.dart';
import 'package:share_plus/share_plus.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../../core/auth/auth_session.dart';
import '../../../../core/data/order_repository.dart';
import '../../../../core/data/payment_repository.dart';
import '../../../../core/models/danasea_models.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/theme/app_typography.dart';
import '../../../../shared/widgets/app_pill_button.dart';
import '../../presentation/screens/e_ticket_qr_screen.dart';
import '../../../orders/presentation/screens/order_detail_screen.dart';

class PaymentResultScreen extends StatefulWidget {
  final MasterOrderModel masterOrder;
  final PaymentProvider provider;
  final bool isSuccess;
  final bool openGateway;
  final PaymentIntentModel? paymentIntent;
  final OrderPaymentRecord? initialPayment;
  final String? paymentId;

  const PaymentResultScreen({
    super.key,
    required this.masterOrder,
    required this.provider,
    this.isSuccess = false,
    this.openGateway = false,
    this.paymentIntent,
    this.initialPayment,
    this.paymentId,
  });

  @override
  State<PaymentResultScreen> createState() => _PaymentResultScreenState();
}

class _PaymentResultScreenState extends State<PaymentResultScreen>
    with WidgetsBindingObserver {
  Timer? _pollingTimer;
  Timer? _clock;
  bool get _canPay => _effectiveStatus == 'PENDING' && _order.paymentOpen;
  final PaymentRepository _paymentRepository = PaymentRepository();
  final OrderRepository _orderRepository = OrderRepository();
  late final TextEditingController _paypalOrderController;

  late MasterOrderModel _order;
  OrderPaymentRecord? _payment;
  List<OrderPaymentRecord> _orderPayments = const [];
  bool _loadingStatus = false;
  bool _capturingPayPal = false;
  bool _captureUncertain = false;
  bool _downloadingReceipt = false;
  String? _error;
  late String _captureIdempotencyKey;

  String? get _effectivePaymentId =>
      _payment?.id ??
      widget.paymentId ??
      widget.initialPayment?.id ??
      widget.paymentIntent?.paymentId;

  String get _effectiveStatus {
    if (_order.status == MasterOrderStatus.paid ||
        _order.status == MasterOrderStatus.partiallyCompleted ||
        _order.status == MasterOrderStatus.completed) {
      return 'SUCCESS';
    }
    if (_order.status == MasterOrderStatus.cancelled) {
      if (_payment?.status.toUpperCase() == 'SUCCESS') return 'RECONCILING';
      return 'CANCELLED';
    }
    final raw = _payment?.status ?? widget.paymentIntent?.status;
    if (raw != null && raw.isNotEmpty) return raw.toUpperCase();
    return widget.isSuccess ? 'SUCCESS' : 'PENDING';
  }

  bool get _isConfirmedSuccess => _effectiveStatus == 'SUCCESS';

  bool get _isPending => const {'PENDING', 'PROCESSING', 'RECONCILING'}.contains(_effectiveStatus);

  PaymentProvider get _effectiveProvider {
    final raw = _payment?.provider ?? widget.paymentIntent?.provider;
    if (raw != null && raw.isNotEmpty) {
      return PaymentRepository.providerFromBackend(raw);
    }
    return widget.provider;
  }

  String get _qrData {
    final code = _payment?.qrCodeUrl?.trim();
    if (code != null && code.isNotEmpty) return code;
    return widget.paymentIntent?.qrCode?.trim() ?? '';
  }

  String? get _paymentUrl {
    final url = _payment?.paymentUrl?.trim();
    if (url != null && url.isNotEmpty) return url;
    final ref = widget.paymentIntent?.paymentReference.trim();
    if (ref != null && ref.isNotEmpty) return ref;
    return null;
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _order = widget.masterOrder;
    _clock = Timer.periodic(const Duration(seconds: 1), (clock) {
      if (!mounted || !_isPending) {
        clock.cancel();
        return;
      }
      setState(() {});
    });
    _payment = widget.initialPayment;
    _captureIdempotencyKey = PaymentRepository.generateIdempotencyKey('cap');
    _paypalOrderController = TextEditingController(
      text: widget.initialPayment?.providerOrderId ?? '',
    );
    if (_isConfirmedSuccess) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _syncCart();
      });
    }
    if (widget.openGateway && _canPay && _qrData.isEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _openPaymentUrl();
      });
    } else {
      _refreshPaymentState();
      _startPolling();
    }
  }

  void _syncCart() {
    final cart = CartManager.instance;
    cart.applyOrder(_order);
    if (_order.customerId != AuthSession.instance.profile?['id']) return;
    if (_payment?.masterOrderId == _order.id && _payment?.status.toUpperCase() == 'SUCCESS') {
      cart.finishOrder(_order.id, paid: true);
    }
  }

  void _startPolling() {
    _pollingTimer?.cancel();
    _pollingTimer = Timer.periodic(const Duration(seconds: 4), (_) {
      if (!mounted) return;
      if (_isConfirmedSuccess) {
        _pollingTimer?.cancel();
        return;
      }
      _refreshPaymentState(isSilent: true);
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _refreshPaymentState();
    }
  }

  @override
  void dispose() {
    _clock?.cancel();
    _pollingTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    _paypalOrderController.dispose();
    super.dispose();
  }

  int _captureRevision = 0;
  bool _refreshInFlight = false;

  Future<T?> _optional<T>(Future<T> request) async {
    try {
      return await request;
    } catch (_) {
      return null;
    }
  }

  Future<void> _refreshPaymentState({bool isSilent = false}) async {
    if (_refreshInFlight || _capturingPayPal || _gatewayBusy) return;
    _refreshInFlight = true;
    final captureRevision = _captureRevision;
    if (!isSilent) {
      setState(() {
        _loadingStatus = true;
        _error = null;
      });
    }
    try {
      final pid = _effectivePaymentId;
      final orderId = _order.id;
      // A missing provider detail must not discard a confirmed order response.
      final (detail, payments, fresh) = await (
        pid == null || pid.isEmpty
            ? Future<OrderPaymentRecord?>.value()
            : _optional(_paymentRepository.getPaymentDetail(pid)),
        _optional(_paymentRepository.getOrderStatus(orderId)),
        _optional(_orderRepository.detail(orderId)),
      ).wait;
      if (!mounted || _capturingPayPal || _captureRevision != captureRevision) return;
      final validOrder = fresh?.id == orderId && fresh?.customerId == _order.customerId;
      final history = payments?.where((p) => p.masterOrderId == orderId).toList();
      final matchingDetail = detail?.masterOrderId == orderId && detail?.id == pid ? detail : null;
      if (!validOrder && matchingDetail == null && (history == null || history.isEmpty)) {
        throw AuthFailure('Không tải được trạng thái thanh toán. Vui lòng thử lại.');
      }
      final resolvedPayment = history?.where((p) => p.status.toUpperCase() == 'SUCCESS').firstOrNull ??
          matchingDetail ?? history?.where((p) => pid == null || p.id == pid).firstOrNull ?? _payment;
      setState(() {
        if (validOrder) _order = fresh!;
        if (history != null) _orderPayments = history;
        _payment = resolvedPayment;
        if (_isConfirmedSuccess) _error = null;
        if (_paypalOrderController.text.trim().isEmpty &&
            resolvedPayment?.providerOrderId != null &&
            resolvedPayment!.providerOrderId!.isNotEmpty) {
          _paypalOrderController.text = resolvedPayment.providerOrderId!;
        }
      });
      _syncCart();
      if (_isConfirmedSuccess || _order.status == MasterOrderStatus.cancelled) {
        _pollingTimer?.cancel();
      }
    } on AuthFailure catch (e) {
      if (mounted && !isSilent) {
        setState(() => _error = e.message);
      }
    } catch (_) {
      if (mounted && !isSilent) {
        setState(
          () => _error = 'Không tải được trạng thái thanh toán. Vui lòng thử lại.',
        );
      }
    } finally {
      _refreshInFlight = false;
      if (mounted && !isSilent) {
        setState(() => _loadingStatus = false);
      }
    }
  }

  Future<void> _capturePayPal() async {
    if (_capturingPayPal || _captureUncertain) return;
    final pid = _effectivePaymentId;
    final paypalOrderId = _paypalOrderController.text.trim();
    if (pid == null || pid.isEmpty) {
      FeedbackDialog.error.show(context, 'Không tìm thấy mã giao dịch thanh toán.');
      return;
    }
    if (paypalOrderId.isEmpty) {
      FeedbackDialog.warning.show(context, 'Vui lòng nhập mã đơn PayPal (PayPal Order ID).');
      return;
    }

    setState(() {
      _captureRevision++;
      _capturingPayPal = true;
      _error = null;
    });
    try {
      final captured = await _paymentRepository.capturePayPalOrder(
        paymentId: pid,
        paypalOrderId: paypalOrderId,
        idempotencyKey: _captureIdempotencyKey,
      );
      if (!mounted) return;
      if (captured.masterOrderId != _order.id || captured.id != pid) {
        throw AuthFailure('Không thể xác nhận mã giao dịch.');
      }
      setState(() => _payment = captured);
      _syncCart();
      if (_isConfirmedSuccess) _pollingTimer?.cancel();
      if (captured.status.toUpperCase() == 'SUCCESS') {
        FeedbackDialog.success.show(context, 'Xác nhận thanh toán PayPal thành công!');
      }
    } on AuthFailure catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        if (e.status == 0 || e.status >= 500) {
          _captureUncertain = true;
        }
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error =
            'Chưa xác định được kết quả capture PayPal. Vui lòng kiểm tra trạng thái thanh toán trước khi thử lại.';
        _captureUncertain = true;
      });
    } finally {
      if (mounted) {
        setState(() => _capturingPayPal = false);
      }
    }
  }

  Future<void> _downloadReceiptPdf() async {
    if (_downloadingReceipt) return;
    setState(() => _downloadingReceipt = true);
    try {
      final receipt = await _orderRepository.receipt(_order.id);
      final pdfBytes = await _orderRepository.receiptPdf(_order.id);
      if (!mounted) return;
      final code = receipt.receiptCode.replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '_');
      await SharePlus.instance.share(ShareParams(
        files: [XFile.fromData(pdfBytes, mimeType: 'application/pdf')],
        fileNameOverrides: ['DANASEA_Receipt_$code.pdf'],
      ));
    } on AuthFailure catch (e) {
      if (mounted) {
        FeedbackDialog.error.show(context, e.message);
      }
    } catch (_) {
      if (mounted) {
        FeedbackDialog.error.show(context, 'Không tải được biên nhận PDF.');
      }
    } finally {
      if (mounted) {
        setState(() => _downloadingReceipt = false);
      }
    }
  }

  bool _gatewayBusy = false;
  bool get _sandbox => _effectiveProvider == PaymentProvider.vnpay &&
      VnpaySandbox.isSandbox(Uri.tryParse(_paymentUrl ?? '') ?? Uri());

  Future<void> _openPaymentUrl({bool importReturn = false}) async {
    final url = _paymentUrl;
    if ((!importReturn && !_canPay) || _gatewayBusy || _isConfirmedSuccess || url == null || url.isEmpty) return;
    setState(() => _gatewayBusy = true);
    _pollingTimer?.cancel();
    try {
      final uri = Uri.parse(url);
      if (_sandbox) {
        final session = AuthSession.instance;
        if (session.profile?['id'] != _order.customerId) {
          throw AuthFailure('Tài khoản đã thay đổi. Vui lòng mở lại đơn hàng.');
        }
        final flow = VnpaySandbox.parse(session, uri, _effectivePaymentId ?? '');
        if (!await flow.enabled()) {
          throw AuthFailure('Máy chủ chưa bật xác minh VNPAY Sandbox.');
        }
        if (!mounted) return;
        if (importReturn) {
          final text = (await Clipboard.getData(Clipboard.kTextPlain))?.text;
          final callback = Uri.tryParse(text?.trim() ?? '');
          if (callback == null || !flow.matches(callback)) {
            throw AuthFailure('Hãy sao chép địa chỉ trang DANASEA sau khi VNPAY chuyển về.');
          }
          await flow.verify(callback);
        } else {
          await Navigator.of(context).push<void>(MaterialPageRoute(
            builder: (_) => VnpaySandboxScreen(flow: flow),
          ));
        }
      } else if (!importReturn) {
        if (!const {'http', 'https'}.contains(uri.scheme) ||
            !await launchUrl(uri, mode: LaunchMode.externalApplication)) {
          throw AuthFailure('Không thể mở trang thanh toán.');
        }
      }
    } on AuthFailure catch (e) {
      if (mounted) FeedbackDialog.error.show(context, tr(context,e.message));
    } catch (_) {
      if (mounted) FeedbackDialog.error.show(context, tr(context,'Không thể mở trang thanh toán.'));
    } finally {
      if (mounted) {
        setState(() => _gatewayBusy = false);
        _startPolling();
        await _refreshPaymentState();
      }
    }
  }

  String _formatPrice(num price) {
    final str = price.round().toString();
    final buffer = StringBuffer();
    int count = 0;
    for (int i = str.length - 1; i >= 0; i--) {
      buffer.write(str[i]);
      count++;
      if (count % 3 == 0 && i > 0) {
        buffer.write('.');
      }
    }
    return '${buffer.toString().split('').reversed.join()} đ';
  }

  String _getProviderName(PaymentProvider p) {
    switch (p) {
      case PaymentProvider.vnpay:
        return 'VNPAY Cổng thanh toán';
      case PaymentProvider.momo:
        return 'Ví MoMo';
      case PaymentProvider.sepay:
        return 'VietQR (SePay)';
      case PaymentProvider.payos:
        return 'PayOS (VietQR)';
      case PaymentProvider.zalopay:
        return 'Ví ZaloPay';
      case PaymentProvider.paypal:
        return 'PayPal Quốc tế';
    }
  }

  @override
  Widget build(BuildContext context) {
    final isSuccess = _isConfirmedSuccess;
    final isPending = _isPending;
    final email =
        (AuthSession.instance.profile?['email']?.toString() ?? '').trim();
    final createdAt =
        (_payment?.createdAt ??
                widget.paymentIntent?.createdAt ??
                _order.createdAt)
            .toLocal();
    final expiresAt = (_order.paymentDeadline ?? _payment?.expiresAt)?.toLocal();
    final seconds = ((expiresAt?.difference(DateTime.now()).inMilliseconds ?? 0) / 1000).ceil();
    final qrData = _qrData;
    final amount =
        _payment?.amount ?? widget.paymentIntent?.amount ?? _order.totalAmount;
    final txnDisplay =
        (_payment?.providerTransactionId?.isNotEmpty == true)
        ? _payment!.providerTransactionId!
        : (_payment?.providerOrderId?.isNotEmpty == true)
        ? _payment!.providerOrderId!
        : (_effectivePaymentId ?? 'Đang chờ xác nhận');

    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        automaticallyImplyLeading: false,
        title: LocalizedText(
          _isPending ? 'Chờ thanh toán' : 'Kết quả thanh toán',
          style: AppTypography.headlineSm(color: AppColors.onSurface),
        ),
        centerTitle: true,
        actions: [
          IconButton(
            tooltip: tr(context, 'Làm mới'),
            onPressed: _loadingStatus ? null : _refreshPaymentState,
            icon: _loadingStatus
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.refresh_rounded, color: AppColors.tertiary),
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(AppShapes.gutterMobile),
        child: Column(
          children: [
            const SizedBox(height: 12),

            // SUCCESS / PENDING / FAILED ICON & STATUS
            SizedBox(
              width: 80,
              height: 80,
              child: Icon(
                isSuccess
                    ? Icons.check_circle_rounded
                    : isPending
                    ? Icons.schedule_rounded
                    : Icons.error_rounded,
                size: 24,
                color: isSuccess ? AppColors.secondary : isPending ? AppColors.iconWarning : AppColors.error,
              ),
            ),
            const SizedBox(height: 16),
            LocalizedText(
              isSuccess
                  ? 'Thanh toán thành công!'
                  : isPending
                  ? 'Đang chờ xác nhận thanh toán'
                  : 'Thanh toán chưa hoàn tất',
              style: AppTypography.headlineLgMobile(
                color: isSuccess
                    ? AppColors.secondary
                    : isPending
                    ? AppColors.primary
                    : AppColors.error,
              ),
            ),
            const SizedBox(height: 6),
            LocalizedText(
              isSuccess
                  ? 'Đã nhận thanh toán. Xem trạng thái từng dịch vụ trong chi tiết đơn.'
                  : _effectiveStatus == 'RECONCILING'
                  ? 'Đang đối soát giao dịch.'
                  : isPending
                  ? 'Yêu cầu thanh toán đã được khởi tạo trên máy chủ. Vui lòng hoàn tất trên cổng thanh toán và kiểm tra lại trạng thái.'
                  : 'Giao dịch bị gián đoạn, vui lòng kiểm tra lại phương thức thanh toán.',
              textAlign: TextAlign.center,
              style: AppTypography.bodySm(color: AppColors.onSurfaceVariant),
            ),
            if (_error != null) ...[
              const SizedBox(height: 12),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(AppShapes.spaceSm),
                decoration: BoxDecoration(
                  color: AppColors.errorContainer,
                  borderRadius: AppShapes.radiusDefault,
                ),
                child: LocalizedText(
                  _error!,
                  style: AppTypography.bodySm(color: AppColors.error),
                ),
              ),
            ],
            const SizedBox(height: 24),

            // TRANSACTION DETAILS CARD
            Container(
              padding: const EdgeInsets.all(AppShapes.spaceMd),
              decoration: BoxDecoration(
                color: AppColors.surfaceContainerLowest,
                borderRadius: AppShapes.radiusDefault,
                boxShadow: AppShapes.shadowLevel1,
                border: Border.all(color: AppColors.borderSubtle),
              ),
              child: Column(
                children: [
                  _buildDetailRow('Mã đơn hàng:', '#${_order.id}'),
                  if (_effectivePaymentId != null) ...[
                    const Divider(height: 16),
                    _buildDetailRow('Mã thanh toán:', '#$_effectivePaymentId'),
                  ],
                  const Divider(height: 16),
                  _buildDetailRow(
                    'Cổng thanh toán:',
                    _getProviderName(_effectiveProvider),
                    provider: _effectiveProvider,
                  ),
                  const Divider(height: 16),
                  _buildDetailRow('Trạng thái thanh toán:', _effectiveStatus),
                  const Divider(height: 16),
                  _buildDetailRow('Mã giao dịch:', txnDisplay),
                  const Divider(height: 16),
                  _buildDetailRow(
                    'Thời gian:',
                    '${createdAt.hour.toString().padLeft(2, '0')}:${createdAt.minute.toString().padLeft(2, '0')} • ${createdAt.day}/${createdAt.month}/${createdAt.year}',
                  ),
                  if (expiresAt != null && isPending) ...[
                    const Divider(height: 16),
                    _buildDetailRow(
                      'Hạn thanh toán:',
                      '${expiresAt.hour.toString().padLeft(2, '0')}:${expiresAt.minute.toString().padLeft(2, '0')} • ${expiresAt.day}/${expiresAt.month}/${expiresAt.year}',
                    ),
                  ],
                  const Divider(height: 16),
                  _buildDetailRow(
                    'Số lượng dịch vụ:',
                    '${_order.subOrders.length} dịch vụ',
                  ),
                  if (_orderPayments.length > 1) ...[
                    const Divider(height: 16),
                    _buildDetailRow(
                      'Số lần giao dịch:',
                      '${_orderPayments.length} giao dịch',
                    ),
                  ],
                  if (_payment?.lastError != null &&
                      _payment!.lastError!.isNotEmpty) ...[
                    const Divider(height: 16),
                    _buildDetailRow('Ghi chú hệ thống:', _payment!.lastError!),
                  ],
                  const Divider(height: 16),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: LocalizedText(
                          isSuccess
                              ? 'Tổng tiền đã thanh toán:'
                              : 'Tổng tiền cần thanh toán:',
                          style: AppTypography.labelLg(
                            color: AppColors.onSurface,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      LocalizedText(
                        _formatPrice(amount),
                        style: AppTypography.headlineSm(
                          color: AppColors.primary,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // PAYMENT REDIRECT URL / REFERENCE BOX (WHEN PENDING)
            if (_effectiveStatus == 'RECONCILING')
              const LocalizedText('Cổng thanh toán đã ghi nhận tiền nhưng đơn đã hủy. Vui lòng liên hệ hỗ trợ và không thanh toán lại.'),
            if (_canPay && seconds > 0) ...[
              Center(child: Text(tr(context, 'Thời gian còn lại: {0}').replaceFirst('{0}',
                '${(seconds ~/ 60).toString().padLeft(2, '0')}:${(seconds % 60).toString().padLeft(2, '0')}',
              ))),
              if (qrData.isNotEmpty) ...[
                Center(child: QrImageView(data: qrData, size: 220, backgroundColor: Colors.white)),
                const Center(child: LocalizedText('Quét mã để thanh toán')),
              ],
              const SizedBox(height: 16),
            ],
            if (_canPay && _paymentUrl != null && _paymentUrl!.isNotEmpty) ...[
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(AppShapes.spaceSm),
                decoration: BoxDecoration(
                  color: AppColors.surfaceContainerLowest,
                  borderRadius: AppShapes.radiusDefault,
                  border: Border.all(
                    color: AppColors.secondary.withValues(alpha: 0.3),
                    width: 1,
                  ),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.03),
                      blurRadius: 6,
                      offset: const Offset(0, 2),
                    ),
                  ],
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Padding(
                          padding: const EdgeInsets.all(7),
                          child: PaymentLogo(_effectiveProvider),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                _sandbox ? 'VNPAY Sandbox' : 'Cổng thanh toán ${_getProviderName(_effectiveProvider)} đã sẵn sàng',
                                style: AppTypography.labelMd(
                                  color: AppColors.onSurface,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                _sandbox
                                    ? tr(context,'Thanh toán trong ứng dụng. Nếu đã trả trên Chrome, hãy sao chép địa chỉ trang kết quả DANASEA rồi chọn dán bên dưới.')
                                    : 'Nhấn để mở trình duyệt hoàn tất thanh toán hoặc sao chép liên kết.',
                                style: AppTypography.bodySm(
                                  color: AppColors.onSurfaceVariant,
                                ).copyWith(fontSize: 11),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.secondary,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(16),
                          ),
                          padding: const EdgeInsets.symmetric(vertical: 12),
                        ),
                        onPressed: _gatewayBusy ? null : () => _openPaymentUrl(),
                        icon: const Icon(
                          Icons.open_in_browser_rounded,
                          size: 22,
                          color: Colors.white,
                        ),
                        label: const Text(
                          'Mở trang thanh toán ngay',
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 13.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    if (_sandbox)
                      Center(child: TextButton.icon(
                        onPressed: _gatewayBusy ? null : () => _openPaymentUrl(importReturn: true),
                        icon: const Icon(Icons.content_paste),
                        label: const LocalizedText('Dán liên kết kết quả để xác minh'),
                      ))
                    else
                    Center(
                      child: TextButton.icon(
                        onPressed: () {
                          Clipboard.setData(ClipboardData(text: _paymentUrl!));
                          FeedbackDialog.success.show(context, 'Đã sao chép liên kết! Bạn có thể dán vào trình duyệt để thanh toán.');
                        },
                        icon: const Icon(
                          Icons.copy_rounded,
                          size: 22,
                          color: AppColors.tertiary,
                        ),
                        label: const Text(
                          'Sao chép liên kết thanh toán',
                          style: TextStyle(
                            color: AppColors.secondary,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
            ],

            // PAYPAL CAPTURE BOX (WHEN PAYPAL & PENDING)
            if (_canPay && _effectiveProvider == PaymentProvider.paypal) ...[
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(AppShapes.spaceSm),
                decoration: BoxDecoration(
                  color: AppColors.surfaceContainerLowest,
                  borderRadius: AppShapes.radiusDefault,
                  border: Border.all(color: AppColors.borderSubtle),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    LocalizedText(
                      'Xác nhận đơn PayPal (Capture)',
                      style: AppTypography.labelLg(color: AppColors.onSurface),
                    ),
                    const SizedBox(height: 4),
                    LocalizedText(
                      'Sau khi chấp thuận thanh toán trên PayPal, nhập hoặc xác nhận mã PayPal Order ID để hoàn tất thu tiền.',
                      style: AppTypography.bodySm(
                        color: AppColors.onSurfaceVariant,
                      ).copyWith(fontSize: 11),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _paypalOrderController,
                      enabled: !_capturingPayPal && !_captureUncertain,
                      decoration: InputDecoration(
                        labelText: tr(context, 'Mã đơn PayPal (PayPal Order ID)'),
                        hintText: 'PAYPAL-ORDER-ID',
                        isDense: true,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                    ),
                    if (_captureUncertain) ...[
                      const SizedBox(height: 8),
                      LocalizedText(
                        'Chưa xác định được kết quả capture PayPal. Vui lòng bấm Kiểm tra trạng thái thanh toán trước khi gửi lại.',
                        style: AppTypography.bodySm(color: AppColors.error),
                      ),
                    ],
                    const SizedBox(height: 10),
                    AppPillButton(
                      label: _capturingPayPal
                          ? 'Đang xác nhận PayPal...'
                          : 'Xác nhận thanh toán PayPal',
                      variant: AppButtonVariant.primary,
                      width: double.infinity,
                      onPressed: (_capturingPayPal || _captureUncertain)
                          ? null
                          : _capturePayPal,
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
            ],

            // INSTRUCTION BOX
            if (isSuccess)
              Container(
                padding: const EdgeInsets.all(AppShapes.spaceSm),
                decoration: BoxDecoration(
                  color: AppColors.surfaceContainerLow,
                  borderRadius: AppShapes.radiusDefault,
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.mark_email_read_rounded,
                      size: 24,
                      color: AppColors.secondary,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: LocalizedText(
                        email.isNotEmpty
                            ? 'Vé điện tử QR và thông tin chi tiết đã được gửi đến email $email'
                            : 'Vé điện tử QR và thông tin chi tiết đã được cập nhật trong đơn hàng của bạn.',
                        style: AppTypography.bodySm(
                          color: AppColors.onSurface,
                        ).copyWith(fontSize: 12),
                      ),
                    ),
                  ],
                ),
              ),
            const SizedBox(height: 20),

            // ACTION BUTTONS
            if (_order.paymentOpen &&
                const {'PENDING', 'FAILED', 'CANCELLED', 'EXPIRED'}.contains(_effectiveStatus)) ...[
              AppPillButton(
                label: _effectiveStatus == 'PENDING'
                    ? 'Đổi cổng thanh toán'
                    : 'Thử thanh toán lại',
                width: double.infinity,
                onPressed: () {
                  if (!_order.paymentOpen) {
                    _refreshPaymentState();
                    return;
                  }
                  Navigator.pushReplacement(context,MaterialPageRoute(
                    builder: (_) => CheckoutScreen(masterOrder:_order),
                  ));
                },
              ),
              const SizedBox(height: 12),
            ],
            if (!isSuccess) ...[
              AppPillButton(
                label: _loadingStatus
                    ? 'Đang kiểm tra trạng thái...'
                    : 'Kiểm tra trạng thái thanh toán',
                variant: AppButtonVariant.primary,
                leadingIcon: Icons.sync_rounded,
                width: double.infinity,
                onPressed: _loadingStatus ? null : _refreshPaymentState,
              ),
              const SizedBox(height: 12),
            ],
            if (isSuccess && _order.subOrders.any((s) => s.status == SubOrderStatus.confirmed)) ...[
              AppPillButton(
                label: 'Xem vé QR check-in',
                variant: AppButtonVariant.primary,
                leadingIcon: Icons.qr_code_2_rounded,
                width: double.infinity,
                onPressed: () {
                  Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => ETicketQrScreen(
                        masterOrder: _order,
                        subOrder: _order.subOrders.isNotEmpty ? _order.subOrders.first : null,
                        allSubOrders: _order.subOrders,
                      ),
                    ),
                  );
                },
              ),
              const SizedBox(height: 12),
            ],
            if (isSuccess) ...[
              AppPillButton(
                label: _downloadingReceipt
                    ? 'Đang tải biên nhận...'
                    : 'Lưu hoặc chia sẻ biên nhận (PDF)',
                variant: AppButtonVariant.secondary,
                leadingIcon: Icons.receipt_long_rounded,
                width: double.infinity,
                onPressed: _downloadingReceipt ? null : _downloadReceiptPdf,
              ),
              const SizedBox(height: 12),
            ],
            AppPillButton(
              label: 'Xem chi tiết đơn hàng',
              variant: AppButtonVariant.secondary,
              leadingIcon: Icons.receipt_rounded,
              width: double.infinity,
              onPressed: () {
                Navigator.pushReplacement(
                  context,
                  MaterialPageRoute(
                    builder: (_) => OrderDetailScreen(masterOrder: _order),
                  ),
                );
              },
            ),
            const SizedBox(height: 12),
            TextButton.icon(
              onPressed: () {
                Navigator.of(context).popUntil((route) => route.isFirst);
              },
              icon: const Icon(Icons.arrow_back_rounded, size: 22, color: AppColors.tertiary),
              label: const LocalizedText('Về trang Khám phá'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildDetailRow(String label, String value, {PaymentProvider? provider}) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        LocalizedText(
          label,
          style: AppTypography.bodySm(color: AppColors.onSurfaceVariant),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              if (provider != null) ...[
                PaymentLogo(provider),
                const SizedBox(width: 6),
              ],
              Flexible(
                child: LocalizedText(
                  value,
                  textAlign: TextAlign.right,
                  style: AppTypography.labelMd(
                    color: AppColors.onSurface,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
