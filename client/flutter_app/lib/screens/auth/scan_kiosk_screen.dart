import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/services/friendly_error.dart';
import 'package:ecocharge/services/kiosk_qr.dart';
import 'package:ecocharge/theme/app_theme.dart';
import 'package:ecocharge/widgets/mascot_empty_state.dart';

String _cameraErrorMessage(MobileScannerErrorCode code) => switch (code) {
  MobileScannerErrorCode.permissionDenied =>
    "EcoCharge needs your camera to read the kiosk's code. Allow camera "
        'access in your settings, then try again.',
  MobileScannerErrorCode.unsupported =>
    "This device doesn't have a camera EcoCharge can use.",
  _ => "The camera didn't start. Give it another try.",
};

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
          SnackBar(
            content: const Text('✓ Linked to kiosk!'),
            backgroundColor: Theme.of(context).colorScheme.primary,
          ),
        );
        Future.delayed(const Duration(seconds: 1), () {
          if (mounted) context.go('/home');
        });
      }
    } catch (e) {
      setState(() {
        _scanned = false;
        _error = friendlyError(
          e,
          fallback: "We couldn't link you to that kiosk. Scan its code again.",
        );
      });
      _controller.start();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;

    return Scaffold(
      appBar: AppBar(title: const Text('Scan Kiosk')),
      body: Column(
        children: [
          Expanded(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(28),
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    MobileScanner(
                      controller: _controller,
                      onDetect: _onDetect,
                      // The package's stock error view says only "An
                      // unexpected error occurred." for a refused camera.
                      errorBuilder: (context, error, _) => ColoredBox(
                        color: colorScheme.surfaceContainerHighest,
                        child: MascotEmptyState(
                          mascotSize: 88,
                          message: _cameraErrorMessage(error.errorCode),
                          actionLabel: 'Try Again',
                          onAction: () async {
                            await _controller.stop();
                            await _controller.start();
                          },
                        ),
                      ),
                    ),
                    // Corner brackets - the same finder-frame language the
                    // kiosk's own bottle-scan camera view already uses
                    // (kiosk_web `session/deposit`, itself built from
                    // `yudielcurbelo/react-qr-scanner`, MIT), ported to a
                    // CustomPainter since this is a native camera view, not
                    // an HTML <video>.
                    AnimatedBuilder(
                      animation: _controller,
                      builder: (context, _) => _controller.value.error != null
                          ? const SizedBox.shrink()
                          : IgnorePointer(
                              child: CustomPaint(
                                painter: _ScanFramePainter(scanned: _scanned),
                              ),
                            ),
                    ),
                    // A live-status pill inside the view, matching the kiosk's
                    // "Camera live"/"Starting the camera…" badge - lit only
                    // once the controller actually reports frames running,
                    // the same reasoning the kiosk one uses (a dead camera is
                    // the case worth showing, not just "not yet started").
                    Positioned(
                      left: 16,
                      top: 16,
                      child: AnimatedBuilder(
                        animation: _controller,
                        builder: (context, _) => _StatusPill(
                          live: _controller.value.isRunning,
                          failed: _controller.value.error != null,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          Container(
            width: double.infinity,
            color: colorScheme.surface,
            padding: const EdgeInsets.fromLTRB(24, 16, 24, 24),
            child: Column(
              children: [
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Text(
                      _error!,
                      style: TextStyle(color: colorScheme.error, fontSize: 13),
                      textAlign: TextAlign.center,
                    ),
                  ),
                AnimatedBuilder(
                  animation: _controller,
                  builder: (context, _) => _controller.value.error != null
                      ? const SizedBox.shrink()
                      : Text(
                          _scanned
                              ? '✓ Linking to kiosk...'
                              : 'Point your camera at the QR code on the kiosk',
                          textAlign: TextAlign.center,
                          style: textTheme.bodyLarge?.copyWith(
                            color: _scanned
                                ? colorScheme.primary
                                : colorScheme.onSurfaceVariant,
                            fontWeight: _scanned
                                ? FontWeight.w600
                                : FontWeight.normal,
                          ),
                        ),
                ),
                if (!_scanned) ...[
                  const SizedBox(height: 16),
                  OutlinedButton(
                    onPressed: () => context.pop(),
                    child: const Text('Cancel'),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _StatusPill extends StatelessWidget {
  const _StatusPill({required this.live, this.failed = false});
  final bool live;
  final bool failed;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
      decoration: BoxDecoration(
        color: AppTheme.scanOverlayBackground,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 10,
            height: 10,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: live ? AppTheme.lightGreen : AppTheme.inactiveDot,
            ),
          ),
          const SizedBox(width: 8),
          Text(
            failed
                ? 'Camera off'
                : (live ? 'Camera live' : 'Starting the camera…'),
            style: const TextStyle(
              color: AppTheme.onBrandGradient,
              fontSize: 13,
            ),
          ),
        ],
      ),
    );
  }
}

class _ScanFramePainter extends CustomPainter {
  const _ScanFramePainter({required this.scanned});
  final bool scanned;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = scanned ? AppTheme.lightGreen : AppTheme.fixedCardSurface
      ..strokeWidth = 4
      ..strokeCap = StrokeCap.round
      ..style = PaintingStyle.stroke;

    const armLength = 32.0;
    final margin = size.width * 0.14;
    final left = margin;
    final top = size.height / 2 - (size.width - margin * 2) / 2;
    final right = size.width - margin;
    final bottom = size.height / 2 + (size.width - margin * 2) / 2;

    final corners = <Path>[
      Path()
        ..moveTo(left, top + armLength)
        ..lineTo(left, top)
        ..lineTo(left + armLength, top),
      Path()
        ..moveTo(right - armLength, top)
        ..lineTo(right, top)
        ..lineTo(right, top + armLength),
      Path()
        ..moveTo(right, bottom - armLength)
        ..lineTo(right, bottom)
        ..lineTo(right - armLength, bottom),
      Path()
        ..moveTo(left + armLength, bottom)
        ..lineTo(left, bottom)
        ..lineTo(left, bottom - armLength),
    ];

    for (final path in corners) {
      canvas.drawPath(path, paint);
    }
  }

  @override
  bool shouldRepaint(covariant _ScanFramePainter oldDelegate) =>
      oldDelegate.scanned != scanned;
}
