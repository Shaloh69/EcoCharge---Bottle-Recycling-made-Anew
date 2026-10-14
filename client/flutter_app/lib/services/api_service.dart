import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:ecocharge/services/api_endpoint.dart';
import 'package:ecocharge/services/credit_format.dart';

// Self-hosted on desktop-gklhcri behind a Cloudflare quick tunnel whose
// hostname changes on every restart. The address comes from ApiEndpoint, which
// asks a public gist for the current one at start-up; the address built into
// the APK is only the last resort (see services/api_endpoint.dart).
String get _base => ApiEndpoint.current;

class ApiUser {
  final int id;
  final String name;
  final String email;
  final String? phone;
  final String? profilePictureUrl;
  final double creditBalance;
  final bool isAdmin;
  const ApiUser({
    required this.id,
    required this.name,
    required this.email,
    this.phone,
    this.profilePictureUrl,
    required this.creditBalance,
    required this.isAdmin,
  });
  factory ApiUser.fromJson(Map<String, dynamic> j) => ApiUser(
        id: j['id'] as int,
        name: j['name'] as String,
        email: j['email'] as String,
        phone: j['phone'] as String?,
        profilePictureUrl: j['profile_picture_url'] as String?,
        creditBalance: readCredits(j['credit_balance']),
        isAdmin: j['is_admin'] as bool? ?? false,
      );
  String get balanceLabel => '${formatCredits(creditBalance)} min';
}

class ApiDeposit {
  final int id;
  final String brand;
  final int volumeMl;
  final String condition;
  final double confidence;
  final double creditsAwarded;
  final String timestamp;
  const ApiDeposit({
    required this.id,
    required this.brand,
    required this.volumeMl,
    required this.condition,
    required this.confidence,
    required this.creditsAwarded,
    required this.timestamp,
  });
  factory ApiDeposit.fromJson(Map<String, dynamic> j) => ApiDeposit(
        id: j['id'] as int,
        brand: j['brand'] as String? ?? 'Unknown',
        volumeMl: (j['volume_ml'] as num?)?.toInt() ?? 0,
        condition: j['condition'] as String? ?? '',
        confidence: (j['confidence'] as num?)?.toDouble() ?? 0.0,
        creditsAwarded: readCredits(j['credits_awarded']),
        timestamp: j['timestamp'] as String? ?? '',
      );
  bool get accepted => creditsAwarded > 0;
  String get creditLabel =>
      accepted ? '+${formatCredits(creditsAwarded)} min' : 'Rejected';
  String get volumeLabel => volumeMl > 0 ? '${volumeMl}ml' : 'Unknown';
}

class ApiTransaction {
  final int id;
  final String type;
  final double amount;
  final double balanceAfter;
  final String timestamp;

  /// What the move was for (`ref_type`): bottle_deposit, charging_session,
  /// guest_claim (prompt 19), guest_expired. Null on older rows.
  final String? refType;
  const ApiTransaction({
    required this.id,
    required this.type,
    required this.amount,
    required this.balanceAfter,
    required this.timestamp,
    this.refType,
  });
  factory ApiTransaction.fromJson(Map<String, dynamic> j) => ApiTransaction(
        id: j['id'] as int,
        type: j['type'] as String,
        amount: readCredits(j['amount']),
        balanceAfter: readCredits(j['balance_after']),
        timestamp: j['timestamp'] as String? ?? '',
        refType: j['ref_type'] as String?,
      );
  bool get isEarned => type == 'EARN';

  /// A person's words for the row, not the ledger's ("EARN"). A saved guest
  /// account had no name here before prompt 19 added the move.
  String get label => switch (refType) {
        'bottle_deposit' => 'Bottle recycled',
        'charging_session' => 'Charging',
        'guest_claim' => isEarned ? 'Saved from a guest account' : 'Moved to an account',
        'guest_expired' => 'Guest account expired',
        _ => isEarned ? 'Credits added' : 'Credits used',
      };
  String get amountLabel => isEarned
      ? '+${formatCredits(amount)} min'
      : '-${formatCredits(amount)} min';
}

