import 'package:flutter/material.dart';
import 'package:flutter_app/services/api_service.dart';
import 'package:flutter_app/services/app_version_service.dart';
import 'package:flutter_app/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

/// The dismissible `optional`-tier update nudge (docs/planning/08-master-checklist.md
/// Phase E3b). Built 2026-09-11.
///
/// Why it lives on Home rather than at launch: `splash_screen.dart` handles
/// only [UpdateGateStatus.blocked], and deliberately lets `optional` through —
/// a non-mandatory update has no business interrupting a cold start. This is
/// the surface that was always meant to carry it.
///
/// **Dismissal is keyed by the version being offered.** Dismissing once must
/// not silence every future update, which is what a single `updateDismissed`
/// flag would do — the user would stop hearing about releases entirely and
/// never know why. A new `latestVersion` produces a new key and the nudge
/// returns exactly once for it.
///
/// It renders nothing at all when the gate says `ok` or `blocked`: `blocked` is
/// already a full-screen hard stop, so a banner underneath it would be noise.
class UpdateNudge extends StatefulWidget {
  const UpdateNudge({super.key});

  @override
  State<UpdateNudge> createState() => _UpdateNudgeState();
}

class _UpdateNudgeState extends State<UpdateNudge> {
  UpdateGateResult? _result;
  bool _dismissed = false;

  static String _prefsKey(String version) => 'update_nudge_dismissed_$version';

  @override
  void initState() {
    super.initState();
    _check();
  }

  Future<void> _check() async {
    try {
      final result = await AppVersionService(baseUrl: ApiService.baseUrl).check();
      if (!mounted) return;

      if (result.status != UpdateGateStatus.optional) {
        setState(() => _result = result);
        return;
      }

      final version = result.latestVersion;
      if (version == null) return;

      final prefs = await SharedPreferences.getInstance();
      final alreadyDismissed = prefs.getBool(_prefsKey(version)) ?? false;
      if (!mounted) return;
      setState(() {
        _result = result;
        _dismissed = alreadyDismissed;
      });
    } catch (_) {
      // Fail silent and fail open, matching AppVersionService's own contract:
      // a backend hiccup must never put an error in front of someone who just
      // wanted to see their credit balance.
    }
  }

  Future<void> _dismiss() async {
    final version = _result?.latestVersion;
    setState(() => _dismissed = true);
    if (version == null) return;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_prefsKey(version), true);
  }

  Future<void> _openDownload() async {
    final url = _result?.downloadUrl;
    if (url == null) return;
    final uri = Uri.parse(url);
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } else if (mounted) {
      AppToast.warning(context, 'Could not open the download page.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    if (result == null ||
        result.status != UpdateGateStatus.optional ||
        _dismissed) {
      return const SizedBox.shrink();
    }

    return Container(
      margin: const EdgeInsets.only(bottom: 16),
      padding: const EdgeInsets.fromLTRB(14, 12, 8, 12),
      decoration: BoxDecoration(
        color: const Color(0xFFFFFBEB),
        border: Border.all(color: AppColors.amber200, width: 1.5),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.system_update_rounded,
              size: 22, color: AppColors.amber700),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Version ${result.latestVersion} is available',
                  style: const TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 14,
                    color: Color(0xFF7C4A02),
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  "You're on ${result.installedVersion}. Updating is optional — "
                  'the app keeps working either way.',
                  style: const TextStyle(fontSize: 12.5, color: Color(0xFF7C6114)),
                ),
                if (result.downloadUrl != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: TextButton(
                      onPressed: _openDownload,
                      style: TextButton.styleFrom(
                        padding: EdgeInsets.zero,
                        minimumSize: const Size(0, 32),
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      ),
                      child: const Text(
                        'Get the update',
                        style: TextStyle(
                          fontWeight: FontWeight.w700,
                          color: AppColors.amber700,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          IconButton(
            icon: const Icon(Icons.close_rounded, size: 20),
            color: const Color(0xFF7C6114),
            tooltip: 'Dismiss',
            onPressed: _dismiss,
          ),
        ],
      ),
    );
  }
}
