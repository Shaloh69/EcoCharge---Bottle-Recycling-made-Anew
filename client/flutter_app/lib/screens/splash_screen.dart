import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:ecocharge/theme/app_theme.dart';
import 'package:ecocharge/widgets/eco_mascot.dart';
import 'package:ecocharge/widgets/wave_header.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/services/app_version_service.dart';

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});
  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen>
    with SingleTickerProviderStateMixin {
  late final _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  );

  // Mascot entrance: grow past 1.0, settle back with a small overshoot -
  // adapted from YashMakan/awesome-splash-animations' Pinterest re-creation
  // (MIT), its logo-intro `_scale` TweenSequence, toned down since this
  // splash also carries title/tagline text the reference's mark-only splash
  // doesn't.
  late final Animation<double> _mascotScale = TweenSequence<double>([
    TweenSequenceItem(
      tween: Tween(
        begin: 0.6,
        end: 1.08,
      ).chain(CurveTween(curve: Curves.easeOut)),
      weight: 65,
    ),
    TweenSequenceItem(
      tween: Tween(
        begin: 1.08,
        end: 1.0,
      ).chain(CurveTween(curve: Curves.easeOut)),
      weight: 35,
    ),
  ]).animate(_controller);

  late final Animation<double> _mascotOpacity = CurvedAnimation(
    parent: _controller,
    curve: const Interval(0, 0.5, curve: Curves.easeOut),
  );

  late final Animation<double> _textOpacity = CurvedAnimation(
    parent: _controller,
    curve: const Interval(0.35, 0.8, curve: Curves.easeOut),
  );

  late final Animation<Offset> _textSlide =
      Tween(begin: const Offset(0, 0.15), end: Offset.zero).animate(
        CurvedAnimation(
          parent: _controller,
          curve: const Interval(0.35, 0.8, curve: Curves.easeOut),
        ),
      );

  @override
  void initState() {
    super.initState();
    _controller.forward();
    _boot();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  /// Launch sequence: run the update gate and the splash dwell concurrently, so
  /// the version check costs nothing in the common case where it passes.
  ///
  /// The gate fails open by construction (see [AppVersionService]) — a backend
  /// outage must not stop the app from starting. That is not a hypothetical
  /// here: the API was genuinely unreachable for hours on 2026-08-12.
  Future<void> _boot() async {
    final gate = AppVersionService(baseUrl: ApiService.baseUrl).check();
    final dwell = Future<void>.delayed(const Duration(seconds: 2));

    final result = await gate;
    await dwell;

    if (!mounted) return;

    if (result.status == UpdateGateStatus.blocked) {
      context.go('/update-required', extra: result);
      return;
    }

    // UpdateGateStatus.optional is deliberately not handled here — a
    // dismissible nudge belongs on Home, where it can be shown without
    // interrupting launch. Tracked in docs/planning/08-master-checklist.md.
    context.go('/onboarding');
  }

  @override
  Widget build(BuildContext context) {
    // This screen's white body and brand-green wave are fixed regardless of
    // system theme (the same deliberate choice the kiosk's own brand-locked
    // pages make), so Theme.of(context) lookups are pinned to the light
    // scheme rather than following the device - otherwise dark mode would
    // resolve body text to a colour meant for a dark surface, illegible on
    // this permanently-white one.
    return Theme(
      data: AppTheme.light,
      child: Scaffold(
        backgroundColor: AppTheme.fixedCardSurface,
        body: Column(
          children: [
            const WaveHeader(height: 210),
            Expanded(
              child: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    FadeTransition(
                      opacity: _mascotOpacity,
                      child: ScaleTransition(
                        scale: _mascotScale,
                        child: const EcoMascot.full(size: 220),
                      ),
                    ),
                    const SizedBox(height: 24),
                    FadeTransition(
                      opacity: _textOpacity,
                      child: SlideTransition(
                        position: _textSlide,
                        child: Column(
                          children: [
                            Text(
                              'EcoCharge',
                              style: Theme.of(context).textTheme.displayLarge
                                  ?.copyWith(
                                    color: AppTheme.brandPrimary,
                                    fontSize: 34,
                                  ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              'Recycle bottles. Earn charging credits.',
                              style: Theme.of(context).textTheme.bodyLarge
                                  ?.copyWith(
                                    // Not Theme.of(context): see login_screen.
                                    color: AppTheme
                                        .light
                                        .colorScheme
                                        .onSurfaceVariant,
                                    fontSize: 15,
                                  ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 40),
                    const CircularProgressIndicator(
                      color: AppTheme.brandPrimary,
                      strokeWidth: 2,
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 32),
          ],
        ),
      ),
    );
  }
}
