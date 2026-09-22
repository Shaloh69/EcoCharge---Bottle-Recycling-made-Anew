import 'package:flutter/material.dart';

/// Fades and slides [child] into view once, on mount. Adapted from
/// `NearHuscarl/flutter_login`'s `FadeIn` (MIT) - trimmed to the two
/// directions this app actually uses (a header dropping in from the top, a
/// form card rising from the bottom) rather than all four.
enum FadeInDirection { topToBottom, bottomToTop }

class FadeIn extends StatefulWidget {
  const FadeIn({
    required this.child,
    required this.duration,
    super.key,
    this.direction = FadeInDirection.bottomToTop,
    this.offset = 0.08,
    this.delay = Duration.zero,
    this.curve = Curves.easeOut,
  });

  final Widget child;
  final Duration duration;
  final Duration delay;
  final FadeInDirection direction;

  /// Slide distance as a fraction of the child's own height.
  final double offset;
  final Curve curve;

  @override
  State<FadeIn> createState() => _FadeInState();
}

class _FadeInState extends State<FadeIn> with SingleTickerProviderStateMixin {
  late final _controller = AnimationController(
    vsync: this,
    duration: widget.duration,
  );
  late final _opacity = CurvedAnimation(parent: _controller, curve: widget.curve);
  late final _slide = Tween(
    begin: Offset(0, widget.direction == FadeInDirection.bottomToTop ? widget.offset : -widget.offset),
    end: Offset.zero,
  ).animate(CurvedAnimation(parent: _controller, curve: widget.curve));

  @override
  void initState() {
    super.initState();
    if (widget.delay == Duration.zero) {
      _controller.forward();
    } else {
      Future.delayed(widget.delay, () {
        if (mounted) _controller.forward();
      });
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SlideTransition(
      position: _slide,
      child: FadeTransition(opacity: _opacity, child: widget.child),
    );
  }
}
