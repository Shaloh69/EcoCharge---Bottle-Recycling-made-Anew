import 'dart:async';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:skeletonizer/skeletonizer.dart';
import 'package:ecocharge/theme/app_theme.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/services/friendly_error.dart';
import 'package:ecocharge/widgets/charging_now_card.dart';
import 'package:ecocharge/widgets/credit_balance_card.dart';
import 'package:ecocharge/widgets/eco_mascot.dart';
import 'package:ecocharge/widgets/save_guest_entry.dart';
import 'package:ecocharge/widgets/update_nudge.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  ApiUser? _user;
  List<ApiDeposit> _deposits = [];
  List<ApiKiosk> _kiosks = [];
  List<ApiChargingSession> _charging = [];
  bool _loading = true;
  Timer? _refreshTimer;

  // Skeleton placeholders — same shape as real data so Skeletonizer's bones
  // match the loaded layout exactly (no layout jump), per the design
  // mandate's loading rule.
  static const _placeholderKiosks = [
    ApiKiosk(
      id: -1,
      name: 'Kiosk Name',
      location: 'Location',
      status: 'online',
    ),
    ApiKiosk(
      id: -2,
      name: 'Kiosk Name',
      location: 'Location',
      status: 'online',
    ),
  ];
  static const _placeholderDeposits = [
    ApiDeposit(
      id: -1,
      brand: 'Brand',
      volumeMl: 500,
      condition: 'perfect',
      confidence: 1,
      creditsAwarded: 2,
      timestamp: '2026-01-01',
    ),
    ApiDeposit(
      id: -2,
      brand: 'Brand',
      volumeMl: 500,
      condition: 'perfect',
      confidence: 1,
      creditsAwarded: 2,
      timestamp: '2026-01-01',
    ),
  ];

  @override
  void initState() {
    super.initState();
    _load();
    _refreshTimer = Timer.periodic(
      const Duration(seconds: 30),
      (_) => _refreshBalance(),
    );
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _refreshBalance() async {
    try {
      final user = await ApiService.getMe();
      if (mounted) setState(() => _user = user);
    } catch (_) {}
    await _loadCharging();
  }

  // Separate from _load on purpose: a failure here must not blank the rest of
  // Home, and a stale list is better than none while the network recovers.
  Future<void> _loadCharging() async {
    try {
      final sessions = await ApiService.getMyActiveCharging();
      if (mounted) setState(() => _charging = sessions);
    } catch (_) {}
  }

  Future<void> _stopSession(ApiChargingSession s) async {
    try {
      await ApiService.stopCharging(s.id);
      if (mounted) AppToast.success(context, 'Port ${s.portNumber} stopped.');
    } catch (e) {
      if (mounted) {
        AppToast.error(
          context,
          friendlyError(
            e,
            fallback: "We couldn't stop port ${s.portNumber}. Try again.",
          ),
        );
      }
    }
    await _loadCharging();
  }

  String _kioskName(int id) {
    for (final k in _kiosks) {
      if (k.id == id) return k.name;
    }
    return 'Kiosk #$id';
  }

  Future<void> _load() async {
    try {
      final results = await Future.wait([
        ApiService.getMe(),
        ApiService.getMyDeposits(),
        ApiService.getKiosks(),
      ]);
      if (mounted) {
        setState(() {
          _user = results[0] as ApiUser;
          _deposits = results[1] as List<ApiDeposit>;
          _kiosks = results[2] as List<ApiKiosk>;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
    await _loadCharging();
  }

  @override
  Widget build(BuildContext context) {
    final firstName = _user?.name.split(' ').first ?? 'there';
    final initial = firstName.isNotEmpty ? firstName[0].toUpperCase() : '?';
    final textTheme = Theme.of(context).textTheme;
    final colorScheme = Theme.of(context).colorScheme;

    return Scaffold(
      body: SafeArea(
        child: Skeletonizer(
          enabled: _loading,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Plain greeting header, no AppBar chrome — the balance card
                // below is the hero, per the design mandate; a coloured bar
                // above it would compete for attention instead of framing it.
                Row(
                  children: [
                    // Brief §3.3 App placement matrix: "home greeting" — Buer
                    // welcoming the person in, beside their own identity
                    // (the avatar) rather than replacing it.
                    const EcoMascot(size: 44),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Hello, $firstName!',
                            style: textTheme.headlineMedium,
                          ),
                          Text(
                            'Welcome to EcoCharge',
                            style: textTheme.bodyMedium,
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.notifications_outlined),
                      onPressed: () {},
                    ),
                    GestureDetector(
                      onTap: () => context.go('/profile'),
                      child: CircleAvatar(
                        radius: 20,
                        backgroundColor: AppTheme.brandPrimary,
                        child: Text(
                          initial,
                          style: const TextStyle(
                            color: AppTheme.onBrandGradient,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 20),
                // The person's own live sessions first: the one thing on this
                // screen that is running out while they look at it.
                if (_charging.isNotEmpty) ...[
                  Text('Charging now', style: textTheme.titleLarge),
                  const SizedBox(height: 12),
                  for (final s in _charging)
                    ChargingNowCard(
                      key: ValueKey(s.id),
                      session: s,
                      kioskName: _kioskName(s.kioskId),
                      onStop: () => _stopSession(s),
                      onTimeUp: _loadCharging,
                      onOpen: () => context.go(
                        '/charging',
                        extra: {
                          'sessionId': s.id,
                          'durationSeconds': s.remainingSeconds(),
                          'portNumber': s.portNumber,
                        },
                      ),
                    ),
                  const SizedBox(height: 16),
                ],
                // Optional-tier update nudge (Phase E3b). Renders nothing unless
                // the gate says `optional` and this exact version hasn't been
                // dismissed, so it costs nothing on the normal path.
                const UpdateNudge(),
                CreditBalanceCard(
                  creditBalance: _loading ? null : _user?.creditBalance,
                ),
                const SizedBox(height: 16),
                Row(
                  children: [
                    _StatCard(
                      icon: Icons.recycling_rounded,
                      label: 'Bottles',
                      value: _loading ? '00' : '${_deposits.length}',
                      iconBg: colorScheme.primaryContainer,
                      iconColor: colorScheme.onPrimaryContainer,
                    ),
                    const SizedBox(width: 12),
                    _StatCard(
                      icon: Icons.bolt_rounded,
                      label: 'Balance',
                      value: _loading ? '— min' : (_user?.balanceLabel ?? '—'),
                      iconBg: colorScheme.tertiaryContainer,
                      iconColor: colorScheme.onTertiaryContainer,
                    ),
                  ],
                ),
                const SizedBox(height: 20),
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton.icon(
                    onPressed: () => context.go('/scan'),
                    icon: const Icon(Icons.qr_code_scanner),
                    label: const Text('Scan Kiosk'),
                    style: ElevatedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 16),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                // Prompt 19: quiet, below the main action (design review).
                const SaveGuestEntry(),
                const SizedBox(height: 24),
                Text('Nearby Kiosks', style: textTheme.titleLarge),
                const SizedBox(height: 12),
                ...(_loading ? _placeholderKiosks : _kiosks.take(2).toList())
                    .asMap()
                    .entries
                    .map(
                      (e) => _KioskTile(kiosk: e.value)
                          .animate(delay: (e.key * 60).ms)
                          .fadeIn(duration: 280.ms)
                          .slideX(begin: 0.04, end: 0, duration: 280.ms),
                    ),
                const SizedBox(height: 16),
                Row(
                  children: [
                    Text('Recent Deposits', style: textTheme.titleLarge),
                    const Spacer(),
                    TextButton(
                      onPressed: () => context.go('/history'),
                      child: const Text('See all'),
                    ),
                  ],
                ),
                ...(_loading
                        ? _placeholderDeposits
                        : _deposits.take(2).toList())
                    .asMap()
                    .entries
                    .map(
                      (e) => _DepositTile(deposit: e.value)
                          .animate(delay: (e.key * 60).ms)
                          .fadeIn(duration: 280.ms)
                          .slideX(begin: 0.04, end: 0, duration: 280.ms),
                    ),
                // A plain line, not a second mascot: Buer is already in the
                // greeting at the top of this screen.
                if (!_loading && _deposits.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Text(
                      'Your first recycled bottle will show up here.',
                      style: textTheme.bodyMedium?.copyWith(
                        color: colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _StatCard extends StatelessWidget {
  final IconData icon;
  final String label, value;
  final Color iconBg, iconColor;
  const _StatCard({
    required this.icon,
    required this.label,
    required this.value,
    required this.iconBg,
    required this.iconColor,
  });
  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    return Expanded(
      child: Card(
        margin: EdgeInsets.zero,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              CircleAvatar(
                radius: 20,
                backgroundColor: iconBg,
                child: Icon(icon, color: iconColor, size: 20),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(value, style: textTheme.titleLarge),
                    Text(label, style: textTheme.bodySmall),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _KioskTile extends StatelessWidget {
  final ApiKiosk kiosk;
  const _KioskTile({required this.kiosk});
  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;
    final (Color statusBg, Color statusFg) = switch (kiosk.status) {
      'online' => (
        colorScheme.primaryContainer,
        colorScheme.onPrimaryContainer,
      ),
      'error' => (colorScheme.errorContainer, colorScheme.onErrorContainer),
      _ => (colorScheme.surfaceContainerHighest, colorScheme.onSurfaceVariant),
    };
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            CircleAvatar(
              radius: 21,
              backgroundColor: colorScheme.primaryContainer,
              child: Icon(
                Icons.ev_station_rounded,
                color: colorScheme.onPrimaryContainer,
                size: 22,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(kiosk.name, style: textTheme.labelLarge),
                  Text(kiosk.location, style: textTheme.bodySmall),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: statusBg,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                kiosk.status,
                style: TextStyle(
                  color: statusFg,
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DepositTile extends StatelessWidget {
  final ApiDeposit deposit;
  const _DepositTile({required this.deposit});
  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;
    final badgeBg = deposit.accepted
        ? colorScheme.primaryContainer
        : colorScheme.errorContainer;
    final badgeFg = deposit.accepted
        ? colorScheme.onPrimaryContainer
        : colorScheme.onErrorContainer;
    final creditColor = deposit.accepted
        ? colorScheme.primary
        : colorScheme.error;
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            CircleAvatar(
              radius: 21,
              backgroundColor: badgeBg,
              child: Icon(
                deposit.accepted
                    ? Icons.local_drink_rounded
                    : Icons.block_rounded,
                color: badgeFg,
                size: 20,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(deposit.brand, style: textTheme.labelLarge),
                  Text(
                    '${deposit.volumeLabel} · ${deposit.condition}',
                    style: textTheme.bodySmall,
                  ),
                ],
              ),
            ),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text(
                  deposit.creditLabel,
                  style: TextStyle(
                    color: creditColor,
                    fontWeight: FontWeight.bold,
                    fontSize: 14,
                  ),
                ),
                Text(
                  deposit.timestamp.length > 10
                      ? deposit.timestamp.substring(0, 10)
                      : deposit.timestamp,
                  style: textTheme.bodySmall,
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
