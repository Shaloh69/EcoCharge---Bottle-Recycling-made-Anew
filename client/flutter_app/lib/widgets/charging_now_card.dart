import 'dart:async';

import 'package:flutter/material.dart';

import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/theme/app_theme.dart';

/// One of the person's own live charging sessions, with a countdown and a way
/// to stop it early. A person may hold several ports at once, so Home shows
/// one of these per session.
class ChargingNowCard extends StatefulWidget {
  const ChargingNowCard({
    super.key,
    required this.session,
    required this.kioskName,
    required this.onStop,
    required this.onOpen,
    required this.onTimeUp,
  });

  final ApiChargingSession session;
  final String kioskName;
  final Future<void> Function() onStop;
  final VoidCallback onOpen;
  final VoidCallback onTimeUp;

  @override
  State<ChargingNowCard> createState() => _ChargingNowCardState();
}

class _ChargingNowCardState extends State<ChargingNowCard> {
  Timer? _tick;
  bool _stopping = false;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() {});
      if (widget.session.remainingSeconds() == 0) {
        _tick?.cancel();
        widget.onTimeUp();
      }
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  Future<void> _confirmAndStop() async {
    final port = widget.session.portNumber;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Stop charging on port $port?'),
        content: const Text(
          "The port switches off right away. Time you haven't used "
          "isn't given back as credits.",
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Keep charging'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(ctx).colorScheme.error,
              foregroundColor: Theme.of(ctx).colorScheme.onError,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Stop charging'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;

    setState(() => _stopping = true);
    try {
      await widget.onStop();
    } finally {
      if (mounted) setState(() => _stopping = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;
    final left = widget.session.remainingSeconds();
    final mm = (left ~/ 60).toString().padLeft(2, '0');
    final ss = (left % 60).toString().padLeft(2, '0');

    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: widget.onOpen,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              CircleAvatar(
                radius: 21,
                backgroundColor: colorScheme.primaryContainer,
                child: Icon(
                  Icons.bolt_rounded,
                  color: colorScheme.onPrimaryContainer,
                  size: 22,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Port ${widget.session.portNumber}',
                      style: textTheme.labelLarge,
                    ),
                    Text(widget.kioskName, style: textTheme.bodySmall),
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    '$mm:$ss',
                    style: AppTheme.monoStyle(
                      context,
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text('left', style: textTheme.bodySmall),
                ],
              ),
              const SizedBox(width: 12),
              OutlinedButton(
                onPressed: _stopping ? null : _confirmAndStop,
                style: OutlinedButton.styleFrom(
                  foregroundColor: colorScheme.error,
                  side: BorderSide(color: colorScheme.error),
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                ),
                child: Text(_stopping ? 'Stopping…' : 'Stop'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
