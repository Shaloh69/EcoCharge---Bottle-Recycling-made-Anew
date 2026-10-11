import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:ecocharge/theme/app_theme.dart';
import 'package:ecocharge/screens/splash_screen.dart';
import 'package:ecocharge/screens/onboarding_screen.dart';
import 'package:ecocharge/screens/update_required_screen.dart';
import 'package:ecocharge/services/app_version_service.dart';
import 'package:ecocharge/screens/auth/login_screen.dart';
import 'package:ecocharge/screens/auth/register_screen.dart';
import 'package:ecocharge/screens/auth/scan_kiosk_screen.dart';
import 'package:ecocharge/screens/home/home_screen.dart';
import 'package:ecocharge/screens/history/deposit_history_screen.dart';
import 'package:ecocharge/screens/credits/credit_balance_screen.dart';
import 'package:ecocharge/screens/credits/save_guest_screen.dart';
import 'package:ecocharge/screens/kiosks/kiosk_list_screen.dart';
import 'package:ecocharge/screens/profile/profile_screen.dart';
import 'package:ecocharge/screens/profile/settings_screen.dart';
import 'package:ecocharge/screens/charging/charging_screen.dart';
import 'package:ecocharge/services/api_endpoint.dart';
import 'package:ecocharge/services/theme_controller.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Loaded before the first frame so a saved Light/Dark override applies
  // immediately instead of flashing System default first.
  await ThemeController.load();
  // Find the server BEFORE the first screen: the splash's update check and
  // every request after it use this address. Never throws, and each probe is
  // capped at 4 s, so a phone with no network is not held on the splash.
  await ApiEndpoint.resolve();
  runApp(const EcoChargeApp());
}

final _router = GoRouter(
  initialLocation: '/',
  routes: [
    GoRoute(path: '/', builder: (_, __) => const SplashScreen()),
    GoRoute(path: '/onboarding', builder: (_, __) => const OnboardingScreen()),
    // Hard block. Reached only from the splash gate when the installed version
    // is below the server's min_version; there is no route back out.
    GoRoute(
      path: '/update-required',
      builder: (context, state) {
        final r = state.extra as UpdateGateResult?;
        return UpdateRequiredScreen(
          installedVersion: r?.installedVersion ?? 'unknown',
          latestVersion: r?.latestVersion,
          downloadUrl: r?.downloadUrl,
        );
      },
    ),
    GoRoute(path: '/login', builder: (_, __) => const LoginScreen()),
    GoRoute(path: '/register', builder: (_, __) => const RegisterScreen()),
    GoRoute(path: '/scan', builder: (_, __) => const ScanKioskScreen()),
    // Prompt 19: save a kiosk guest account. Full screen, outside the tabs;
    // `?from=register` is the after-sign-up prompt (no Back, a Skip).
    GoRoute(
      path: '/save-guest',
      builder: (context, state) => SaveGuestScreen(
        afterRegister: state.uri.queryParameters['from'] == 'register',
      ),
    ),
    GoRoute(
      path: '/charging',
      builder: (context, state) {
        final extra = state.extra as Map<String, dynamic>? ?? {};
        return ChargingScreen(
          sessionId: extra['sessionId'] as int? ?? 0,
          durationSeconds: extra['durationSeconds'] as int? ?? 600,
          portNumber: extra['portNumber'] as int? ?? 1,
        );
      },
    ),
    ShellRoute(
      builder: (context, state, child) => MainShell(child: child),
      routes: [
        GoRoute(path: '/home', builder: (_, __) => const HomeScreen()),
        GoRoute(
          path: '/history',
          builder: (_, __) => const DepositHistoryScreen(),
        ),
        GoRoute(
          path: '/credits',
          builder: (_, __) => const CreditBalanceScreen(),
        ),
        GoRoute(path: '/kiosks', builder: (_, __) => const KioskListScreen()),
        GoRoute(path: '/profile', builder: (_, __) => const ProfileScreen()),
      ],
    ),
    GoRoute(path: '/settings', builder: (_, __) => const SettingsScreen()),
  ],
);

class EcoChargeApp extends StatelessWidget {
  const EcoChargeApp({super.key});
  @override
  Widget build(BuildContext context) => ValueListenableBuilder<ThemeMode>(
    valueListenable: ThemeController.mode,
    builder: (context, mode, _) => MaterialApp.router(
      title: 'EcoCharge',
      theme: AppTheme.light,
      darkTheme: AppTheme.dark,
      themeMode: mode,
      routerConfig: _router,
      debugShowCheckedModeBanner: false,
    ),
  );
}

class MainShell extends StatelessWidget {
  final Widget child;
  const MainShell({super.key, required this.child});

  int _getIndex(BuildContext context) {
    final location = GoRouterState.of(context).uri.path;
    if (location.startsWith('/home')) return 0;
    if (location.startsWith('/history')) return 1;
    if (location.startsWith('/credits')) return 2;
    if (location.startsWith('/kiosks')) return 3;
    if (location.startsWith('/profile')) return 4;
    return 0;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: child,
      bottomNavigationBar: BottomNavigationBar(
        currentIndex: _getIndex(context),
        onTap: (i) {
          final routes = [
            '/home',
            '/history',
            '/credits',
            '/kiosks',
            '/profile',
          ];
          context.go(routes[i]);
        },
        items: const [
          BottomNavigationBarItem(
            icon: Icon(Icons.home_outlined),
            activeIcon: Icon(Icons.home),
            label: 'Home',
          ),
          BottomNavigationBarItem(
            icon: Icon(Icons.history_outlined),
            activeIcon: Icon(Icons.history),
            label: 'History',
          ),
          BottomNavigationBarItem(
            icon: Icon(Icons.credit_card_outlined),
            activeIcon: Icon(Icons.credit_card),
            label: 'Credits',
          ),
          BottomNavigationBarItem(
            icon: Icon(Icons.location_on_outlined),
            activeIcon: Icon(Icons.location_on),
            label: 'Kiosks',
          ),
          BottomNavigationBarItem(
            icon: Icon(Icons.person_outlined),
            activeIcon: Icon(Icons.person),
            label: 'Profile',
          ),
        ],
      ),
    );
  }
}
