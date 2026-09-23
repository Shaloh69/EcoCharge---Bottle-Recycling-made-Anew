import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:ecocharge/services/theme_controller.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    final colorScheme = Theme.of(context).colorScheme;

    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          icon: const Icon(Icons.arrow_back),
          onPressed: () => context.go('/profile'),
        ),
        title: const Text('Account Settings'),
      ),
      body: ValueListenableBuilder<ThemeMode>(
        valueListenable: ThemeController.mode,
        builder: (context, mode, _) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text('Appearance', style: textTheme.titleMedium),
            const SizedBox(height: 4),
            Text(
              'Choose how EcoCharge looks on this device.',
              style: textTheme.bodySmall?.copyWith(
                color: colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: 16),
            Card(
              margin: EdgeInsets.zero,
              child: Column(
                children: [
                  _ThemeOption(
                    icon: Icons.brightness_auto_rounded,
                    label: 'System default',
                    selected: mode == ThemeMode.system,
                    onTap: () => ThemeController.set(ThemeMode.system),
                  ),
                  const Divider(height: 1, indent: 56),
                  _ThemeOption(
                    icon: Icons.light_mode_rounded,
                    label: 'Light',
                    selected: mode == ThemeMode.light,
                    onTap: () => ThemeController.set(ThemeMode.light),
                  ),
                  const Divider(height: 1, indent: 56),
                  _ThemeOption(
                    icon: Icons.dark_mode_rounded,
                    label: 'Dark',
                    selected: mode == ThemeMode.dark,
                    onTap: () => ThemeController.set(ThemeMode.dark),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ThemeOption extends StatelessWidget {
  const _ThemeOption({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    return ListTile(
      leading: Icon(icon, color: colorScheme.primary),
      title: Text(label),
      trailing: selected
          ? Icon(Icons.check_rounded, color: colorScheme.primary)
          : null,
      onTap: onTap,
    );
  }
}
