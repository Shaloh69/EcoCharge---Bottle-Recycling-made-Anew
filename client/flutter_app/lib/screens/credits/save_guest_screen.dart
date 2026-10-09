import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:go_router/go_router.dart';
import 'package:pinput/pinput.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/services/credit_format.dart';
import 'package:ecocharge/theme/app_theme.dart';
import 'package:ecocharge/widgets/eco_mascot.dart';
import 'package:ecocharge/widgets/fade_in.dart';
import 'package:ecocharge/widgets/wave_header.dart';

/// "Have a guest account? Enter your PIN here to save it permanently."
///
/// Prompt 19 (user, 2026-10-03). A guest account is ONE person's temporary
/// account made at the kiosk - a 5-digit guest number and a 6-digit PIN,
/// never a shared pool. This screen moves its whole balance into the signed-in
/// account in one step on the server (`POST /api/guest/claim`), after which the
/// guest number stops working.
///
/// Shown right after registering ([afterRegister]: no Back, a "Skip for now"),
/// and any time later from Home and the credits screen - a person may only
/// find their PIN days after signing up.
///
/// Template: Tkko/Flutter_Pinput's own live demo (MIT) - a centred title and
/// one line of context, the slot row with a cursor in the active slot, a
/// status line under it. The PIN is masked.
///
/// Design review 2026-10-10: empty slots use `outline` in dark (outlineVariant
/// vanished into the surface), labels and Skip use a darker green role, the
/// message area reserves two lines so an error does not move the button, the
/// shake moves the PIN row and is skipped under reduced motion.
class SaveGuestScreen extends StatefulWidget {
  const SaveGuestScreen({super.key, this.afterRegister = false});

  final bool afterRegister;

  @override
  State<SaveGuestScreen> createState() => _SaveGuestScreenState();
}

class _SaveGuestScreenState extends State<SaveGuestScreen> {
  final _number = TextEditingController();
  final _pin = TextEditingController();
  final _pinFocus = FocusNode();
  bool _saving = false;
  String? _error;
  GuestClaim? _saved;
  int _shake = 0;

  @override
  void dispose() {
    _number.dispose();
    _pin.dispose();
    _pinFocus.dispose();
    super.dispose();
  }

  bool get _ready => _number.text.length == 5 && _pin.text.length == 6;

  void _leave() => context.go('/home');

  Future<void> _save() async {
    if (!_ready || _saving) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final r = await ApiService.claimGuest(_number.text, _pin.text);
      if (mounted) setState(() => _saved = r);
    } on GuestClaimError catch (e) {
      if (!mounted) return;
      setState(() {
        _error = switch (e.kind) {
          // One answer for unknown, wrong and expired: the server gives one.
          GuestClaimErrorKind.noMatch =>
            "That number and PIN don't match. Check them and try again.",
          GuestClaimErrorKind.locked =>
            'Too many tries. Please wait ${_minutes(e.retryAfterSeconds)} and try again.',
          GuestClaimErrorKind.alreadySaved =>
            'That guest account was already saved.',
          GuestClaimErrorKind.notAllowed =>
            "A guest account can't receive another guest account.",
          GuestClaimErrorKind.other =>
            "We couldn't save it just now. Please try again.",
        };
        _shake++;
      });
      if (e.kind == GuestClaimErrorKind.noMatch) {
        _pin.clear();
        // Pinput closes the keyboard when a code completes; put the person
        // straight back in the PIN to retype it.
        WidgetsBinding.instance
            .addPostFrameCallback((_) => _pinFocus.requestFocus());
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _error =
              "We couldn't reach EcoCharge. Check your connection and try again.";
          _shake++;
        });
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  static String _minutes(int? seconds) {
    final m = ((seconds ?? 900) / 60).ceil();
    return m == 1 ? 'a minute' : '$m minutes';
  }

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;

