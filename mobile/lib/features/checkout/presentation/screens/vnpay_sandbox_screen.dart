import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';
import '../../../../core/auth/auth_session.dart';
import '../../../../core/data/vnpay_sandbox.dart';
import '../../../../core/l10n/app_localizations.dart';

class VnpaySandboxScreen extends StatefulWidget {
  const VnpaySandboxScreen({super.key, required this.flow});
  final VnpaySandbox flow;

  @override
  State<VnpaySandboxScreen> createState() => _VnpaySandboxScreenState();
}

class _VnpaySandboxScreenState extends State<VnpaySandboxScreen>
    with WidgetsBindingObserver {
  WebViewController? _controller;
  Uri? _callback;
  bool _busy = false;
  bool _error = false;
  int _progress = 0;

  @override
  void initState() {
    super.initState();
    widget.flow.setVisible(true);
    WidgetsBinding.instance.addObserver(this);
    _open();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.flow.setVisible(false);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed &&
        _error &&
        _callback != null &&
        !_busy) {
      _submit(_callback!, retry: true);
    }
  }

  Future<void> _open() async {
    try {
      final controller = WebViewController();
      await controller.setJavaScriptMode(JavaScriptMode.unrestricted);
      await controller.setNavigationDelegate(
        NavigationDelegate(
          onSslAuthError: (error) {
            error.cancel();
            if (mounted && _callback == null) setState(() => _error = true);
          },
          onNavigationRequest: (request) {
            if (!mounted || _callback != null) {
              return NavigationDecision.prevent;
            }
            final uri = Uri.tryParse(request.url);
            if (uri == null) return NavigationDecision.prevent;
            if (widget.flow.matches(uri)) {
              if (request.isMainFrame) _submit(uri);
              return NavigationDecision.prevent;
            }
            if (uri.scheme == 'https' &&
                uri.port == 443 &&
                uri.userInfo.isEmpty &&
                (uri.host == widget.flow.gateway.host ||
                    uri.host == 'vnpayment.vn' ||
                    uri.host.endsWith('.vnpayment.vn'))) {
              return NavigationDecision.navigate;
            }
            if (request.isMainFrame) setState(() => _error = true);
            return NavigationDecision.prevent;
          },
          onPageStarted: (url) {
            final uri = Uri.tryParse(url);
            if (mounted &&
                uri != null &&
                widget.flow.matches(uri) &&
                _callback == null) {
              _submit(uri);
            }
          },
          onProgress: (value) {
            if (mounted) setState(() => _progress = value);
          },
          onWebResourceError: (error) {
            if (mounted && error.isForMainFrame == true && _callback == null) {
              setState(() => _error = true);
            }
          },
        ),
      );
      if (!mounted) return;
      setState(() => _controller = controller);
      await controller.loadRequest(widget.flow.gateway);
    } catch (_) {
      if (mounted) setState(() => _error = true);
    }
  }

  Future<void> _submit(Uri uri, {bool retry = false}) async {
    if (_busy) return;
    setState(() {
      _callback = uri;
      _busy = true;
      _error = false;
    });
    try {
      if (retry) {
        await widget.flow.retryVerification(uri);
      } else {
        await widget.flow.verify(uri);
      }
      if (mounted) {
        setState(() => _busy = false);
        Navigator.of(context).pop();
      }
    } catch (error) {
      if (!retry &&
          mounted &&
          (error is! AuthFailure || error.status == 0 || error.status >= 500)) {
        await Future<void>.delayed(const Duration(seconds: 2));
        if (!mounted) return;
        if (WidgetsBinding.instance.lifecycleState ==
            AppLifecycleState.resumed) {
          _busy = false;
          return _submit(uri, retry: true);
        }
      }
      if (mounted) {
        setState(() {
          _busy = false;
          _error = true;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !_busy,
    child: Scaffold(
      appBar: AppBar(title: const Text('VNPAY Sandbox')),
      body: SafeArea(
        child: Stack(
          children: [
            if (_controller != null && _callback == null && !_error)
              Positioned.fill(child: WebViewWidget(controller: _controller!)),
            if (_progress < 100 && !_error && !_busy)
              LinearProgressIndicator(
                value: _progress == 0 ? null : _progress / 100,
              ),
            if (_busy || _error)
              Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (_busy) const CircularProgressIndicator(),
                      const SizedBox(height: 16),
                      LocalizedText(
                        _busy
                            ? 'Đang xác minh giao dịch…'
                            : _callback != null
                            ? 'Chưa xác minh được kết quả. Thử xác minh lại hoặc quay về kiểm tra đơn, không thanh toán lại.'
                            : 'Không mở được trang VNPAY. Quay về kiểm tra trạng thái đơn hàng.',
                        textAlign: TextAlign.center,
                      ),
                      if (_error && _callback != null)
                        TextButton(
                          onPressed: () => _submit(_callback!, retry: true),
                          child: const LocalizedText('Thử xác minh lại'),
                        ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    ),
  );
}
