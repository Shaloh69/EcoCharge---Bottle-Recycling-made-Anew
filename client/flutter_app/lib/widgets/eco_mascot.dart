import 'dart:math';

import 'package:flutter/material.dart';

/// docs/planning/16-ui-overhaul-brief.md §3.4, R8. Buer is the mascot; the
/// suit mascot is a 1-in-100 easter egg. Same roll used by kiosk_web and
/// web_console (lib/mascot.ts) - Random.secure() is Dart's equivalent CSPRNG
/// (crypto.getRandomValues on the web surfaces), and the modulo-bias guard is
/// identical: 2^32 is not a multiple of 100, so values past the last whole
/// multiple are re-drawn rather than kept.
enum Mascot { buer, easterEgg }

const int kEasterEggOneIn = 100;
const int _kUint32Range = 0x100000000;
final int _kRollLimit = (_kUint32Range ~/ kEasterEggOneIn) * kEasterEggOneIn;

Mascot rollMascot() {
  final rng = Random.secure();
  int v;

  do {
    v = rng.nextInt(_kUint32Range);
  } while (v >= _kRollLimit);

  return v % kEasterEggOneIn == 0 ? Mascot.easterEgg : Mascot.buer;
}

/// The web surfaces force the roll with `?mascot=male`/`?mascot=default` so a
/// 1% event can be screenshot-verified. `Uri.base` reads the real address bar
/// on Flutter web (the same mechanism `flutter build web` screenshots use for
/// every other surface's harnesses) and is always query-less on Android/iOS,
/// so this is a no-op there.
Mascot? forcedMascot() {
  final v = Uri.base.queryParameters['mascot'];

  if (v == 'male' || v == 'easter-egg') return Mascot.easterEgg;
  if (v == 'default' || v == 'buer') return Mascot.buer;

  return null;
}

class _MascotArt {
  const _MascotArt(this.asset, this.naturalSize, this.headCrop);
  final String asset;
  final Size naturalSize;

  /// A square window, in source pixels, that shows head+shoulders with no
  /// hint of the waist cut every mascot source has (brand/README.md: "cut at
  /// the waist in the source - there is no lower body"). Chosen by eye
  /// against the real cutout (the raw PNG previews as its ORIGINAL flattened
  /// reference image in some viewers - alpha=0 pixels keep stray RGB - so this
  /// was picked from a real alpha-composited render, not the raw file).
  final Rect headCrop;
}

const _art = {
  Mascot.buer: _MascotArt(
    'assets/brand/mascot-default.png',
    Size(1046, 889),
    Rect.fromLTWH(230, 0, 480, 480),
  ),
  Mascot.easterEgg: _MascotArt(
    'assets/brand/mascot-easter-egg.png',
    Size(884, 1028),
    Rect.fromLTWH(110, 0, 480, 480),
  ),
};

/// The mascot, head-and-shoulders in a circle - the one crop that never shows
/// the waist cut (brief §3.3/§3.4). One roll per mount ("appearance"), never
/// per rebuild, so it can't flip while someone is looking at it.
class EcoMascot extends StatefulWidget {
  const EcoMascot({super.key, this.size = 100}) : full = false;

  /// The whole cut-out figure, standing on a soft plinth, instead of the
  /// head-in-a-circle crop. [size] is the HEIGHT of the figure. Both sources
  /// are cut at the waist, so the plinth sits over the bottom of the image and
  /// hides that edge - it is never left floating (brief 16 §3.3).
  const EcoMascot.full({super.key, this.size = 220}) : full = true;

  final double size;
  final bool full;

  @override
  State<EcoMascot> createState() => _EcoMascotState();
}

class _EcoMascotState extends State<EcoMascot> {
  late final Mascot _mascot = forcedMascot() ?? rollMascot();

  @override
  Widget build(BuildContext context) {
    final art = _art[_mascot]!;

    if (widget.full) return _buildFull(context, art);
    final scale = widget.size / art.headCrop.width;

    return ClipOval(
      child: SizedBox(
        width: widget.size,
        height: widget.size,
        child: Stack(
          clipBehavior: Clip.hardEdge,
          children: [
            Positioned(
              left: -art.headCrop.left * scale,
              top: -art.headCrop.top * scale,
              width: art.naturalSize.width * scale,
              height: art.naturalSize.height * scale,
              child: Image.asset(art.asset, fit: BoxFit.fill),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildFull(BuildContext context, _MascotArt art) {
    final h = widget.size;
    final w = h * art.naturalSize.width / art.naturalSize.height;
    final plinthH = h * 0.2;

    return SizedBox(
      width: w,
      height: h,
      child: Stack(
        alignment: Alignment.bottomCenter,
        children: [
          Positioned.fill(
            child: Image.asset(art.asset, fit: BoxFit.contain),
          ),
          // Hides the waist cut at the bottom edge of the source image.
          Container(
            width: w * 1.04,
            height: plinthH,
            decoration: BoxDecoration(
              color: Theme.of(context).colorScheme.primaryContainer,
              borderRadius: BorderRadius.vertical(
                top: Radius.circular(plinthH * 0.6),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
