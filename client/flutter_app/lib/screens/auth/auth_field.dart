import 'package:flutter/material.dart';
import 'package:ecocharge/theme/app_theme.dart';

/// A single deck-style field (`EcoCharge.pdf` p.39/40/53/54/74/75): white
/// rounded rect, light border, a small leading icon in the brand colour, no
/// floating label - the deck's own fields don't have one, a placeholder
/// carries the meaning instead. Shared by login and register.
class AuthField extends StatelessWidget {
  const AuthField({
    required this.controller,
    required this.icon,
    required this.hint,
    this.obscure = false,
    this.keyboardType,
    this.trailing,
    super.key,
  });

  final TextEditingController controller;
  final IconData icon;
  final String hint;
  final bool obscure;
  final TextInputType? keyboardType;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: AppTheme.fixedCardSurface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppTheme.fieldBorder),
        boxShadow: const [
          BoxShadow(
            color: AppTheme.fieldShadow,
            blurRadius: 8,
            offset: Offset(0, 3),
          ),
        ],
      ),
      child: TextField(
        controller: controller,
        obscureText: obscure,
        keyboardType: keyboardType,
        style: const TextStyle(fontSize: 16),
        decoration: InputDecoration(
          hintText: hint,
          hintStyle: const TextStyle(color: AppTheme.fieldHint),
          prefixIcon: Icon(icon, color: AppTheme.brandPrimary),
          suffixIcon: trailing,
          border: InputBorder.none,
          contentPadding: const EdgeInsets.symmetric(vertical: 18),
        ),
      ),
    );
  }
}
