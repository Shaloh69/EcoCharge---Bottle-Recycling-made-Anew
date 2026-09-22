import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';

/// The EcoCharge wordmark (docs/planning/16-ui-overhaul-brief.md §3.1): one
/// clean vector, in two files because the leaf's bolt is a cut-out on the
/// light one and would read as a black gap on a dark ground - same asset
/// pair kiosk_web and web_console use (`components/admin/brand/Logo.tsx`).
/// Flutter knows the theme brightness synchronously at build time, so unlike
/// the web version there is no hidden-twin/CSS-class trick needed to dodge a
/// flash of the wrong file.
class EcoLogo extends StatelessWidget {
  const EcoLogo({super.key, this.height = 40});

  final double height;

  static const _aspect = 607 / 178;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final asset = isDark
        ? 'assets/brand/ecocharge-logo-on-dark.svg'
        : 'assets/brand/ecocharge-logo.svg';

    return SvgPicture.asset(
      asset,
      height: height,
      width: height * _aspect,
      semanticsLabel: 'EcoCharge',
    );
  }
}

/// The leaf mark alone, square - a favicon-scale header glyph or a launcher-
/// style badge inside the app, not the full wordmark.
class EcoMark extends StatelessWidget {
  const EcoMark({super.key, this.size = 32});

  final double size;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final asset = isDark
        ? 'assets/brand/ecocharge-mark-on-dark.svg'
        : 'assets/brand/ecocharge-mark.svg';

    return SvgPicture.asset(
      asset,
      height: size,
      width: size,
      semanticsLabel: 'EcoCharge',
    );
  }
}
