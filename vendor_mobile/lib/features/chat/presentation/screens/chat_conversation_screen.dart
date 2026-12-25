import '../../../../core/data/vendor_repositories.dart';
import 'package:vendor_mobile/core/l10n/app_localizations.dart';
import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_shapes.dart';
import '../../../../core/data/vendor_store.dart';
import '../../../../core/models/vendor_models.dart';
import '../../../orders/presentation/screens/sub_order_detail_screen.dart';

class ChatConversationScreen extends StatefulWidget {
  final String conversationId;
  final String customerName;
  final String subOrderCode;
  final String? subOrderId;

  const ChatConversationScreen({
    super.key,
    required this.conversationId,
    required this.customerName,
    required this.subOrderCode,
    this.subOrderId,
  });

  @override
  State<ChatConversationScreen> createState() => _ChatConversationScreenState();
}

class _ChatConversationScreenState extends State<ChatConversationScreen> {
  final _db = VendorStore.instance;
  final _msgController = TextEditingController();
  final _scrollController = ScrollController();
  bool _loading = true;
  bool _loadFailed = false;
  bool _sending = false;

  Future<void> _loadMessages() async {
    setState(() {
      _loading = true;
      _loadFailed = false;
    });
    try {
      await VendorChatRepository().getMessages(widget.conversationId);
      if (mounted) _scrollToBottom();
    } catch (_) {
      if (mounted) setState(() => _loadFailed = true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _attachLink() async {
    String link = '';
    final url = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Gửi liên kết ảnh'),
        content: TextField(
          keyboardType: TextInputType.url,
          decoration: const InputDecoration(hintText: 'https://'),
          onChanged: (value) => link = value.trim(),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Hủy')),
          TextButton(onPressed: () {
            final uri = Uri.tryParse(link);
            if (uri == null || uri.scheme != 'https' || uri.host.isEmpty) {
              ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Liên kết HTTPS không hợp lệ.')));
              return;
            }
            Navigator.pop(ctx, link);
          }, child: const Text('Gửi')),
        ],
      ),
    );
    if (mounted && url != null) await _sendMessage(url, attachmentUrl: url);
  }

  @override
  void initState() {
    super.initState();
    _db.addListener(_onDbChanged);
    _loadMessages();
  }

  @override
  void dispose() {
    _db.removeListener(_onDbChanged);
    _msgController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  void _onDbChanged() {
    if (mounted) setState(() {});
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _scrollController.hasClients) {
        _scrollController.animateTo(
          _scrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 300),
          curve: Curves.easeOut,
        );
      }
    });
  }

  bool _isMyMessage(MessageModel msg) {
    final s = msg.senderId.trim().toLowerCase();
    return s.isNotEmpty && (
        s == _db.currentVendor.id ||
        s == _db.currentUser.id);
  }

  Future<void> _sendMessage(String text, {String? attachmentUrl}) async {
    if (_sending || _loading || _loadFailed || text.trim().isEmpty) return;
    setState(() => _sending = true);
    try {
      await VendorChatRepository().sendMessage(widget.conversationId, text.trim(), attachmentUrl: attachmentUrl);
      if (!mounted) return;
      if (_msgController.text == text) _msgController.clear();
      _scrollToBottom();
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Không gửi được tin nhắn: $error')));
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final messages = _db.messages[widget.conversationId] ?? [];
    final subOrder = _db.subOrders.where((o) =>
        o.id.isNotEmpty && o.id == widget.subOrderId).firstOrNull;
    final paid = subOrder?.paymentStatus == 'PAID';
    final phone = subOrder?.customerPhone.trim() ?? '';

    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back, color: AppColors.secondary),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
        title: Row(
          children: [
            Container(
              width: 36,
              height: 36,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                color: AppColors.secondaryContainer,
              ),
              child: Center(
                child: LocalizedText(
                  widget.customerName.isNotEmpty ? widget.customerName[0].toUpperCase() : 'K',
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: AppColors.onSecondaryContainer),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  LocalizedText(
                    widget.customerName,
                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: AppColors.onSurface),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Xem số điện thoại',
            icon: const Icon(Icons.contact_phone_outlined),
            onPressed: phone.isEmpty ? null : () => showDialog<void>(
              context: context,
              builder: (ctx) => AlertDialog(
                title: const Text('Số điện thoại khách hàng'),
                content: SelectableText(phone),
                actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Đóng'))],
              ),
            ),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            if (subOrder != null) Container(
              margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: AppColors.surfaceContainerLowest,
                borderRadius: AppShapes.radiusSm,
                boxShadow: AppShapes.shadowSm,
              ),
              child: Row(
                children: [
                  Container(
                    width: 36,
                    height: 36,
                    decoration: BoxDecoration(
                      color: AppColors.secondaryContainer,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: const Icon(Icons.surfing, color: AppColors.onSecondaryContainer, size: 20),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Flexible(
                              child: LocalizedText(
                                '#${subOrder.subOrderCode}',
                                style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: AppColors.secondary),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            const SizedBox(width: 4),
                            LocalizedText('• ${subOrder.quantity} khách', style: const TextStyle(fontSize: 10, color: AppColors.tertiary)),
                          ],
                        ),
                        LocalizedText(subOrder.serviceName, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: AppColors.onSurface), maxLines: 1, overflow: TextOverflow.ellipsis),
                        LocalizedText('${subOrder.slotDate} • ${subOrder.slotTime}', style: const TextStyle(fontSize: 10, color: AppColors.tertiary), maxLines: 1, overflow: TextOverflow.ellipsis),
                      ],
                    ),
                  ),
                  TextButton(
                    onPressed: () {
                      Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => SubOrderDetailScreen(subOrder: subOrder),
                        ),
                      );
                    },
                    style: TextButton.styleFrom(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                      backgroundColor: AppColors.secondaryContainer.withValues(alpha: 0.5),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    child: const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        LocalizedText('Xem đơn', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: AppColors.onSecondaryContainer)),
                        Icon(Icons.chevron_right, size: 14, color: AppColors.onSecondaryContainer),
                      ],
                    ),
                  ),
                ],
              ),
            ),

            // Messages Stream
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _loadFailed
                  ? Center(child: TextButton(onPressed: _loadMessages, child: const Text('Không tải được tin nhắn. Thử lại')))
                  : ListView.builder(
                controller: _scrollController,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                itemCount: messages.length + (paid ? 1 : 0),
                itemBuilder: (context, index) {
                  if (paid && index == 0) {
                    return _buildPaymentNoticeBubble(subOrder!);
                  }
                  final msgIndex = paid ? index - 1 : index;
                  final msg = messages[msgIndex];
                  final isMe = _isMyMessage(msg);

                  final prevMsg = msgIndex > 0 ? messages[msgIndex - 1] : null;
                  final nextMsg = msgIndex < messages.length - 1
                      ? messages[msgIndex + 1]
                      : null;

                  final isSameSenderAsPrev =
                      prevMsg != null && (_isMyMessage(prevMsg) == isMe);
                  final isLastOfGroup =
                      nextMsg == null || (_isMyMessage(nextMsg) != isMe);

                  return _buildMessageBubble(
                    msg: msg,
                    isMe: isMe,
                    isSameSenderAsPrev: isSameSenderAsPrev,
                    isLastOfGroup: isLastOfGroup,
                  );
                },
              ),
            ),

            // Quick Recommendation Reply Pills
            if (!_loading && !_loadFailed && !_sending)
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                child: Row(children: [
                  _buildQuickPill('Chào khách', 'Xin chào, mình có thể hỗ trợ gì cho bạn?'),
                  if ((_db.currentVendor.address ?? '').trim().isNotEmpty) ...[
                    const SizedBox(width: 8),
                    _buildQuickPill('Địa chỉ đối tác', _db.currentVendor.address!),
                  ],
                ]),
              ),
            AbsorbPointer(
              absorbing: _loading || _loadFailed || _sending,
              child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: AppColors.surfaceContainerLowest,
                boxShadow: [
                  BoxShadow(color: Colors.black.withValues(alpha: 0.04), blurRadius: 8, offset: const Offset(0, -2)),
                ],
              ),
              child: Row(
                children: [
                  IconButton(
                    icon: const Icon(Icons.add_link, color: AppColors.secondary, size: 22),
                    tooltip: 'Gửi liên kết ảnh',
                    onPressed: _attachLink,
                  ),
                  Expanded(
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      decoration: BoxDecoration(
                        color: AppColors.surfaceContainerLow,
                        borderRadius: BorderRadius.circular(24),
                      ),
                      child: TextField(
                        controller: _msgController,
                        style: const TextStyle(fontSize: 13),
                        decoration:  InputDecoration(
                          hintText: tr(context, 'Nhập tin nhắn cho khách...'),
                          hintStyle: TextStyle(fontSize: 12, color: AppColors.outline),
                          border: InputBorder.none,
                        ),
                        onSubmitted: _sendMessage,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  InkWell(
                    onTap: () => _sendMessage(_msgController.text),
                    borderRadius: BorderRadius.circular(20),
                    child: Container(
                      width: 40,
                      height: 40,
                      decoration: const BoxDecoration(
                        shape: BoxShape.circle,
                        color: AppColors.secondary,
                      ),
                      child: const Icon(Icons.send, color: Colors.white, size: 18),
                    ),
                  ),
                ],
              ),
            ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPaymentNoticeBubble(SubOrderModel order) {
    return Center(
      child: Container(
        margin: const EdgeInsets.only(top: 4, bottom: 16),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        constraints: const BoxConstraints(maxWidth: 330),
        decoration: BoxDecoration(
          color: AppColors.surfaceContainerLowest,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: AppColors.primary.withValues(alpha: 0.2),
            width: 0.8,
          ),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.03),
              blurRadius: 6,
              offset: const Offset(0, 2),
            ),
          ],
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 30,
              height: 30,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: AppColors.primaryContainer.withValues(alpha: 0.6),
              ),
              child: const Icon(Icons.check_circle_rounded, color: AppColors.primary, size: 18),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const LocalizedText(
                    'Khách đã thanh toán',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.bold,
                      color: AppColors.onSurface,
                    ),
                  ),
                  const SizedBox(height: 2),
                  LocalizedText(
                    '${order.customerName} đã đặt dịch vụ #${order.subOrderCode} • Tổng ${order.totalPrice.toStringAsFixed(0)} đ',
                    style: const TextStyle(
                      fontSize: 11,
                      color: AppColors.onSurfaceVariant,
                      height: 1.3,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildMessageBubble({
    required MessageModel msg,
    required bool isMe,
    required bool isSameSenderAsPrev,
    required bool isLastOfGroup,
  }) {
    // Tách biệt rõ ràng: tin nhắn cùng người nói giãn 4px, đổi người nói giãn 14px
    final topSpacing = isSameSenderAsPrev ? 4.0 : 14.0;
    final customerInitial = widget.customerName.isNotEmpty
        ? widget.customerName[0].toUpperCase()
        : 'K';

    return Padding(
      padding: EdgeInsets.only(top: topSpacing, bottom: 2),
      child: Row(
        mainAxisAlignment: isMe ? MainAxisAlignment.end : MainAxisAlignment.start,
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          if (!isMe) ...[
            if (isLastOfGroup)
              Container(
                width: 28,
                height: 28,
                margin: const EdgeInsets.only(right: 8, bottom: 2),
                decoration: const BoxDecoration(
                  shape: BoxShape.circle,
                  color: AppColors.secondaryContainer,
                ),
                child: Center(
                  child: LocalizedText(
                    customerInitial,
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.bold,
                      color: AppColors.onSecondaryContainer,
                    ),
                  ),
                ),
              )
            else
              const SizedBox(width: 36),
          ],
          Flexible(
            child: Container(
              constraints: BoxConstraints(
                maxWidth: MediaQuery.of(context).size.width * 0.74,
              ),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: isMe ? AppColors.secondary : AppColors.surfaceContainerLowest,
                borderRadius: BorderRadius.only(
                  topLeft: Radius.circular(isMe ? 18 : (isSameSenderAsPrev ? 6 : 18)),
                  topRight: Radius.circular(isMe ? (isSameSenderAsPrev ? 6 : 18) : 18),
                  bottomLeft: Radius.circular(isMe ? 18 : (isLastOfGroup ? 4 : 6)),
                  bottomRight: Radius.circular(isMe ? (isLastOfGroup ? 4 : 6) : 18),
                ),
                border: isMe
                    ? null
                    : Border.all(
                        color: AppColors.outlineVariant.withValues(alpha: 0.35),
                        width: 0.8,
                      ),
                boxShadow: [
                  BoxShadow(
                    color: isMe
                        ? AppColors.secondary.withValues(alpha: 0.18)
                        : Colors.black.withValues(alpha: 0.04),
                    blurRadius: 6,
                    offset: const Offset(0, 2),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment:
                    isMe ? CrossAxisAlignment.end : CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  LocalizedText(
                    msg.content,
                    style: TextStyle(
                      fontSize: 13.5,
                      color: isMe ? Colors.white : AppColors.onSurface,
                      height: 1.42,
                    ),
                  ),
                  const SizedBox(height: 5),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      LocalizedText(
                        '${msg.sentAt.hour.toString().padLeft(2, '0')}:${msg.sentAt.minute.toString().padLeft(2, '0')}',
                        style: TextStyle(
                          fontSize: 10,
                          color: isMe
                              ? Colors.white.withValues(alpha: 0.75)
                              : AppColors.outline,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                      if (isMe) ...[
                        const SizedBox(width: 4),
                        Icon(
                          msg.isRead ? Icons.done_all : Icons.done,
                          size: 13,
                          color: Colors.white70,
                        ),
                      ],
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildQuickPill(String title, String fullText) {
    return InkWell(
      onTap: () {
        _msgController.value = TextEditingValue(
          text: fullText,
          selection: TextSelection.collapsed(offset: fullText.length),
        );
      },
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(
          color: AppColors.surfaceContainerLowest,
          borderRadius: BorderRadius.circular(16),
          boxShadow: AppShapes.shadowSm,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.flash_on, size: 13, color: AppColors.secondary),
            const SizedBox(width: 4),
            LocalizedText(title, style: const TextStyle(fontSize: 11, color: AppColors.onSurface)),
          ],
        ),
      ),
    );
  }
}
