import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Where the app finds the EcoCharge server.
///
/// The server sits behind a Cloudflare quick tunnel whose hostname changes
/// every time the host restarts - eleven times in the five days to 2026-10-09 -
/// so an address baked into the APK is wrong within days, and every phone with
/// that build stops working until a new APK is installed. Instead the app asks
/// a small public file (a gist) for the CURRENT address when it starts, so a
/// restart means editing that file, not releasing an app.
///
/// Order, first one that ANSWERS wins:
///   1. the address in the gist,
///   2. the last address that worked on this phone,
///   3. the one built into this APK.
/// "Answers" means `GET /health` returns 200. An address is never used on the
/// strength of being written down: a gist left pointing at a dead tunnel, or a
/// stale remembered address, falls through to the next one instead of breaking
/// the app.
///
/// Safety. The address decides where the phone sends the person's login token,
/// so a gist that can be edited by someone else could redirect it. Two limits:
/// only `https`, and only a `*.trycloudflare.com` host (the tunnels this
/// project uses) are accepted; and the gist must be one only the project owner
/// can edit. These limits do NOT stop an attacker with the owner's gist
/// account from pointing the app at a tunnel they run - protect that account.
/// When the project moves to a fixed domain, replace [allowedHostSuffixes]
/// with it.
///
/// The gist is https://gist.github.com/Shaloh69/933e972ca36b8ddb6ab475a6448e2a79
/// (created 2026-10-12, owned by the repo's account). The app reads its
/// "always latest" raw URL - no commit hash in it - so an edit is seen at the
/// next start. `--dart-define=ENDPOINT_GIST_URL=...` overrides it (an empty
/// value turns step 1 off). Content: `{"api": "https://....trycloudflare.com"}`.
/// Update it after every server restart with `ops/publish_endpoint.ps1`.
class ApiEndpoint {
  ApiEndpoint._();

