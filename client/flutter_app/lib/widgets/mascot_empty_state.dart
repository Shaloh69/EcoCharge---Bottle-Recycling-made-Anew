import 'package:flutter/material.dart';
import 'package:ecocharge/widgets/eco_mascot.dart';

/// Brief §3.3 (App placement matrix: "empty states — no deposits, no kiosks")
/// and §6 B7 ("Empty and error states: mascot + one warm sentence + one clear
/// action"). Shared so the app's zero-data empty states — credits, deposit
/// history, kiosk list — read as one consistent pattern instead of three
/// separately hand-rolled icon+text blocks (the gap the 2026-09-23
/// App-surface correction found: these three used a plain Material icon).
class MascotEmptyState extends StatelessWidget {
  const MascotEmptyState({
    super.key,
    required this.message,
    this.actionLabel,
    this.onAction,
    this.mascotSize = 96,
  });

  final String message;
  final String? actionLabel;
  final VoidCallback? onAction;
  final double mascotSize;

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;

    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            EcoMascot.full(size: mascotSize * 1.6),
            const SizedBox(height: 16),
            Text(
              message,
              textAlign: TextAlign.center,
              style: textTheme.titleMedium?.copyWith(
                color: colorScheme.onSurfaceVariant,
              ),
            ),
            if (actionLabel != null && onAction != null) ...[
              const SizedBox(height: 16),
              FilledButton.tonal(
                onPressed: onAction,
                child: Text(actionLabel!),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
