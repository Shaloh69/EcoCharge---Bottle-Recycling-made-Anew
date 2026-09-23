import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// The one place the app's light/dark/system preference lives.
///
/// A `ValueNotifier` rather than a state-management package, matching this
/// codebase's existing pattern (`ApiService` reads/writes `SharedPreferences`
/// directly, no Provider/Riverpod/Bloc anywhere else) - `main.dart` rebuilds
/// `MaterialApp.router` on change via a `ValueListenableBuilder`.
///
/// `themeMode: ThemeMode.system` already made every screen follow the OS
/// setting correctly (verified live across all 12 app screens this session).
/// What was missing, per `ops/ui-audit.sh`'s "flutter_app has an in-app theme
/// choice" row, is a way to OVERRIDE that regardless of the OS setting.
class ThemeController {
  ThemeController._();

  static final ValueNotifier<ThemeMode> mode = ValueNotifier(ThemeMode.system);

  static const _prefsKey = 'theme_mode';

  /// Call once, before `runApp`, so the persisted choice applies to the very
  /// first frame instead of flashing system-default first.
  static Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    final stored = prefs.getString(_prefsKey);
    mode.value = switch (stored) {
      'light' => ThemeMode.light,
      'dark' => ThemeMode.dark,
      _ => ThemeMode.system,
    };
  }

  static Future<void> set(ThemeMode value) async {
    mode.value = value;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefsKey, value.name);
  }
}
