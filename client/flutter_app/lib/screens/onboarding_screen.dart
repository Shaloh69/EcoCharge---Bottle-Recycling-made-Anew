import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:ecocharge/theme/app_theme.dart';
import 'package:ecocharge/widgets/eco_mascot.dart';
import 'package:ecocharge/widgets/wave_header.dart';

class _Slide {
  const _Slide({required this.title, required this.desc, this.icon});
  final String title;
  final String desc;

  /// `null` on the slide that shows the mascot instead of an icon badge.
  final IconData? icon;
}

class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});
  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  int _page = 0;
  final _controller = PageController();

  // Buer introduces the app on the first slide (the same host role she plays
  // in the kiosk's own idle loop - brief §3.3: "if you can fit a mascot put
  // it in"); the two mechanics slides use a plain icon badge instead of
  // repeating her face, since a fact rundown isn't a character moment and
  // the kiosk's own idle cycle doesn't repeat the mascot per fact either.
  static const _slides = [
    _Slide(
      title: 'What is EcoCharge?',
      desc:
          'EcoCharge is a smart kiosk that lets you recycle plastic bottles in exchange for device charging time.',
    ),
    _Slide(
      title: 'How it works',
      desc:
          'Insert your plastic bottle into the kiosk. Our AI detects and validates it. You earn charging credits instantly!',
      icon: Icons.recycling_rounded,
    ),
    _Slide(
      title: 'Why recycle?',
      desc:
          'Every bottle you recycle helps the environment and earns you free charging time at campus kiosks.',
      icon: Icons.bolt_rounded,
    ),
  ];

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _finish() => context.go('/login');

  @override
  Widget build(BuildContext context) {
    // Fixed white/green regardless of system theme, matching the rest of
    // this deck-derived auth flow.
    return Theme(
      data: AppTheme.light,
      child: Scaffold(
        backgroundColor: AppTheme.fixedCardSurface,
        body: Column(
          children: [
            const WaveHeader(height: 170),
            Expanded(
              child: PageView.builder(
                controller: _controller,
                onPageChanged: (i) => setState(() => _page = i),
                itemCount: _slides.length,
                itemBuilder: (_, i) => _SlideView(slide: _slides[i]),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 0, 8, 8),
              child: Row(
                children: [
                  Expanded(
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: _page < _slides.length - 1
                          ? TextButton(
                              onPressed: _finish,
                              child: Text(
                                'Skip',
                                style: TextStyle(
                                  // Not Theme.of(context): see login_screen.
                                  color: AppTheme
                                      .light
                                      .colorScheme
                                      .onSurfaceVariant,
                                ),
                              ),
                            )
                          : const SizedBox(),
                    ),
                  ),
                  Expanded(
                    child: Semantics(
                      label: 'Page ${_page + 1} of ${_slides.length}',
                      excludeSemantics: true,
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: List.generate(
                          _slides.length,
                          (i) => GestureDetector(
                            onTap: () => _controller.animateToPage(
                              i,
                              duration: const Duration(milliseconds: 300),
                              curve: Curves.easeInOut,
                            ),
                            child: AnimatedContainer(
                              duration: const Duration(milliseconds: 250),
                              margin: const EdgeInsets.symmetric(horizontal: 4),
                              width: _page == i ? 20 : 8,
                              height: 8,
                              decoration: BoxDecoration(
                                color: _page == i
                                    ? AppTheme.brandPrimary
                                    : AppTheme.inactiveDot,
                                borderRadius: BorderRadius.circular(4),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  Expanded(
                    child: Align(
                      alignment: Alignment.centerRight,
                      child: ElevatedButton(
                        onPressed: () => _page < _slides.length - 1
                            ? _controller.nextPage(
                                duration: const Duration(milliseconds: 300),
                                curve: Curves.easeInOut,
                              )
                            : _finish(),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppTheme.brandPrimary,
                          foregroundColor: AppTheme.fixedCardSurface,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                          ),
                        ),
                        child: Text(
                          _page < _slides.length - 1 ? 'Next' : 'Get Started',
                        ),
                      ),
                    ),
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

/// A slide's art + copy, with the art fading/scaling in on its own mount -
/// `PageView` disposes off-screen pages by default, so each slide replays
/// this small entrance every time it scrolls into view rather than only once.
class _SlideView extends StatefulWidget {
  const _SlideView({required this.slide});
  final _Slide slide;

  @override
  State<_SlideView> createState() => _SlideViewState();
}

class _SlideViewState extends State<_SlideView>
    with SingleTickerProviderStateMixin {
  late final _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 500),
  )..forward();

  late final _artScale = Tween(
    begin: 0.85,
    end: 1.0,
  ).animate(CurvedAnimation(parent: _controller, curve: Curves.easeOut));
  late final _fade = CurvedAnimation(
    parent: _controller,
    curve: Curves.easeOut,
  );

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final slide = widget.slide;

    return Padding(
      padding: const EdgeInsets.all(32),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          FadeTransition(
            opacity: _fade,
            child: ScaleTransition(
              scale: _artScale,
              child: slide.icon == null
                  ? const EcoMascot.full(size: 240)
                  : Container(
                      width: 128,
                      height: 128,
                      decoration: const BoxDecoration(
                        color: AppTheme.brandPrimarySoft,
                        shape: BoxShape.circle,
                      ),
                      child: Icon(
                        slide.icon,
                        size: 64,
                        color: AppTheme.brandPrimary,
                      ),
                    ),
            ),
          ),
          const SizedBox(height: 32),
          Text(
            slide.title,
            style: Theme.of(
              context,
            ).textTheme.headlineLarge?.copyWith(color: AppTheme.brandPrimary),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 16),
          Text(
            slide.desc,
            style: Theme.of(context).textTheme.bodyLarge?.copyWith(
              color: Theme.of(context).colorScheme.onSurfaceVariant,
              fontSize: 16,
            ),
            textAlign: TextAlign.center,
          ),
        ],
      ),
    );
  }
}