class ApiKiosk {
  final int id;
  final String name;
  final String location;
  final String status;
  final String? lastSeenAt;
  const ApiKiosk({
    required this.id,
    required this.name,
    required this.location,
    required this.status,
    this.lastSeenAt,
  });
  factory ApiKiosk.fromJson(Map<String, dynamic> j) => ApiKiosk(
        id: j['id'] as int,
        name: j['name'] as String,
        location: j['location'] as String,
        status: j['status'] as String,
        lastSeenAt: j['last_seen_at'] as String?,
      );
}

/// One of the signed-in person's own charging sessions, as
/// `GET /api/charging/active` reports it (sessionToJson in routes/charging.ts).
/// A person may hold several ports at once (user, 2026-09-18).
class ApiChargingSession {
  final int id;
  final int kioskId;
  final int portNumber;
  final double creditsUsed;
  final int durationSeconds;
  final DateTime startedAt;
  const ApiChargingSession({
    required this.id,
    required this.kioskId,
    required this.portNumber,
    required this.creditsUsed,
    required this.durationSeconds,
    required this.startedAt,
  });
  factory ApiChargingSession.fromJson(Map<String, dynamic> j) =>
      ApiChargingSession(
        id: j['id'] as int,
        kioskId: (j['kiosk_id'] as num).toInt(),
        portNumber: (j['port_number'] as num).toInt(),
        creditsUsed: readCredits(j['credits_used']),
        durationSeconds: (j['duration_seconds'] as num?)?.toInt() ?? 0,
        startedAt: DateTime.parse(j['started_at'] as String).toLocal(),
      );

  /// Time left, from the phone's clock. Never negative: the server ends the
  /// session itself when the time is up, and the list refreshes.
  int remainingSeconds([DateTime? now]) {
    final end = startedAt.add(Duration(seconds: durationSeconds));
    final left = end.difference(now ?? DateTime.now()).inSeconds;
    return left < 0 ? 0 : left;
  }
}

/// One charging port at a kiosk, as `GET /api/kiosk/:id/ports` reports it.
///
/// Mirrors `getPortStatus` in server/server_main/src/routes/kiosk.ts, the single
/// producer for both the REST route and the SSE broadcast. Always four ports:
/// that loop is a hardcoded 1..4 matching the real hardware.
class ApiPortStatus {
  final int port;
  final bool available;
  final bool relayOn;
  final double watts;

  /// Counts down to 0. Null when the port is free.
  final int? remainingSeconds;

  /// Counts up from session start. Null when the port is free.
  final int? elapsedSeconds;

  /// What is plugged in, judged by measured draw (server loadMeteringService,
  /// added 2026-09-13): idle | phone | powerbank | laptop | unsupported.
  /// Null until the port's sensor is trusted.
  final String? deviceClass;

  /// enforced | monitoring | untrusted.
  final String? metering;

  const ApiPortStatus({
    required this.port,
    required this.available,
    required this.relayOn,
    required this.watts,
    this.remainingSeconds,
    this.elapsedSeconds,
    this.deviceClass,
    this.metering,
  });

  factory ApiPortStatus.fromJson(Map<String, dynamic> j) => ApiPortStatus(
        port: j['port'] as int,
        available: j['available'] as bool? ?? true,
        relayOn: j['relay_on'] as bool? ?? false,
        watts: (j['watts'] as num?)?.toDouble() ?? 0.0,
        remainingSeconds: (j['remaining_seconds'] as num?)?.toInt(),
        elapsedSeconds: (j['elapsed_seconds'] as num?)?.toInt(),
        deviceClass: j['device_class'] as String?,
        metering: j['metering'] as String?,
      );

  /// Short label for a small tile, or null when there is nothing trustworthy
  /// to say. Never shown from an untrusted sensor: a label guessed from noise
  /// is worse than no label.
  String? get deviceShortLabel {
    if (metering == 'untrusted') return null;
    switch (deviceClass) {
      case 'phone':
        return 'Phone';
      case 'powerbank':
        return 'Power bank';
      case 'laptop':
        return 'Laptop';
      case 'unsupported':
        return 'Unsupported';
      default:
        return null;
    }
  }

