import 'dart:convert';

/// Reading the QR code shown on a kiosk screen.
///
/// Kept out of the scanner widget so it can be tested without a camera. This
/// is the one step of pairing where a wrong guess links someone to the wrong
/// kiosk, and since 2026-09-18 it has two formats to cope with.
///
/// The kiosk now shows an https URL:
///
///     https://<website>/pair?token=<64 hex>&kiosk=<id>
///
/// rather than a JSON object. The reason is the person who has NOT installed
/// the app yet: a phone camera opening that URL lands on the download page,
/// whereas a JSON blob shows as gibberish. Guest mode was removed in the same
/// change (user, 2026-09-18), so that page is now the only way in for a new
/// user, and the main QR has to work for them too.
///
/// JSON is still accepted: a kiosk whose API cannot build a URL (neither
/// WEBSITE_URL nor APP_DOWNLOAD_URL set) falls back to it, and a kiosk running
/// an older build may still be on screen.
class KioskQr {
  const KioskQr({required this.sessionToken, required this.kioskId});

  /// The one-time pairing code, minted by the API for this screen.
  final String sessionToken;

  /// Which kiosk the code belongs to.
  ///
  /// Never guessed. The old parser defaulted a missing id to kiosk 1, which is
  /// the mistake this project keeps paying for - an absent value that reads
  /// exactly like a measured one. A code whose kiosk cannot be read is
  /// rejected here instead, so the person sees "not an EcoCharge code" rather
  /// than a confusing refusal from a kiosk they are not standing at.
  final int kioskId;
}

/// Returns null for anything that is not a usable EcoCharge pairing code -
/// a shop's QR, a URL with no token, a truncated scan.
KioskQr? parseKioskQr(String raw) {
  final text = raw.trim();

  if (text.isEmpty) return null;

  final lower = text.toLowerCase();

  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    return _fromUrl(text);
  }

  return _fromJson(text);
}

KioskQr? _fromUrl(String text) {
  final uri = Uri.tryParse(text);

  if (uri == null) return null;

  final q = uri.queryParameters;

  return _build(q['token'] ?? q['session_token'], q['kiosk'] ?? q['kiosk_id']);
}

KioskQr? _fromJson(String text) {
  try {
    final decoded = jsonDecode(text);

    if (decoded is! Map) return null;

    final token = decoded['sessionToken'] ?? decoded['session_token'];
    final kiosk = decoded['kioskId'] ?? decoded['kiosk_id'];

    return _build(token?.toString(), kiosk?.toString());
  } on FormatException {
    return null;
  }
}

KioskQr? _build(String? token, String? kiosk) {
  final trimmed = token?.trim() ?? '';
  final id = int.tryParse(kiosk?.trim() ?? '');

  if (trimmed.isEmpty || id == null || id <= 0) return null;

  return KioskQr(sessionToken: trimmed, kioskId: id);
}
