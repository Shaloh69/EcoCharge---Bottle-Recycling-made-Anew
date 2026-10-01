import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:ecocharge/services/credit_format.dart';
import 'package:ecocharge/theme/app_theme.dart';

/// Home's hero number, per docs/planning/02-design-mandate.md SS5: "Credit
/// balance is the hero number on Home — mono-tabular numerals, animated
/// count-up on change, green when it increases." Was a plain static Text
/// widget until 2026-08-11 (the animation-stack deps were installed but
/// never actually wired into any screen) - this is the real wiring.
class CreditBalanceCard extends StatefulWidget {
  final double? creditBalance;
  const CreditBalanceCard({super.key, required this.creditBalance});

  @override
  State<CreditBalanceCard> createState() => _CreditBalanceCardState();
}

class _CreditBalanceCardState extends State<CreditBalanceCard> {
  double _displayed = 0;
  bool _flashUp = false;

  @override
  void didUpdateWidget(CreditBalanceCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    final next = widget.creditBalance ?? _displayed;
    if (next > _displayed) {
      setState(() => _flashUp = true);
      Future.delayed(const Duration(milliseconds: 900), () {
        if (mounted) setState(() => _flashUp = false);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final target = widget.creditBalance ?? 0;
    final loaded = widget.creditBalance != null;

    return Container(
          width: double.infinity,
          padding: const EdgeInsets.all(24),
          decoration: BoxDecoration(
            gradient: const LinearGradient(
              colors: [AppTheme.brandPrimary, AppTheme.midGreen],
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
            ),
            borderRadius: BorderRadius.circular(20),
            boxShadow: [
              BoxShadow(
                color: AppTheme.brandPrimary.withAlpha(_flashUp ? 140 : 76),
                blurRadius: _flashUp ? 28 : 16,
                offset: const Offset(0, 4),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Current Credit Balance',
                style: TextStyle(
                  color: AppTheme.onBrandGradientMuted,
                  fontSize: 14,
                ),
              ),
              const SizedBox(height: 8),
              loaded
                  ? TweenAnimationBuilder<double>(
                      tween: Tween(
                        begin: _displayed,
                        end: target,
                      ),
                      duration: const Duration(milliseconds: 650),
                      curve: Curves.easeOutCubic,
                      onEnd: () => _displayed = target,
                      builder: (context, value, _) {
                        return Text(
                          // Half steps, so a 0.5 balance never reads 0 or 1.
                          '${formatCredits(value)} min',
                          style: AppTheme.monoStyle(
                            context,
                            fontSize: 36,
                            fontWeight: FontWeight.w700,
                            color: _flashUp
                                ? AppTheme.lightGreen
                                : AppTheme.onBrandGradient,
                          ),
                        );
                      },
                    )
                  : Text(
                      '— min',
                      style: AppTheme.monoStyle(
                        context,
                        fontSize: 36,
                        color: AppTheme.onBrandGradientMuted,
                      ),
                    ),
              const SizedBox(height: 4),
              const Text(
                'Available charging time',
                style: TextStyle(
                  color: AppTheme.onBrandGradientFaint,
                  fontSize: 12,
                ),
              ),
            ],
          ),
        )
        .animate()
        .fadeIn(duration: 400.ms)
        .slideY(
          begin: 0.08,
          end: 0,
          duration: 400.ms,
          curve: Curves.easeOutCubic,
        );
  }
}
