import 'dart:async';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/services/credit_format.dart';
import 'package:ecocharge/theme/app_theme.dart';
import 'package:ecocharge/widgets/credit_balance_card.dart';
import 'package:ecocharge/widgets/mascot_empty_state.dart';
import 'package:ecocharge/widgets/save_guest_entry.dart';

enum _TxFilter { all, earned, spent }

class CreditBalanceScreen extends StatefulWidget {
  const CreditBalanceScreen({super.key});
  @override
  State<CreditBalanceScreen> createState() => _CreditBalanceScreenState();
}

class _CreditBalanceScreenState extends State<CreditBalanceScreen> {
  ApiUser? _user;
  List<ApiTransaction> _transactions = [];
  bool _loading = true;
  Timer? _refreshTimer;
  DateTime? _lastUpdated;
  _TxFilter _filter = _TxFilter.all;

  @override
  void initState() {
    super.initState();
    Future.wait([ApiService.getMe(), ApiService.getMyTransactions()])
        .then((results) {
          if (mounted) {
            setState(() {
              _user = results[0] as ApiUser;
              _transactions = results[1] as List<ApiTransaction>;
              _loading = false;
              _lastUpdated = DateTime.now();
            });
          }
        })
        .catchError((_) {
          if (mounted) setState(() => _loading = false);
        });
    _refreshTimer = Timer.periodic(
      const Duration(seconds: 30),
      (_) => _refreshTransactions(),
    );
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _refreshTransactions() async {
    try {
      final transactions = await ApiService.getMyTransactions();
      if (mounted) {
        setState(() {
          _transactions = transactions;
          _lastUpdated = DateTime.now();
        });
      }
    } catch (_) {}
  }

  String get _lastUpdatedLabel {
    if (_lastUpdated == null) return '';
    final h = _lastUpdated!.hour.toString().padLeft(2, '0');
    final m = _lastUpdated!.minute.toString().padLeft(2, '0');
    final s = _lastUpdated!.second.toString().padLeft(2, '0');
    return 'Last updated $h:$m:$s';
  }

  String _dateGroupLabel(DateTime date) {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final day = DateTime(date.year, date.month, date.day);
    if (day == today) return 'Today';
    if (day == today.subtract(const Duration(days: 1))) return 'Yesterday';
    return DateFormat('MMM d, yyyy').format(date);
  }

  // Grouped client-side because the whole list is already in memory (this
  // endpoint returns every transaction, not a page of them) - unlike the
  // admin console's paginated tables, a client-side split here can't
  // misreport a total the server never sent.
  Map<String, List<ApiTransaction>> _grouped(
    List<ApiTransaction> transactions,
  ) {
    final groups = <String, List<ApiTransaction>>{};
    for (final t in transactions) {
      final parsed = DateTime.tryParse(t.timestamp);
      final label = parsed != null ? _dateGroupLabel(parsed) : 'Unknown date';
      groups.putIfAbsent(label, () => []).add(t);
    }
    return groups;
  }

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;

    final earned = _transactions
        .where((t) => t.isEarned)
        .fold<double>(0, (s, t) => s + t.amount);
    final spent = _transactions
        .where((t) => !t.isEarned)
        .fold<double>(0, (s, t) => s + t.amount);

    final filtered = switch (_filter) {
      _TxFilter.all => _transactions,
      _TxFilter.earned => _transactions.where((t) => t.isEarned).toList(),
      _TxFilter.spent => _transactions.where((t) => !t.isEarned).toList(),
    };
    final groups = _grouped(filtered);

    return Scaffold(
      appBar: AppBar(title: const Text('My Credits')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: CreditBalanceCard(creditBalance: _user?.creditBalance),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Row(
                    children: [
                      _StatCard(
                        icon: Icons.arrow_upward_rounded,
                        label: 'Total Earned',
                        value: '${formatCredits(earned)} min',
                        iconBg: colorScheme.primaryContainer,
                        iconColor: colorScheme.onPrimaryContainer,
                      ),
                      const SizedBox(width: 12),
                      _StatCard(
                        icon: Icons.arrow_downward_rounded,
                        label: 'Total Used',
                        value: '${formatCredits(spent)} min',
                        iconBg: colorScheme.errorContainer,
                        iconColor: colorScheme.onErrorContainer,
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                const Padding(
                  padding: EdgeInsets.symmetric(horizontal: 16),
                  child: SaveGuestEntry(),
                ),
                const SizedBox(height: 16),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: SizedBox(
                    width: double.infinity,
                    child: SegmentedButton<_TxFilter>(
                      segments: const [
                        ButtonSegment(value: _TxFilter.all, label: Text('All')),
                        ButtonSegment(
                          value: _TxFilter.earned,
                          label: Text('Earned'),
                        ),
                        ButtonSegment(
                          value: _TxFilter.spent,
                          label: Text('Used'),
                        ),
                      ],
                      selected: {_filter},
                      showSelectedIcon: false,
                      onSelectionChanged: (s) =>
                          setState(() => _filter = s.first),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text('Transaction History', style: textTheme.titleMedium),
                      if (_lastUpdated != null)
                        Text(_lastUpdatedLabel, style: textTheme.bodySmall),
                    ],
                  ),
                ),
                const SizedBox(height: 8),
                Expanded(
                  child: filtered.isEmpty
                      ? MascotEmptyState(
                          message: _transactions.isEmpty
                              ? "You haven't earned or spent any credits yet — recycle a bottle to start your balance."
                              : 'No transactions match this filter.',
                          actionLabel: _transactions.isEmpty
                              ? 'Scan a Kiosk'
                              : null,
                          onAction: _transactions.isEmpty
                              ? () => context.go('/scan')
                              : null,
                        )
                      : ListView(
                          padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                          children: [
                            for (final entry in groups.entries) ...[
                              Padding(
                                padding: const EdgeInsets.symmetric(
                                  vertical: 8,
                                ),
                                child: Text(
                                  entry.key,
                                  style: textTheme.labelLarge?.copyWith(
                                    color: colorScheme.onSurfaceVariant,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              for (final t in entry.value) ...[
                                _TransactionTile(transaction: t),
                                const SizedBox(height: 8),
                              ],
                            ],
                          ],
                        ),
                ),
              ],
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
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              CircleAvatar(
                radius: 18,
                backgroundColor: iconBg,
                child: Icon(icon, color: iconColor, size: 18),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      value,
                      style: AppTheme.monoStyle(
                        context,
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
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

class _TransactionTile extends StatelessWidget {
  const _TransactionTile({required this.transaction});
  final ApiTransaction transaction;

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;
    final badgeBg = transaction.isEarned
        ? colorScheme.primaryContainer
        : colorScheme.errorContainer;
    final badgeFg = transaction.isEarned
        ? colorScheme.onPrimaryContainer
        : colorScheme.onErrorContainer;
    final amountColor = transaction.isEarned
        ? colorScheme.primary
        : colorScheme.error;
    final parsed = DateTime.tryParse(transaction.timestamp);
    final dateLabel = parsed != null
        ? DateFormat('MMM d').format(parsed)
        : (transaction.timestamp.length > 10
              ? transaction.timestamp.substring(0, 10)
              : transaction.timestamp);

    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            CircleAvatar(
              radius: 20,
              backgroundColor: badgeBg,
              child: Icon(
                transaction.isEarned
                    ? Icons.arrow_upward_rounded
                    : Icons.arrow_downward_rounded,
                color: badgeFg,
                size: 18,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(transaction.label, style: textTheme.labelLarge),
                  Text(dateLabel, style: textTheme.bodySmall),
                ],
              ),
            ),
            Text(
              transaction.amountLabel,
              style: AppTheme.monoStyle(
                context,
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: amountColor,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

