import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:flutter_app/services/api_service.dart';
import 'package:flutter_app/services/kiosk_qr.dart';
import 'package:flutter_app/theme/app_theme.dart';

class ScanKioskScreen extends StatefulWidget {
  const ScanKioskScreen({super.key});
  @override
  State<ScanKioskScreen> createState() => _ScanKioskScreenState();
}

class _ScanKioskScreenState extends State<ScanKioskScreen> {
  bool _scanned = false;
  String? _error;
  final MobileScannerController _controller = MobileScannerController();

  Future<void> _onDetect(BarcodeCapture capture) async {
    if (_scanned) return;
    final raw = capture.barcodes.firstOrNull?.rawValue;
    if (raw == null) return;

    setState(() => _scanned = true);
    _controller.stop();

    final qr = parseKioskQr(raw);

    if (qr == null) {
      // Not an EcoCharge code at all. Say so and keep scanning rather than
      // failing the link, so someone who caught a poster in frame just points
      // the camera back at the kiosk.
      setState(() {
        _scanned = false;
        _error = "That doesn't look like an EcoCharge kiosk code.";
      });
      _controller.start();

      return;
    }

    try {
      // Signing in is what makes the code usable - pairing attaches the
      // session to an account, and since guest mode was removed there is no
      // anonymous path to fall back on.
      if (!await ApiService.hasToken()) {
        if (mounted) {
          setState(() {
            _scanned = false;
            _error = 'Sign in first, then scan the kiosk code.';
          });
          _controller.start();
        }

        return;
      }

      await ApiService.linkKiosk(qr.sessionToken, qr.kioskId);

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('✓ Linked to kiosk!'), backgroundColor: AppTheme.primaryGreen),
        );
        Future.delayed(const Duration(seconds: 1), () { if (mounted) context.go('/home'); });
      }
    } catch (e) {
      setState(() { _scanned = false; _error = 'Failed to link: ${e.toString().replaceFirst("Exception: ", "")}'; });
      _controller.start();
    }
  }

  @override
  void dispose() { _controller.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Scan Kiosk'), backgroundColor: AppTheme.primaryGreen, foregroundColor: Colors.white),
      body: Column(
        children: [
          Expanded(
            child: Stack(
              children: [
                MobileScanner(controller: _controller, onDetect: _onDetect),
                Center(
                  child: Container(
                    width: 240, height: 240,
                    decoration: BoxDecoration(border: Border.all(color: _scanned ? Colors.green : Colors.white, width: 3), borderRadius: BorderRadius.circular(16)),
                  ),
                ),
              ],
            ),
          ),
          Container(
            color: Colors.white,
            padding: const EdgeInsets.all(24),
            child: Column(children: [
              if (_error != null)
                Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(_error!, style: const TextStyle(color: Colors.red, fontSize: 13), textAlign: TextAlign.center)),
              Text(_scanned ? '✓ Linking to kiosk...' : 'Point your camera at the QR code on the kiosk', textAlign: TextAlign.center, style: TextStyle(color: _scanned ? AppTheme.primaryGreen : Colors.grey.shade700, fontSize: 16)),
              if (!_scanned) ...[const SizedBox(height: 16), OutlinedButton(onPressed: () => context.pop(), child: const Text('Cancel'))],
            ]),
          ),
        ],
      ),
    );
  }
}
