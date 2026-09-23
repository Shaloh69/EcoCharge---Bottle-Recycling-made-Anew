import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:ecocharge/theme/app_theme.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/services/friendly_error.dart';
import 'package:ecocharge/widgets/eco_logo.dart';
import 'package:ecocharge/widgets/fade_in.dart';
import 'package:ecocharge/widgets/wave_header.dart';
import 'auth_field.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  bool _obscure = true;
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _handleLogin() async {
    final email = _emailController.text.trim();
    final password = _passwordController.text;
    // Mirrors the API's loginSchema, so an empty form never reaches a server
    // that answers it with a stack-traced 500.
    final problem = !email.contains('@')
        ? 'Enter the email you signed up with.'
        : password.isEmpty
        ? 'Enter your password.'
        : null;
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await ApiService.login(email, password);
      if (mounted) context.go('/home');
    } catch (e) {
      setState(
        () => _error = friendlyError(
          e,
          fallback: "We couldn't sign you in. Please try again.",
        ),
      );
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  // There is deliberately no "Continue as Guest" here (there was, once - a
  // real bug fixed 2026-09-23): guest credits went into a shared pool that
  // could never be moved to an account registered afterwards, so a person
  // could deposit bottles and end up with nothing. A session starts by
  // scanning the kiosk's QR with a signed-in account instead.

  @override
  Widget build(BuildContext context) {
    // Fixed white/green regardless of system theme, like splash - pin
    // Theme.of(context) lookups to the light scheme so dark mode can't
    // resolve text meant for a dark surface onto this permanently-white one.
    return Theme(
      data: AppTheme.light,
      child: Scaffold(
        backgroundColor: AppTheme.fixedCardSurface,
        body: Column(
          children: [
            // The app's own design deck (EcoCharge.pdf p.39, repeated at
            // p.53/74) has no Back pill on login - it's the entry point, with
            // nothing before it to return to. Register (below) gets one.
            FadeIn(
              duration: const Duration(milliseconds: 450),
              direction: FadeInDirection.topToBottom,
              child: const WaveHeader(height: 200),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(24, 32, 24, 24),
                child: Column(
                  children: [
                    FadeIn(
                      duration: const Duration(milliseconds: 450),
                      delay: const Duration(milliseconds: 80),
                      child: const EcoLogo(height: 34),
                    ),
                    const SizedBox(height: 40),
                    FadeIn(
                      duration: const Duration(milliseconds: 450),
                      delay: const Duration(milliseconds: 150),
                      child: Column(
                        children: [
                          AuthField(
                            controller: _emailController,
                            icon: Icons.person_outline_rounded,
                            hint: 'Email',
                            keyboardType: TextInputType.emailAddress,
                          ),
                          const SizedBox(height: 20),
                          AuthField(
                            controller: _passwordController,
                            icon: Icons.lock_outline_rounded,
                            hint: 'Password',
                            obscure: _obscure,
                            trailing: IconButton(
                              icon: Icon(
                                _obscure
                                    ? Icons.visibility_off_outlined
                                    : Icons.visibility_outlined,
                                color: AppTheme.brandPrimary,
                              ),
                              onPressed: () =>
                                  setState(() => _obscure = !_obscure),
                            ),
                          ),
                          if (_error != null) ...[
                            const SizedBox(height: 12),
                            Text(
                              _error!,
                              style: const TextStyle(
                                color: AppTheme.danger,
                                fontSize: 13,
                              ),
                            ),
                          ],
                          const SizedBox(height: 28),
                          SizedBox(
                            width: double.infinity,
                            height: 56,
                            child: ElevatedButton(
                              onPressed: _loading ? null : _handleLogin,
                              style: ElevatedButton.styleFrom(
                                backgroundColor: AppTheme.brandPrimary,
                                foregroundColor: AppTheme.fixedCardSurface,
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(16),
                                ),
                              ),
                              child: _loading
                                  ? const SizedBox(
                                      height: 22,
                                      width: 22,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        color: AppTheme.fixedCardSurface,
                                      ),
                                    )
                                  : const Text(
                                      'Enter',
                                      style: TextStyle(
                                        fontSize: 18,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                            ),
                          ),
                          const SizedBox(height: 20),
                          GestureDetector(
                            onTap: () => context.go('/register'),
                            child: RichText(
                              text: TextSpan(
                                text: "Don't have an account? ",
                                style: TextStyle(
                                  // Not Theme.of(context): this context sits
                                  // above the Theme(light) wrapper and would
                                  // resolve the DARK scheme onto white.
                                  color: AppTheme
                                      .light
                                      .colorScheme
                                      .onSurfaceVariant,
                                ),
                                children: const [
                                  TextSpan(
                                    text: 'Register',
                                    style: TextStyle(
                                      color: AppTheme.brandPrimary,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
