import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/theme/app_theme.dart';

class ChargingScreen extends StatefulWidget {
  final int sessionId;
  final int durationSeconds;
  final int portNumber;

  const ChargingScreen({
    super.key,
    required this.sessionId,
    required this.durationSeconds,
    required this.portNumber,
  });

  @override
  State<ChargingScreen> createState() => _ChargingScreenState();
}

class _ChargingScreenState extends State<ChargingScreen> {
  late int _remaining;
  Timer? _timer;
  bool _stopping = false;

  @override
  void initState() {
    super.initState();
    _remaining = widget.durationSeconds;
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (_remaining <= 0) {
        _timer?.cancel();
        _onFinished();
        return;
      }
      if (mounted) setState(() => _remaining--);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _onFinished() {
    if (!mounted) return;
    AppToast.success(context, 'Charging session complete!');
    context.go('/home');
  }

  Future<void> _stop() async {
    setState(() => _stopping = true);
    try {
      await ApiService.stopCharging(widget.sessionId);
    } catch (_) {}
    _timer?.cancel();
    if (mounted) {
      AppToast.warning(context, 'Charging stopped');
      context.go('/home');
    }
  }

  String get _timeLabel {
    final m = _remaining ~/ 60;
    final s = _remaining % 60;
    return '${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final progress = widget.durationSeconds > 0
        ? _remaining / widget.durationSeconds
        : 0.0;
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Charging'),
        automaticallyImplyLeading: false,
      ),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('Port ${widget.portNumber}', style: textTheme.titleLarge),
              const SizedBox(height: 8),
              Text(
                'Charging in progress...',
                style: textTheme.bodyMedium?.copyWith(
                  color: colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: 48),
              SizedBox(
                width: 220,
                height: 220,
                child: CustomPaint(
                  // The arc-drawing technique (a track ring plus a single
                  // rounded-cap progress arc, starting at 12 o'clock) is
                  // ported from `danilo62x/flutter-fintech`'s (MIT)
                  // `DonutChart` - reused a second time this session, after
                  // its wallet screen fed `home`, since a single-segment
                  // countdown is the same shape as its multi-slice donut
                  // with one slice.
                  painter: _CountdownRingPainter(
                    progress: progress,
                    trackColor: colorScheme.surfaceContainerHighest,
                    progressColor: AppTheme.brandPrimary,
                  ),
                  child: Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          _timeLabel,
                          style: AppTheme.monoStyle(
                            context,
                            fontSize: 42,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        Text(
                          'remaining',
                          style: textTheme.bodySmall?.copyWith(
                            color: colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 48),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton(
                  onPressed: _stopping ? null : _stop,
                  style: OutlinedButton.styleFrom(
                    side: BorderSide(color: colorScheme.error),
                    foregroundColor: colorScheme.error,
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  child: Text(_stopping ? 'Stopping...' : 'Stop Charging'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _CountdownRingPainter extends CustomPainter {
  const _CountdownRingPainter({
    required this.progress,
    required this.trackColor,
    required this.progressColor,
  });

  final double progress;
  final Color trackColor;
  final Color progressColor;

  static const _stroke = 12.0;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = (Offset.zero & size).deflate(_stroke / 2);

    final track = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = _stroke
      ..color = trackColor;
    canvas.drawArc(rect, 0, 2 * math.pi, false, track);

    if (progress <= 0) return;

    final arc = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = _stroke
      ..strokeCap = StrokeCap.round
      ..color = progressColor;
    canvas.drawArc(
      rect,
      -math.pi / 2,
      2 * math.pi * progress.clamp(0, 1),
      false,
      arc,
    );
  }

  @override
  bool shouldRepaint(covariant _CountdownRingPainter oldDelegate) =>
      oldDelegate.progress != progress ||
      oldDelegate.trackColor != trackColor ||
      oldDelegate.progressColor != progressColor;
}