  /// The address baked into this build; step 3, and the answer when nothing
  /// else answers.
  static const builtIn = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://essence-choose-figures-bailey.trycloudflare.com',
  );

  static const gistUrl = String.fromEnvironment(
    'ENDPOINT_GIST_URL',
    defaultValue:
        'https://gist.githubusercontent.com/Shaloh69/933e972ca36b8ddb6ab475a6448e2a79/raw/endpoint.json',
  );

  static const allowedHostSuffixes = ['.trycloudflare.com'];

  static const _prefsKey = 'api_endpoint_last_good';

  /// How long to wait for the gist, and for a candidate's /health. Short on
  /// purpose: this runs before the first screen, and a phone on a bad network
  /// must not stare at the splash for a minute.
  static const _timeout = Duration(seconds: 4);

  static String _current = builtIn;

  /// The address every request uses. Set once by [resolve] at start-up.
  static String get current => _current;

  /// Where the answer came from, for the log and for tests.
  static String source = 'built-in';

  /// Pick the address and remember it. Never throws: the worst case is the
  /// built-in address, which is what the app did before this existed.
  static Future<void> resolve({
    http.Client? client,
    SharedPreferences? prefs,
    String? gist,
  }) async {
    final c = client ?? http.Client();
    final p = prefs ?? await SharedPreferences.getInstance();
    final g = gist ?? gistUrl;

    final candidates = <(String, String)>[];

    if (g.isNotEmpty) {
      final fromGist = await _readGist(c, g);

      if (fromGist != null) candidates.add((fromGist, 'gist'));
    }
    final last = normalize(p.getString(_prefsKey));

    if (last != null) candidates.add((last, 'remembered'));
    final built = normalize(builtIn);

    if (built != null) candidates.add((built, 'built-in'));

    final tried = <String>{};

    for (final (url, why) in candidates) {
      if (!tried.add(url)) continue;
      if (await _answers(c, url)) {
        _current = url;
        source = why;
        await p.setString(_prefsKey, url);
        // One line in logcat (`flutter` tag) says which step won and where
        // the app is talking - the first thing to read on a phone that
        // cannot reach the server.
        debugPrint('[ApiEndpoint] using $url (from $why)');

        return;
      }
    }
    // Nothing answered (offline, or the server is down): keep the best guess.
    // The remembered address beats the built-in one, which may be older still.
    _current = candidates.isNotEmpty ? candidates.first.$1 : builtIn;
    source = 'unverified';
    debugPrint('[ApiEndpoint] nothing answered; trying $_current anyway');
  }

  /// `https` and an allowed host, without a path or trailing slash; null if it
  /// is anything else. The only gate between a text file and the login token.
  static String? normalize(String? raw) {
    if (raw == null) return null;
    final uri = Uri.tryParse(raw.trim());

    if (uri == null || uri.scheme != 'https' || uri.host.isEmpty) return null;
    if (uri.hasPort && uri.port != 443) return null;
    if (uri.userInfo.isNotEmpty) return null;
    final host = uri.host.toLowerCase();

    if (!allowedHostSuffixes.any(host.endsWith)) return null;

    return 'https://$host';
  }

  /// The address in the gist's JSON, or null if it is missing or not allowed.
  static String? parseGist(String body) {
    try {
      final data = jsonDecode(body);

      if (data is! Map) return null;

      return normalize(data['api'] as String?);
    } catch (_) {
      return null;
    }
  }

  static Future<String?> _readGist(http.Client c, String url) async {
    try {
      // A cache-buster: raw gist URLs are cached for minutes, and the whole
      // point is to see an edit made a moment ago.
      final u = Uri.parse(url).replace(
        queryParameters: {
          ...Uri.parse(url).queryParameters,
          't': DateTime.now().millisecondsSinceEpoch.toString(),
        },
      );
      // No request headers on purpose: a custom one (Cache-Control was tried)
      // makes a browser send a CORS preflight, which GitHub's raw server
      // refuses - the web build then never saw the gist. The `t` query above
      // is what defeats the cache.
      final res = await c.get(u).timeout(_timeout);

      return res.statusCode == 200 ? parseGist(res.body) : null;
    } catch (_) {
      return null;
    }
  }

  static Future<bool> _answers(http.Client c, String base) async {
    try {
      final res = await c.get(Uri.parse('$base/health')).timeout(_timeout);

      return res.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  // ── Looking again when the address stops working ─────────────────────────
  //
  // [resolve] runs once, at launch. After a tunnel change (every server restart)
  // a phone that already had the app open kept calling the dead address until
  // the app was fully closed: found 2026-10-14, when the user saw "no connection
  // to the server" while the server was healthy and the gist was current.

  /// Not more often than this, so a server that is simply down is not hammered
  /// with a gist read and a health check on every failed request.
  static const recoverEvery = Duration(seconds: 10);

  static DateTime? _lastRecover;
  static Future<bool>? _recovering;

  /// A request to [failed] could not get through. Look the address up again and
  /// say whether it moved, i.e. whether the same request is worth sending once
  /// more. True only when the address is now different: the failed one was a
  /// dead host, so the request cannot have reached the real server, which makes
  /// the retry safe even for a POST. Never throws.
  static Future<bool> recover({
    required String failed,
    http.Client? client,
    SharedPreferences? prefs,
    String? gist,
    DateTime? now,
  }) {
    // Another request already moved us on while this one was in flight.
    if (_current != failed) return Future.value(true);
    // Many requests fail at once when the address dies; they share one lookup.
    if (_recovering != null) return _recovering!;
    final t = now ?? DateTime.now();

    if (_lastRecover != null && t.difference(_lastRecover!) < recoverEvery) {
      return Future.value(false);
    }
    _lastRecover = t;
    final run = () async {
      try {
        await resolve(client: client, prefs: prefs, gist: gist);

        return _current != failed;
      } catch (_) {
        return false;
      } finally {
        _recovering = null;
      }
    }();

    _recovering = run;

    return run;
  }

  /// Test seam only.
  static void reset() {
    _current = builtIn;
    source = 'built-in';
    _lastRecover = null;
    _recovering = null;
  }
}