  static String formatDuration(int totalSeconds) {
    final s = totalSeconds < 0 ? 0 : totalSeconds;
    final h = s ~/ 3600;
    final m = (s % 3600) ~/ 60;
    if (h > 0) return '${h}h ${m.toString().padLeft(2, '0')}m';
    if (m > 0) return '${m}m';
    return '${s}s';
  }

  String get elapsedLabel =>
      elapsedSeconds == null ? 'In use' : formatDuration(elapsedSeconds!);
  String get remainingLabel =>
      remainingSeconds == null ? '' : '${formatDuration(remainingSeconds!)} left';
}

/// What a bottle earns and what a credit buys — `GET /api/kiosk/tariff`.
/// Read live rather than hardcoded: an admin can change these at runtime.
class ApiTariff {
  final double minutesPerCredit;
  final List<({String label, int? maxMl, double credits})> tiers;

  const ApiTariff({required this.minutesPerCredit, required this.tiers});

  factory ApiTariff.fromJson(Map<String, dynamic> j) => ApiTariff(
        minutesPerCredit: (j['minutes_per_credit'] as num?)?.toDouble() ?? 1,
        tiers: ((j['tiers'] as List?) ?? [])
            .map((t) => (
                  label: (t as Map<String, dynamic>)['label'] as String? ?? '',
                  maxMl: (t['max_ml'] as num?)?.toInt(),
                  credits: readCredits(t['credits']),
                ))
            .toList(),
      );
}

/// What a guest-account claim moved (`POST /api/guest/claim`).
class GuestClaim {
  final double moved;
  final double newBalance;
  final String guestNumber;
  const GuestClaim({
    required this.moved,
    required this.newBalance,
    required this.guestNumber,
  });
  factory GuestClaim.fromJson(Map<String, dynamic> j) => GuestClaim(
        moved: readCredits(j['moved']),
        newBalance: readCredits(j['new_balance']),
        guestNumber: j['guest_number'] as String? ?? '',
      );
}

/// Why a claim was refused, as the server answers it. `noMatch` covers an
/// unknown number, a wrong PIN AND an expired account on purpose - the server
/// gives one answer for all three so it cannot be used to find live numbers.
enum GuestClaimErrorKind { noMatch, locked, alreadySaved, notAllowed, other }

class GuestClaimError implements Exception {
  final GuestClaimErrorKind kind;
  final int? retryAfterSeconds;
  const GuestClaimError(this.kind, {this.retryAfterSeconds});

  factory GuestClaimError.fromResponse(int status, Map<String, dynamic> body) {
    switch (status) {
      case 401:
        // Only the server's own "no_match": a 401 for an expired sign-in on
        // this phone must not read as "that number and PIN don't match".
        return GuestClaimError(
          body['error'] == 'no_match'
              ? GuestClaimErrorKind.noMatch
              : GuestClaimErrorKind.other,
        );
      case 429:
        return GuestClaimError(
          GuestClaimErrorKind.locked,
          retryAfterSeconds: (body['retry_after_seconds'] as num?)?.toInt(),
        );
      case 409:
        return const GuestClaimError(GuestClaimErrorKind.alreadySaved);
      case 403:
        return const GuestClaimError(GuestClaimErrorKind.notAllowed);
      default:
        return const GuestClaimError(GuestClaimErrorKind.other);
    }
  }

  @override
  String toString() => 'GuestClaimError($kind)';
}

class ApiService {
  /// The API origin this build talks to. Exposed so the launch-time update
  /// gate ([AppVersionService]) can reach `/api/app-config` without
  /// duplicating the `--dart-define=API_BASE_URL` default.
  static String get baseUrl => _base;

  static String? _token;

  static Future<void> _loadToken() async {
    if (_token != null) return;
    final prefs = await SharedPreferences.getInstance();
    _token = prefs.getString('user_token');
  }

