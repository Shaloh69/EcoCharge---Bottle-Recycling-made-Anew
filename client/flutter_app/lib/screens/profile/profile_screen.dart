import 'dart:io';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/theme/app_theme.dart';
import 'package:ecocharge/widgets/wave_header.dart';

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});
  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  ApiUser? _user;
  int _depositCount = 0;
  bool _uploadingAvatar = false;

  @override
  void initState() {
    super.initState();
    Future.wait([ApiService.getMe(), ApiService.getMyDeposits()])
        .then((results) {
          if (mounted) {
            setState(() {
              _user = results[0] as ApiUser;
              _depositCount = (results[1] as List).length;
            });
          }
        })
        .catchError((_) {});
  }

  Future<void> _pickAndUploadAvatar() async {
    final picker = ImagePicker();
    final picked = await picker.pickImage(
      source: ImageSource.gallery,
      imageQuality: 80,
    );
    if (picked == null || !mounted) return;

    setState(() => _uploadingAvatar = true);
    try {
      await ApiService.uploadAvatar(File(picked.path));
      final updated = await ApiService.getMe();
      if (mounted) setState(() => _user = updated);
      if (mounted) {
        AppToast.success(context, 'Profile picture updated!');
      }
    } catch (e) {
      if (mounted) {
        AppToast.error(
          context,
          'Upload failed: ${e.toString().replaceFirst("Exception: ", "")}',
        );
      }
    } finally {
      if (mounted) setState(() => _uploadingAvatar = false);
    }
  }

  Future<void> _signOut() async {
    await ApiService.clearToken();
    if (mounted) context.go('/login');
  }

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;

    final name = _user?.name ?? '—';
    final phone = _user?.phone ?? _user?.email ?? '—';
    final initial = name.isNotEmpty ? name[0].toUpperCase() : '?';
    final avatarUrl = _user?.profilePictureUrl;

    final menuItems = [
      (
        icon: Icons.history_rounded,
        label: 'Deposit History',
        route: '/history',
      ),
      (icon: Icons.credit_card_rounded, label: 'My Credits', route: '/credits'),
      (
        icon: Icons.location_on_rounded,
        label: 'Nearby Kiosks',
        route: '/kiosks',
      ),
      (icon: Icons.notifications_outlined, label: 'Notifications', route: null),
      (
        icon: Icons.settings_outlined,
        label: 'Account Settings',
        route: '/settings',
      ),
    ];

    return Scaffold(
      body: SingleChildScrollView(
        child: Column(
          children: [
            // The curved header + overlapping avatar takes the deck's own
            // personal-card layout (`EcoCharge.pdf` p.17/29/37, the "Taylor"
            // card already reused for the kiosk's own /auth/linked), drawn
            // with this app's own `WaveHeader` rather than a new curve, so
            // the wave language stays consistent with the auth flow. The
            // header itself stays brand-green regardless of theme, same
            // deliberate hero exception `CreditBalanceCard`'s gradient
            // already established - everything below it follows the system
            // theme like Profile's sibling tabs (Home/Credits/History/Kiosks).
            Stack(
              clipBehavior: Clip.none,
              alignment: Alignment.bottomCenter,
              children: [
                const WaveHeader(height: 170),
                Positioned(
                  bottom: -44,
                  child: GestureDetector(
                    onTap: _uploadingAvatar ? null : _pickAndUploadAvatar,
                    child: Stack(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(4),
                          decoration: const BoxDecoration(
                            color: AppTheme.fixedCardSurface,
                            shape: BoxShape.circle,
                          ),
                          child: CircleAvatar(
                            radius: 44,
                            backgroundColor: AppTheme.brandPrimarySoft,
                            backgroundImage: avatarUrl != null
                                ? NetworkImage(avatarUrl)
                                : null,
                            child: avatarUrl == null
                                ? Text(
                                    initial,
                                    style: const TextStyle(
                                      color: AppTheme.brandPrimary,
                                      fontSize: 32,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  )
                                : null,
                          ),
                        ),
                        Positioned(
                          bottom: 4,
                          right: 4,
                          child: Container(
                            width: 26,
                            height: 26,
                            decoration: const BoxDecoration(
                              color: AppTheme.brandPrimary,
                              shape: BoxShape.circle,
                            ),
                            child: _uploadingAvatar
                                ? const Padding(
                                    padding: EdgeInsets.all(5),
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: AppTheme.fixedCardSurface,
                                    ),
                                  )
                                : const Icon(
                                    Icons.camera_alt,
                                    size: 14,
                                    color: AppTheme.fixedCardSurface,
                                  ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 56),
            Text(name, style: textTheme.headlineSmall),
            const SizedBox(height: 4),
            Text(
              phone,
              style: textTheme.bodyMedium?.copyWith(
                color: colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: 16),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                _StatBadge(value: '$_depositCount', label: 'Bottles'),
                Container(
                  width: 1,
                  height: 32,
                  color: colorScheme.outlineVariant,
                  margin: const EdgeInsets.symmetric(horizontal: 20),
                ),
                _StatBadge(value: _user?.balanceLabel ?? '—', label: 'Balance'),
              ],
            ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  Card(
                    margin: EdgeInsets.zero,
                    child: Column(
                      children: menuItems.asMap().entries.map((e) {
                        final item = e.value;
                        final isLast = e.key == menuItems.length - 1;
                        return Column(
                          children: [
                            ListTile(
                              leading: Icon(
                                item.icon,
                                color: colorScheme.primary,
                              ),
                              title: Text(
                                item.label,
                                style: textTheme.bodyLarge,
                              ),
                              trailing: Icon(
                                Icons.chevron_right,
                                color: colorScheme.onSurfaceVariant,
                                size: 20,
                              ),
                              onTap: item.route != null
                                  ? () => context.go(item.route!)
                                  : null,
                            ),
                            if (!isLast) const Divider(height: 1, indent: 56),
                          ],
                        );
                      }).toList(),
                    ),
                  ),
                  const SizedBox(height: 16),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton(
                      onPressed: _signOut,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: colorScheme.error,
                        side: BorderSide(color: colorScheme.error),
                        padding: const EdgeInsets.symmetric(vertical: 14),
                      ),
                      child: const Text('Sign Out'),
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

class _StatBadge extends StatelessWidget {
  final String value, label;
  const _StatBadge({required this.value, required this.label});

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    return Column(
      children: [
        Text(
          value,
          style: AppTheme.monoStyle(
            context,
            fontSize: 18,
            fontWeight: FontWeight.w700,
          ),
        ),
        Text(
          label,
          style: TextStyle(color: colorScheme.onSurfaceVariant, fontSize: 12),
        ),
      ],
    );
  }
}
