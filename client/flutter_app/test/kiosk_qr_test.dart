import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/services/kiosk_qr.dart';

/// The first automated test in this Flutter app.
///
/// It covers the QR parser specifically because that is where a silent wrong
/// answer is possible: every other failure in the pairing flow surfaces as an
/// error from the API, but a parser that invents a kiosk id links a person to
/// a machine they are not standing in front of.
void main() {
  const token = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

  group('URL format (what the kiosk shows since 2026-09-18)', () {
    test('reads the token and kiosk out of the pairing URL', () {
      final qr = parseKioskQr('https://eco.example.com/pair?token=$token&kiosk=3');

      expect(qr, isNotNull);
      expect(qr!.sessionToken, token);
      expect(qr.kioskId, 3);
    });

    test('ignores extra query parameters and surrounding whitespace', () {
      final qr = parseKioskQr('  https://eco.example.com/pair?kiosk=2&token=$token&utm=qr \n');

      expect(qr!.kioskId, 2);
      expect(qr.sessionToken, token);
    });

    test('accepts the snake_case spellings of both parameters', () {
      final qr = parseKioskQr('https://x.test/pair?session_token=$token&kiosk_id=7');

      expect(qr!.kioskId, 7);
      expect(qr.sessionToken, token);
    });

    test('rejects a pairing URL with no token rather than guessing', () {
      expect(parseKioskQr('https://eco.example.com/pair?kiosk=3'), isNull);
    });

    test('rejects a pairing URL with no kiosk rather than defaulting to 1', () {
      expect(parseKioskQr('https://eco.example.com/pair?token=$token'), isNull);
    });

    test('rejects a non-numeric or zero kiosk', () {
      expect(parseKioskQr('https://x.test/pair?token=$token&kiosk=abc'), isNull);
      expect(parseKioskQr('https://x.test/pair?token=$token&kiosk=0'), isNull);
    });
  });

  group('JSON format (older kiosks, and the no-website-URL fallback)', () {
    test('reads the camelCase payload the kiosk used before', () {
      final qr = parseKioskQr('{"sessionToken":"$token","kioskId":"4"}');

      expect(qr!.sessionToken, token);
      expect(qr.kioskId, 4);
    });

    test('accepts a numeric kioskId', () {
      expect(parseKioskQr('{"sessionToken":"$token","kioskId":5}')!.kioskId, 5);
    });

    test('rejects JSON with no kiosk id', () {
      expect(parseKioskQr('{"sessionToken":"$token"}'), isNull);
    });
  });

  group('anything else', () {
    test('rejects an unrelated QR code', () {
      expect(parseKioskQr('https://some-shop.example/menu'), isNull);
      expect(parseKioskQr('WIFI:S:cafe;T:WPA;P:hunter2;;'), isNull);
    });

    test('rejects a bare token - it carries no kiosk to link to', () {
      expect(parseKioskQr(token), isNull);
    });

    test('rejects empty and whitespace input', () {
      expect(parseKioskQr(''), isNull);
      expect(parseKioskQr('   '), isNull);
    });

    test('rejects truncated JSON instead of throwing', () {
      expect(parseKioskQr('{"sessionToken":"$token"'), isNull);
    });
  });
}