  static Future<void> saveToken(String token) async {
    _token = token;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('user_token', token);
  }

  static Future<void> clearToken() async {
    _token = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('user_token');
  }

  static Future<bool> hasToken() async {
    await _loadToken();
    return _token != null && _token!.isNotEmpty;
  }

  static Map<String, String> get _headers {
    final h = {'Content-Type': 'application/json'};
    if (_token != null) h['Authorization'] = 'Bearer $_token';
    return h;
  }

  /// Cloudflare's answers for a tunnel that is gone or not answering. They come
  /// back as an HTML page, not as JSON from our API.
  static bool _tunnelDead(http.Response r) =>
      const {502, 503, 504, 521, 522, 523, 524, 530}.contains(r.statusCode);

  /// Send a request, and if its address turns out to be dead (a connection
  /// error, a timeout, or Cloudflare's own error page), look the address up
  /// again and send it once more on the new one. See [ApiEndpoint.recover].
  /// [call] receives the base address so a retry uses the new one.
  static Future<http.Response> _send(
    Future<http.Response> Function(String base) call,
  ) async {
    const limit = Duration(seconds: 20);
    final base = _base;

    try {
      final res = await call(base).timeout(limit);

      if (!_tunnelDead(res)) return res;
      if (await ApiEndpoint.recover(failed: base)) {
        return await call(_base).timeout(limit);
      }

      return res;
    } on SocketException {
      if (await ApiEndpoint.recover(failed: base)) {
        return await call(_base).timeout(limit);
      }
      rethrow;
    } on TimeoutException {
      if (await ApiEndpoint.recover(failed: base)) {
        return await call(_base).timeout(limit);
      }
      rethrow;
    } on http.ClientException {
      if (await ApiEndpoint.recover(failed: base)) {
        return await call(_base).timeout(limit);
      }
      rethrow;
    }
  }

