import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

/// The way back to "Save a guest account" after the after-registration prompt
/// was skipped (prompt 19): a person may only find their kiosk guest number
/// and PIN days after signing up.
///
/// Deliberately QUIET (design review 2026-10-10): a rarely needed action that
/// every person would otherwise see forever. One line, no avatar, an outline
/// instead of a filled card, and placed low on its screen, not between the
/// balance and the stats.
class SaveGuestEntry extends StatelessWidget {
  const SaveGuestEntry({super.key});

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;

    return Semantics(
      button: true,
      label: 'Have a guest account? Move its credits into this account',
      child: InkWell(
        onTap: () => context.push('/save-guest'),
        borderRadius: BorderRadius.circular(14),
        child: Container(
          constraints: const BoxConstraints(minHeight: 48),
          padding: const EdgeInsets.symmetric(horizontal: 14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: colorScheme.outlineVariant),
          ),
          child: Row(
            children: [
              Icon(
                Icons.dialpad_rounded,
                size: 18,
                color: colorScheme.onSurfaceVariant,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  'Have a guest account? Save its credits',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: textTheme.bodyMedium
                      ?.copyWith(color: colorScheme.onSurface),
                ),
              ),
              Icon(
                Icons.chevron_right_rounded,
                color: colorScheme.onSurfaceVariant,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
