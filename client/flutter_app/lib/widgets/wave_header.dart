import 'package:flutter/material.dart';
import 'package:ecocharge/theme/app_theme.dart';

/// The curved green header the app's own design deck (`EcoCharge.pdf`, e.g.
/// pages 39/40/53/54/74/75) uses on every auth screen: a brand-green S-curve
/// across the top of an otherwise white screen, with an optional "Back"
/// pill floating in its safe area. Colour is the measured brand green
/// (`AppTheme.brandPrimary`), not the deck's own rougher mockup render -
/// "shapes from the deck, colours from the image" (brief §2.2), the same
/// rule the kiosk redo followed.
class WaveHeader extends StatelessWidget {
  const WaveHeader({required this.height, this.onBack, super.key});

  /// Height of the wave's own bounding box, NOT counting the status-bar
  /// safe-area inset (added internally so the curve still paints full-bleed
  /// behind the status bar while the Back pill sits below it).
  final double height;
  final VoidCallback? onBack;

  @override
  Widget build(BuildContext context) {
    final topInset = MediaQuery.of(context).padding.top;

    return SizedBox(
      height: height + topInset,
      child: Stack(
        children: [
          Positioned.fill(child: CustomPaint(painter: _WavePainter())),
          if (onBack != null)
            Positioned(
              top: topInset + 16,
              right: 16,
              child: _BackPill(onTap: onBack!),
            ),
        ],
      ),
    );
  }
}

class _BackPill extends StatelessWidget {
  const _BackPill({required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppTheme.fixedCardSurface,
      borderRadius: BorderRadius.circular(999),
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: onTap,
        child: const Padding(
          padding: EdgeInsets.symmetric(horizontal: 18, vertical: 10),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'Back',
                style: TextStyle(
                  color: AppTheme.brandPrimary,
                  fontWeight: FontWeight.w700,
                  fontSize: 15,
                ),
              ),
              SizedBox(width: 4),
              Icon(
                Icons.chevron_left_rounded,
                color: AppTheme.brandPrimary,
                size: 20,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _WavePainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = AppTheme.brandPrimary;
    final path = Path()
      ..lineTo(0, size.height * 0.55)
      ..quadraticBezierTo(
        size.width * 0.26,
        size.height * 1.25,
        size.width * 0.55,
        size.height * 0.58,
      )
      ..quadraticBezierTo(
        size.width * 0.84,
        size.height * -0.05,
        size.width,
        size.height * 0.42,
      )
      ..lineTo(size.width, 0)
      ..close();
    canvas.drawPath(path, paint);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