  static Future<Map<String, dynamic>> _post(String path, Map body) async {
    await _loadToken();
    final res = await _send(
      (base) => http.post(
        Uri.parse('$base$path'),
        headers: _headers,
        body: jsonEncode(body),
      ),
    );
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) {
      throw Exception(data['error'] ?? 'HTTP ${res.statusCode}');
    }
    return data;
  }

  static Future<dynamic> _get(String path) async {
    await _loadToken();
    final res = await _send(
      (base) => http.get(Uri.parse('$base$path'), headers: _headers),
    );
    if (res.statusCode >= 400) {
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      throw Exception(data['error'] ?? 'HTTP ${res.statusCode}');
    }
    return jsonDecode(res.body);
  }

  // ── Auth ─────────────────────────────────────────────────────────────────

  static Future<ApiUser> login(String email, String password) async {
    final data = await _post('/api/auth/login', {'email': email, 'password': password});
    await saveToken(data['access_token'] as String);
    return ApiUser.fromJson(data['user'] as Map<String, dynamic>);
  }

  static Future<ApiUser> register(String name, String email, String? phone, String password) async {
    final body = <String, dynamic>{'name': name, 'email': email, 'password': password};
    if (phone != null && phone.isNotEmpty) body['phone'] = phone;
    final data = await _post('/api/auth/register', body);
    await saveToken(data['access_token'] as String);
    return ApiUser.fromJson(data['user'] as Map<String, dynamic>);
  }

  // ── User ─────────────────────────────────────────────────────────────────

  static Future<ApiUser> getMe() async {
    final data = await _get('/api/users/me') as Map<String, dynamic>;
    return ApiUser.fromJson(data);
  }

  static Future<List<ApiDeposit>> getMyDeposits() async {
    final list = await _get('/api/users/me/deposits') as List;
    return list.map((e) => ApiDeposit.fromJson(e as Map<String, dynamic>)).toList();
  }

  static Future<List<ApiTransaction>> getMyTransactions() async {
    final list = await _get('/api/users/me/transactions') as List;
    return list.map((e) => ApiTransaction.fromJson(e as Map<String, dynamic>)).toList();
  }

  // ── Kiosks ────────────────────────────────────────────────────────────────

  static Future<List<ApiKiosk>> getKiosks() async {
    final list = await _get('/api/kiosk/list') as List;
    return list.map((e) => ApiKiosk.fromJson(e as Map<String, dynamic>)).toList();
  }

  /// Live state of a kiosk's four charging ports.
  ///
  /// This is the "is it worth walking over" answer — arguably more useful on
  /// the phone than on the kiosk itself, where you can just look at the machine
  /// (docs/planning/02-design-mandate.md §4.7.5).
  static Future<List<ApiPortStatus>> getKioskPorts(int kioskId) async {
    final list = await _get('/api/kiosk/$kioskId/ports') as List;
    return list
        .map((e) => ApiPortStatus.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// Credit tiers and minutes-per-credit. Public endpoint, no token needed.
  static Future<ApiTariff> getTariff() async {
    final data = await _get('/api/kiosk/tariff') as Map<String, dynamic>;
    return ApiTariff.fromJson(data);
  }

  // ── QR Link ──────────────────────────────────────────────────────────────

  /// Attach this account to the kiosk the scanned code belongs to.
  ///
  /// `kioskId` is an int on purpose: it used to be a string parsed here with
  /// `?? 1`, so an unreadable QR silently asked to link to kiosk 1.
  static Future<Map<String, dynamic>> linkKiosk(String sessionToken, int kioskId) async {
    return await _post('/api/kiosk/qr-link', {
      'session_token': sessionToken,
      'kiosk_id': kioskId,
    });
  }

  // ── Guest accounts (prompt 19, 2026-10-03) ───────────────────────────────

  /// Move a kiosk guest account's credits into this account, for good.
  ///
  /// A guest account is ONE person's temporary account made at the kiosk
  /// (a 5-digit guest number + 6-digit PIN) - never a shared pool. The server
  /// moves the whole balance and closes the guest account in one step, so a
  /// second try (or a second phone) cannot claim it again. Throws a
  /// [GuestClaimError] whose [GuestClaimError.kind] the screen designs for.
  static Future<GuestClaim> claimGuest(String guestNumber, String pin) async {
    await _loadToken();
    final res = await _send(
      (base) => http.post(
        Uri.parse('$base/api/guest/claim'),
        headers: _headers,
        body: jsonEncode({'guest_number': guestNumber, 'pin': pin}),
      ),
    );
    Map<String, dynamic> data;
    try {
      data = jsonDecode(res.body) as Map<String, dynamic>;
    } catch (_) {
      data = {};
    }
    if (res.statusCode == 200) return GuestClaim.fromJson(data);
    throw GuestClaimError.fromResponse(res.statusCode, data);
  }

  // ── Charging ──────────────────────────────────────────────────────────────

  static Future<void> stopCharging(int sessionId) async {
    await _post('/api/charging/stop/$sessionId', {});
  }

  /// This account's sessions that are charging right now. The server scopes it
  /// to the signed-in person, and /stop refuses anyone else's session.
  static Future<List<ApiChargingSession>> getMyActiveCharging() async {
    final list = await _get('/api/charging/active') as List;
    return list
        .map((e) => ApiChargingSession.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  // ── Avatar ────────────────────────────────────────────────────────────────

  static Future<String> uploadAvatar(File imageFile) async {
    await _loadToken();
    final req = http.MultipartRequest(
      'POST',
      Uri.parse('$_base/api/users/me/avatar'),
    );
    if (_token != null) req.headers['Authorization'] = 'Bearer $_token';
    req.files.add(await http.MultipartFile.fromPath('file', imageFile.path));
    final streamed = await req.send();
    final body = await streamed.stream.bytesToString();
    if (streamed.statusCode >= 400) {
      final data = jsonDecode(body) as Map<String, dynamic>;
      throw Exception(data['error'] ?? 'HTTP ${streamed.statusCode}');
    }
    final data = jsonDecode(body) as Map<String, dynamic>;
    return data['profile_picture_url'] as String;
  }
}
