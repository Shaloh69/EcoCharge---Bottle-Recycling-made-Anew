import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/theme/app_theme.dart';

enum _DepositFilter { all, accepted, rejected }

class DepositHistoryScreen extends StatefulWidget {
  const DepositHistoryScreen({super.key});
  @override
  State<DepositHistoryScreen> createState() => _DepositHistoryScreenState();
}

class _DepositHistoryScreenState extends State<DepositHistoryScreen> {
  List<ApiDeposit> _deposits = [];
  bool _loading = true;
  _DepositFilter _filter = _DepositFilter.all;

  @override
  void initState() {
    super.initState();
    ApiService.getMyDeposits()
        .then((d) {
          if (mounted) {
            setState(() {
              _deposits = d;
              _loading = false;
            });
          }
        })
        .catchError((_) {
          if (mounted) setState(() => _loading = false);
        });
  }

  String _dateGroupLabel(DateTime date) {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final day = DateTime(date.year, date.month, date.day);
    if (day == today) return 'Today';
    if (day == today.subtract(const Duration(days: 1))) return 'Yesterday';
    return DateFormat('MMM d, yyyy').format(date);
  }

  // Grouped client-side - `getMyDeposits()` already returns the complete
  // list, so unlike the admin console's paginated tables this can't
  // misreport a total the server never sent (same reasoning as
  // credit_balance_screen's grouping).
  Map<String, List<ApiDeposit>> _grouped(List<ApiDeposit> deposits) {
    final groups = <String, List<ApiDeposit>>{};
    for (final d in deposits) {
      final parsed = DateTime.tryParse(d.timestamp);
      final label = parsed != null ? _dateGroupLabel(parsed) : 'Unknown date';
      groups.putIfAbsent(label, () => []).add(d);
    }
    return groups;
  }

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;

    final filtered = switch (_filter) {
      _DepositFilter.all => _deposits,
      _DepositFilter.accepted => _deposits.where((d) => d.accepted).toList(),
      _DepositFilter.rejected => _deposits.where((d) => !d.accepted).toList(),
    };
    final groups = _grouped(filtered);

    return Scaffold(
      appBar: AppBar(title: const Text('Deposit History')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                if (_deposits.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                    child: SizedBox(
                      width: double.infinity,
                      child: SegmentedButton<_DepositFilter>(
                        segments: const [
                          ButtonSegment(
                            value: _DepositFilter.all,
                            label: Text('All'),
                          ),
                          ButtonSegment(
                            value: _DepositFilter.accepted,
                            label: Text('Accepted'),
                          ),
                          ButtonSegment(
                            value: _DepositFilter.rejected,
                            label: Text('Rejected'),
                          ),
                        ],
                        selected: {_filter},
                        showSelectedIcon: false,
                        onSelectionChanged: (s) =>
                            setState(() => _filter = s.first),
                      ),
                    ),
                  ),
                Expanded(
                  child: _deposits.isEmpty
                      ? _EmptyState(
                          colorScheme: colorScheme,
                          textTheme: textTheme,
                        )
                      : filtered.isEmpty
                      ? Center(
                          child: Text(
                            'No deposits match this filter',
                            style: textTheme.bodyMedium?.copyWith(
                              color: colorScheme.onSurfaceVariant,
                            ),
                          ),
                        )
                      : ListView(
                          padding: const EdgeInsets.all(16),
                          children: [
                            for (final entry in groups.entries) ...[
                              Padding(
                                padding: const EdgeInsets.only(bottom: 8),
                                child: Text(
                                  entry.key,
                                  style: textTheme.labelLarge?.copyWith(
                                    color: colorScheme.onSurfaceVariant,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              for (final d in entry.value) ...[
                                _DepositTile(deposit: d),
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

class _DepositTile extends StatelessWidget {
  const _DepositTile({required this.deposit});
  final ApiDeposit deposit;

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
    final parsed = DateTime.tryParse(deposit.timestamp);
    final dateLabel = parsed != null
        ? DateFormat('MMM d').format(parsed)
        : (deposit.timestamp.length > 10
              ? deposit.timestamp.substring(0, 10)
              : deposit.timestamp);

    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            CircleAvatar(
              radius: 24,
              backgroundColor: badgeBg,
              child: Icon(
                deposit.accepted
                    ? Icons.local_drink_rounded
                    : Icons.block_rounded,
                color: badgeFg,
                size: 22,
              ),
            ),
            const SizedBox(width: 14),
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
                  style: AppTheme.monoStyle(
                    context,
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: creditColor,
                  ),
                ),
                Text(
                  '${(deposit.confidence * 100).toInt()}% conf.',
                  style: textTheme.bodySmall,
                ),
                Text(dateLabel, style: textTheme.bodySmall),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _EmptyState extends StatelessWidget {
  const _EmptyState({required this.colorScheme, required this.textTheme});
  final ColorScheme colorScheme;
  final TextTheme textTheme;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            Icons.local_drink_outlined,
            size: 48,
            color: colorScheme.onSurfaceVariant,
          ),
          const SizedBox(height: 12),
          Text(
            'No deposits yet',
            style: textTheme.titleMedium?.copyWith(
              color: colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}