    return PopScope(
      // After sign-up there is no screen behind this one: system Back goes
      // Home instead of leaving the app.
      canPop: !widget.afterRegister,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && widget.afterRegister) _leave();
      },
      child: Scaffold(
        body: Column(
          children: [
            FadeIn(
              duration: const Duration(milliseconds: 400),
              direction: FadeInDirection.topToBottom,
              child: WaveHeader(
                height: 112,
                onBack: widget.afterRegister ? null : () => context.pop(),
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(24, 8, 24, 32),
                child: AnimatedSwitcher(
                  duration: const Duration(milliseconds: 280),
                  child: _saved == null
                      ? _form(colorScheme, textTheme)
                      : _done(colorScheme, textTheme, _saved!),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _form(ColorScheme colorScheme, TextTheme textTheme) {
    final reduce = MediaQuery.of(context).disableAnimations;
    final dark = Theme.of(context).brightness == Brightness.dark;
    // Six PIN boxes, five gaps and the 3-3 split must fit the narrowest phone:
    // width from the space there is, never more than 48.
    final usable = MediaQuery.sizeOf(context).width - 48;
    final box = ((usable - 5 * 8 - 10) / 6).clamp(34.0, 48.0);
    final base = PinTheme(
      width: box,
      height: box * 1.2,
      textStyle: AppTheme.monoStyle(
        context,
        fontSize: 24,
        fontWeight: FontWeight.w700,
        color: colorScheme.onSurface,
      ),
      decoration: BoxDecoration(
        color: colorScheme.surfaceContainerLowest,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          // outlineVariant is nearly the surface colour in dark.
          color: dark ? colorScheme.outline : colorScheme.outlineVariant,
          width: 1.5,
        ),
      ),
    );
    final focused = base.copyDecorationWith(
      border: Border.all(color: colorScheme.primary, width: 2.5),
    );
    final filled = base.copyDecorationWith(
      color: colorScheme.primaryContainer.withValues(alpha: 0.35),
      border: Border.all(
        color: colorScheme.primary.withValues(alpha: 0.5),
        width: 1.5,
      ),
    );
    final error = base.copyDecorationWith(
      border: Border.all(color: colorScheme.error, width: 1.5),
    );
    final digits = [FilteringTextInputFormatter.digitsOnly];

    // A darker green role than `primary`, which is ~3:1 on the mint ground.
    final labelColor = colorScheme.onPrimaryContainer;
    Widget label(String text) => Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Text(
            text,
            style: textTheme.titleSmall?.copyWith(color: labelColor),
          ),
        );

    final pinRow = Pinput(
      length: 6,
      controller: _pin,
      focusNode: _pinFocus,
      obscureText: true,
      obscuringCharacter: '●',
      keyboardType: TextInputType.number,
      inputFormatters: digits,
      defaultPinTheme: base,
      focusedPinTheme: focused,
      submittedPinTheme: filled,
      errorPinTheme: error,
      forceErrorState: _error != null,
      // input-otp's 3-3 grouping, as on the kiosk.
      separatorBuilder: (i) => SizedBox(width: i == 2 ? 18 : 8),
      // Only typing clears an error. Clearing the PIN after a mismatch also
      // fires onChanged, and erased the message before anyone could read it.
      onChanged: (v) {
        if (v.isNotEmpty && _error != null) setState(() => _error = null);
      },
      onCompleted: (_) => _save(),
    );

    return Column(
      key: const ValueKey('form'),
      children: [
        FadeIn(
          duration: const Duration(milliseconds: 400),
          delay: const Duration(milliseconds: 60),
          child: const EcoMascot(size: 72),
        ),
        const SizedBox(height: 12),
        FadeIn(
          duration: const Duration(milliseconds: 400),
          delay: const Duration(milliseconds: 110),
          child: Column(
            children: [
              Text(
                'Have a guest account?',
                textAlign: TextAlign.center,
                style: textTheme.headlineMedium,
              ),
              const SizedBox(height: 8),
              Text(
                'Enter your PIN here to save it permanently.',
                textAlign: TextAlign.center,
                style: textTheme.bodyLarge
                    ?.copyWith(color: colorScheme.onSurfaceVariant),
              ),
            ],
          ),
        ),
        const SizedBox(height: 24),
        FadeIn(
          duration: const Duration(milliseconds: 400),
          delay: const Duration(milliseconds: 160),
          child: Column(
            children: [
              label('Guest number'),
              Pinput(
                length: 5,
                controller: _number,
                autofocus: true,
                keyboardType: TextInputType.number,
                inputFormatters: digits,
                defaultPinTheme: base,
                focusedPinTheme: focused,
                submittedPinTheme: filled,
                onChanged: (_) {
                  if (_error != null) setState(() => _error = null);
                },
                // After the frame: on the web, moving focus inside the
                // completing field's own callback did not take.
                onCompleted: (_) => WidgetsBinding.instance
                    .addPostFrameCallback((_) => _pinFocus.requestFocus()),
              ),
              const SizedBox(height: 20),
              label('PIN'),
              // The shake moves the PIN row, the thing that was wrong.
              reduce
                  ? pinRow
                  : pinRow
                      .animate(key: ValueKey(_shake), target: _shake > 0 ? 1 : 0)
                      .shakeX(hz: 5, amount: 6, duration: 360.ms),
            ],
          ),
        ),
        const SizedBox(height: 12),
        // Two lines reserved: an error must not push the button down.
        // A live region, so it is read out when it appears.
        SizedBox(
          height: 44,
          child: Semantics(
            liveRegion: true,
            child: Text(
              _error ?? 'Guest accounts close after 30 days unused.',
              textAlign: TextAlign.center,
              style: textTheme.bodyMedium?.copyWith(
                color: _error != null
                    ? colorScheme.error
                    : colorScheme.onSurfaceVariant,
              ),
            ),
          ),
        ),
        const SizedBox(height: 12),
        SizedBox(
          width: double.infinity,
          height: 56,
          child: FilledButton.icon(
            onPressed: _ready && !_saving ? _save : null,
            icon: _saving
                ? SizedBox(
                    width: 20,
                    height: 20,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: colorScheme.onPrimary,
                    ),
                  )
                : const Icon(Icons.savings_outlined),
            label: Text(_saving ? 'Saving…' : 'Save to my account'),
          ),
        ),
        if (widget.afterRegister) ...[
          const SizedBox(height: 16),
          TextButton(
            onPressed: _leave,
            style: TextButton.styleFrom(
              foregroundColor: colorScheme.onPrimaryContainer,
              minimumSize: const Size(48, 48),
            ),
            child: const Text('Skip for now'),
          ),
        ],
      ],
    );
  }

  Widget _done(ColorScheme colorScheme, TextTheme textTheme, GuestClaim r) {
    return Column(
      key: const ValueKey('done'),
      children: [
        const SizedBox(height: 36),
        // Buer with the check as a badge, not a bare icon on empty ground.
        Stack(
          clipBehavior: Clip.none,
          children: [
            const EcoMascot(size: 120),
            Positioned(
              right: -4,
              bottom: -4,
              child: CircleAvatar(
                radius: 22,
                backgroundColor: colorScheme.surface,
                child: CircleAvatar(
                  radius: 18,
                  backgroundColor: colorScheme.primary,
                  child: Icon(
                    Icons.check_rounded,
                    size: 24,
                    color: colorScheme.onPrimary,
                  ),
                ),
              ),
            ),
          ],
        ).animate().scale(
              begin: const Offset(0.8, 0.8),
              duration: 320.ms,
              curve: Curves.easeOutBack,
            ),
        const SizedBox(height: 24),
        Text('Saved!',
            style: textTheme.headlineMedium, textAlign: TextAlign.center),
        const SizedBox(height: 10),
        Text(
          r.moved > 0
              ? '${formatCredits(r.moved)} min from guest ${r.guestNumber} is now in your account.'
              : 'Guest ${r.guestNumber} is saved. It had no credits on it.',
          textAlign: TextAlign.center,
          style: textTheme.bodyLarge
              ?.copyWith(color: colorScheme.onSurfaceVariant),
        ),
        const SizedBox(height: 20),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 14),
          decoration: BoxDecoration(
            color: colorScheme.primaryContainer,
            borderRadius: BorderRadius.circular(18),
          ),
          child: Text.rich(
            TextSpan(
              style: textTheme.titleMedium
                  ?.copyWith(color: colorScheme.onPrimaryContainer),
              children: [
                const TextSpan(text: 'Your balance  '),
                // Only the figure is monospaced, as everywhere else.
                TextSpan(
                  text: '${formatCredits(r.newBalance)} min',
                  style: AppTheme.monoStyle(
                    context,
                    fontSize: 20,
                    fontWeight: FontWeight.w700,
                    color: colorScheme.onPrimaryContainer,
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 32),
        SizedBox(
          width: double.infinity,
          height: 56,
          child:
              FilledButton(onPressed: _leave, child: const Text('Go to Home')),
        ),
      ],
    );
  }
}
