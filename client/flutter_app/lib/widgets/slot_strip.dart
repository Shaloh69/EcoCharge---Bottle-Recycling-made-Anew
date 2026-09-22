import 'dart:async';

import 'package:flutter/material.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/theme/app_theme.dart';

/// Live view of a kiosk's four charging slots — the mobile counterpart to the
/// kiosk's `SlotRail` (docs/planning/02-design-mandate.md §4.7.2/§4.7.5).
///
/// Deliberately not a copy of the kiosk layout. On the kiosk this is a
/// bottom-anchored rail on a 1080x1920 panel read from two metres away; on a
/// phone it is a compact strip inside a card, at phone type sizes and phone
/// touch targets. §4.7.5 is explicit that the rail is "a starting point, not a
/// mandate" for mobile.
///
/// What it is actually for: answering "is it worth walking over" before you go.
/// That question doesn't exist at the kiosk itself — you can just look at the
/// machine — which is why this view earns its place on the phone specifically.
class SlotStrip extends StatefulWidget {
  final List<ApiPortStatus> ports;

  /// Wall-clock ms when [ports] was fetched, so timers tick without drifting.
  final int receivedAtMs;

  /// Compact hides the per-slot durations, for a list row.
  final bool compact;

  const SlotStrip({
    super.key,
    required this.ports,
    required this.receivedAtMs,
    this.compact = false,
  });

  @override
  State<SlotStrip> createState() => _SlotStripState();
}

class _SlotStripState extends State<SlotStrip> {
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    // Only run a clock when something is actually counting; a strip of four
    // free slots has no reason to rebuild every second on a phone battery.
    if (widget.ports.any((p) => !p.available)) {
      _tick = Timer.periodic(const Duration(seconds: 1), (_) {
        if (mounted) setState(() {});
      });
    }
  }

  @override
  void didUpdateWidget(SlotStrip old) {
    super.didUpdateWidget(old);
    final needsClock = widget.ports.any((p) => !p.available);
    if (needsClock && _tick == null) {
      _tick = Timer.periodic(const Duration(seconds: 1), (_) {
        if (mounted) setState(() {});
      });
    } else if (!needsClock) {
      _tick?.cancel();
      _tick = null;
    }
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.ports.isEmpty) {
      return const SizedBox.shrink();
    }

    // Tick forward from the server's own number offset by locally-measured
    // time, rather than recomputing against the device clock — a phone with a
    // skewed clock would otherwise show a wrong or negative duration.
    final drift =
        (DateTime.now().millisecondsSinceEpoch - widget.receivedAtMs) ~/ 1000;

    return Row(
      children: [
        for (final p in widget.ports) ...[
          Expanded(child: _slotTile(p, drift)),
          if (p != widget.ports.last) const SizedBox(width: 8),
        ],
      ],
    );
  }

  Widget _slotTile(ApiPortStatus p, int drift) {
    final occupied = !p.available;
    final elapsed = p.elapsedSeconds == null ? null : p.elapsedSeconds! + drift;
    final remaining = p.remainingSeconds == null
        ? null
        : (p.remainingSeconds! - drift).clamp(0, 1 << 30);

    // Amber for charging, green for free — the same rule as every other
    // surface: eco-green is "go", volt-amber is anything about power.
    final bg = occupied ? AppTheme.slotBusyBg : AppTheme.slotFreeBg;
    final border = occupied ? AppTheme.slotBusyBorder : AppTheme.slotFreeBorder;
    final fg = occupied ? AppTheme.slotBusyFg : AppTheme.slotFreeFg;

    return Semantics(
      label: occupied
          ? 'Slot ${p.port}, in use'
                '${elapsed != null ? ', charging for ${ApiPortStatus.formatDuration(elapsed)}' : ''}'
          : 'Slot ${p.port}, available',
      child: Container(
        padding: EdgeInsets.symmetric(
          vertical: widget.compact ? 8 : 12,
          horizontal: 4,
        ),
        decoration: BoxDecoration(
          color: bg,
          border: Border.all(color: border, width: 1.5),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              occupied ? Icons.bolt_rounded : Icons.power_outlined,
              size: widget.compact ? 18 : 22,
              color: fg,
            ),
            const SizedBox(height: 2),
            Text(
              '${p.port}',
              style: TextStyle(
                fontSize: widget.compact ? 13 : 15,
                fontWeight: FontWeight.w800,
                color: AppTheme.slotLabelFg,
              ),
            ),
            if (!widget.compact) ...[
              const SizedBox(height: 2),
              Text(
                occupied
                    ? (elapsed == null
                          ? 'In use'
                          : ApiPortStatus.formatDuration(elapsed))
                    : 'Free',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: fg,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
              if (occupied && remaining != null)
                Text(
                  remaining <= 0
                      ? 'finishing'
                      : '${ApiPortStatus.formatDuration(remaining)} left',
                  style: const TextStyle(
                    fontSize: 10,
                    color: AppTheme.slotBusyRemainingFg,
                    fontFeatures: [FontFeature.tabularFigures()],
                  ),
                ),
              if (occupied && p.deviceShortLabel != null)
                Text(
                  p.deviceShortLabel!,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 10,
                    color: p.deviceClass == 'unsupported'
                        ? AppTheme.slotUnsupportedFg
                        : AppTheme.slotLabelFg,
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

/// One-line summary of how many slots are free, for list rows and headers.
class SlotAvailabilitySummary extends StatelessWidget {
  final List<ApiPortStatus> ports;
  final bool loading;

  const SlotAvailabilitySummary({
    super.key,
    required this.ports,
    this.loading = false,
  });

  @override
  Widget build(BuildContext context) {
    final onSurfaceVariant = Theme.of(context).colorScheme.onSurfaceVariant;

    if (loading) {
      return Text(
        'Checking slots…',
        style: TextStyle(fontSize: 13, color: onSurfaceVariant),
      );
    }
    if (ports.isEmpty) {
      // Never invent availability we don't have — an unknown kiosk says so
      // rather than implying it is free and sending someone on a wasted walk.
      return Text(
        'Slot status unavailable',
        style: TextStyle(fontSize: 13, color: onSurfaceVariant),
      );
    }

    final free = ports.where((p) => p.available).length;
    final soonest = ports
        .map((p) => p.remainingSeconds)
        .whereType<int>()
        .fold<int?>(null, (a, b) => a == null || b < a ? b : a);

    if (free == 0) {
      return Text(
        soonest == null
            ? 'All ${ports.length} slots busy'
            : 'All busy — one free in ~${(soonest / 60).ceil()} min',
        style: const TextStyle(
          fontSize: 13,
          fontWeight: FontWeight.w700,
          color: AppTheme.slotBusyFg,
        ),
      );
    }

    return Text(
      '$free of ${ports.length} slots free',
      style: const TextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w700,
        color: AppTheme.slotSummaryFreeFg,
      ),
    );
  }
}
