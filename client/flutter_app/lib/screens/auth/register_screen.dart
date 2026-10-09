import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:ecocharge/theme/app_theme.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/services/friendly_error.dart';
import 'package:ecocharge/widgets/eco_logo.dart';
import 'package:ecocharge/widgets/fade_in.dart';
import 'package:ecocharge/widgets/wave_header.dart';
import 'auth_field.dart';

class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});
  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final _nameController = TextEditingController();
  final _emailController = TextEditingController();
  final _phoneController = TextEditingController();
  final _passwordController = TextEditingController();
  bool _obscure = true;
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _nameController.dispose();
    _emailController.dispose();
    _phoneController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _handleRegister() async {
    final name = _nameController.text.trim();
    final email = _emailController.text.trim();
    final password = _passwordController.text;
    // Mirrors the API's registerSchema (name, email, password >= 8).
    final problem = name.isEmpty
        ? 'Enter your name.'
        : !email.contains('@')
        ? 'Enter a valid email address.'
        : password.length < 8
        ? 'Use a password of at least 8 characters.'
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
      await ApiService.register(
        name,
        email,
        _phoneController.text.trim().isEmpty
            ? null
            : _phoneController.text.trim(),
        password,
      );
      // "Have a guest account?" first (prompt 19). Skippable, and it stays
      // reachable later from Home and Credits.
      if (mounted) context.go('/save-guest?from=register');
    } catch (e) {
      setState(
        () => _error = friendlyError(
          e,
          fallback: "We couldn't create your account. Please try again.",
        ),
      );
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    // Fixed white/green regardless of system theme, like splash/login - pin
    // Theme.of(context) lookups to the light scheme.
    return Theme(
      data: AppTheme.light,
      child: Scaffold(
        backgroundColor: AppTheme.fixedCardSurface,
        body: Column(
          children: [
            // Deck p.75 (and its repeats p.54/40) shows a Back pill on
            // register - the one screen in this flow with somewhere to
            // return to.
            FadeIn(
              duration: const Duration(milliseconds: 450),
              direction: FadeInDirection.topToBottom,
              child: WaveHeader(
                height: 170,
                onBack: () => context.go('/login'),
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(24, 28, 24, 24),
                child: Column(
                  children: [
                    FadeIn(
                      duration: const Duration(milliseconds: 450),
                      delay: const Duration(milliseconds: 80),
                      child: const EcoLogo(height: 30),
                    ),
                    const SizedBox(height: 32),
                    FadeIn(
                      duration: const Duration(milliseconds: 450),
                      delay: const Duration(milliseconds: 150),
                      child: Column(
                        children: [
                          AuthField(
                            controller: _nameController,
                            icon: Icons.person_outline_rounded,
                            hint: 'Full Name',
                          ),
                          const SizedBox(height: 16),
                          AuthField(
                            controller: _emailController,
                            icon: Icons.email_outlined,
                            hint: 'Email',
                            keyboardType: TextInputType.emailAddress,
                          ),
                          const SizedBox(height: 16),
                          AuthField(
                            controller: _phoneController,
                            icon: Icons.phone_outlined,
                            hint: 'Phone Number (optional)',
                            keyboardType: TextInputType.phone,
                          ),
                          const SizedBox(height: 16),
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
                          const SizedBox(height: 26),
                          SizedBox(
                            width: double.infinity,
                            height: 56,
                            child: ElevatedButton(
                              onPressed: _loading ? null : _handleRegister,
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
                          const SizedBox(height: 16),
                          GestureDetector(
                            onTap: () => context.go('/login'),
                            child: RichText(
                              text: TextSpan(
                                text: 'Already have an account? ',
                                style: TextStyle(
                                  // Not Theme.of(context): see login_screen.
                                  color: AppTheme
                                      .light
                                      .colorScheme
                                      .onSurfaceVariant,
                                ),
                                children: const [
                                  TextSpan(
                                    text: 'Sign In',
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
