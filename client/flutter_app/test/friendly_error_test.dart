import 'package:flutter_test/flutter_test.dart';
import 'package:ecocharge/services/friendly_error.dart';

void main() {
  const fallback = 'FALLBACK';

  test('a zod issue list never reaches the screen', () {
    final e = Exception(
      '[\n  {\n    "validation": "email",\n    "code": "invalid_string"\n  }\n]',
    );
    expect(friendlyError(e, fallback: fallback), fallback);
  });

  test('a dead tunnel reads as a connection problem', () {
    final e = Exception(
      "ClientException with SocketFailed host lookup: 'x.trycloudflare.com'",
    );
    expect(friendlyError(e, fallback: fallback), contains("can't reach"));
  });

  test('known server messages become sentences', () {
    expect(
      friendlyError(Exception('invalid credentials'), fallback: fallback),
      "That email and password don't match. Try again.",
    );
    expect(
      friendlyError(Exception('email already registered'), fallback: fallback),
      contains('Sign in instead'),
    );
  });

  test('a bare status code falls back', () {
    expect(friendlyError(Exception('HTTP 500'), fallback: fallback), fallback);
  });

  test('a short plain message is kept', () {
    expect(
      friendlyError(Exception('Kiosk session expired'), fallback: fallback),
      'Kiosk session expired',
    );
  });
}
