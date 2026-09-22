import 'package:flutter/material.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/theme/app_theme.dart';
import 'package:ecocharge/widgets/slot_strip.dart';
import 'package:url_launcher/url_launcher.dart';

/// Nearby kiosks, with live charging-slot availability.
///
/// Reworked 2026-09-11 (docs/planning/02-design-mandate.md §4.7.5). Previously
/// this listed kiosks with a name, a status pill and a **dead "Navigate"
/// button whose onPressed was an empty closure** — it looked actionable and did
/// nothing.
///
/// The substantive addition is live slot state per kiosk. On the kiosk itself
/// you can see the machine; the phone is the only place where "are there free
/// slots right now" is a question worth asking, because it decides whether you
/// walk over at all. When every slot is busy the row says when one frees up
/// rather than just refusing.
class KioskListScreen extends StatefulWidget {
  const KioskListScreen({super.key});
  @override
  State<KioskListScreen> createState() => _KioskListScreenState();
}

class _KioskListScreenState extends State<KioskListScreen> {
  List<ApiKiosk> _kiosks = [];
  final Map<int, List<ApiPortStatus>> _ports = {};
  final Set<int> _portsLoading = {};
  int _receivedAtMs = DateTime.now().millisecondsSinceEpoch;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final kiosks = await ApiService.getKiosks();
      if (!mounted) return;
      setState(() {
        _kiosks = kiosks;
        _loading = false;
      });
      await _loadPorts(kiosks);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Could not load kiosks. Pull down to try again.';
      });
    }
  }

  Future<void> _loadPorts(List<ApiKiosk> kiosks) async {
    // Ports are fetched per kiosk and each is allowed to fail on its own — one
    // unreachable kiosk must not blank the availability of every other.
    setState(() => _portsLoading.addAll(kiosks.map((k) => k.id)));

    await Future.wait(
      kiosks.map((k) async {
        try {
          final p = await ApiService.getKioskPorts(k.id);
          if (!mounted) return;
          setState(() {
            _ports[k.id] = p;
            _receivedAtMs = DateTime.now().millisecondsSinceEpoch;
          });
        } catch (_) {
          // Leave this kiosk's entry absent — SlotAvailabilitySummary renders
          // "Slot status unavailable" rather than implying it is free.
        } finally {
          if (mounted) setState(() => _portsLoading.remove(k.id));
        }
      }),
    );
  }

  Future<void> _navigateTo(ApiKiosk k) async {
    // The data model carries a location string, not coordinates, so this opens
    // a maps search for it. Honest and useful — and a real control instead of
    // the empty closure that used to sit here.
    final query = Uri.encodeComponent('${k.name}, ${k.location}');
    final uri = Uri.parse(
      'https://www.google.com/maps/search/?api=1&query=$query',
    );
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } else if (mounted) {
      AppToast.warning(context, 'Could not open maps on this device.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Nearby Kiosks'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh_rounded),
            tooltip: 'Refresh slot availability',
            onPressed: _load,
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: _kiosks.isEmpty
                  ? ListView(
                      children: [
                        const SizedBox(height: 120),
                        Center(
                          child: Text(
                            _error ?? 'No kiosks found',
                            style: textTheme.bodyMedium?.copyWith(
                              color: colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ),
                      ],
                    )
                  : ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: _kiosks.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 12),
                      itemBuilder: (_, i) => _kioskCard(context, _kiosks[i]),
                    ),
            ),
    );
  }

  Widget _kioskCard(BuildContext context, ApiKiosk k) {
    final colorScheme = Theme.of(context).colorScheme;
    final textTheme = Theme.of(context).textTheme;
    // Same three-way mapping `home_screen.dart`'s `_KioskTile` already uses,
    // so a kiosk's status pill reads identically on Home and in this list.
    final (Color statusBg, Color statusFg) = switch (k.status) {
      'online' => (
        colorScheme.primaryContainer,
        colorScheme.onPrimaryContainer,
      ),
      'error' => (colorScheme.errorContainer, colorScheme.onErrorContainer),
      _ => (colorScheme.surfaceContainerHighest, colorScheme.onSurfaceVariant),
    };
    final ports = _ports[k.id] ?? const <ApiPortStatus>[];
    final offline = k.status == 'offline';

    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Text(k.name, style: textTheme.titleMedium)),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: statusBg,
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(
                          color: statusFg,
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Text(
                        k.status,
                        style: TextStyle(
                          color: statusFg,
                          fontSize: 12,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Row(
              children: [
                Icon(
                  Icons.location_on_outlined,
                  size: 14,
                  color: colorScheme.onSurfaceVariant,
                ),
                const SizedBox(width: 4),
                Expanded(
                  child: Text(
                    k.location,
                    style: textTheme.bodySmall?.copyWith(
                      color: colorScheme.onSurfaceVariant,
                    ),
                  ),
                ),
              ],
            ),

            if (!offline) ...[
              const SizedBox(height: 12),
              SlotAvailabilitySummary(
                ports: ports,
                loading: _portsLoading.contains(k.id),
              ),
              if (ports.isNotEmpty) ...[
                const SizedBox(height: 8),
                SlotStrip(ports: ports, receivedAtMs: _receivedAtMs),
              ],
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  onPressed: () => _navigateTo(k),
                  icon: const Icon(Icons.directions_rounded, size: 18),
                  label: const Text('Navigate'),
                  style: ElevatedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 10),
                  ),
                ),
              ),
            ] else ...[
              const SizedBox(height: 10),
              Text(
                'This kiosk is offline — slot status is unavailable.',
                style: textTheme.bodySmall?.copyWith(
                  color: colorScheme.onSurfaceVariant,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
