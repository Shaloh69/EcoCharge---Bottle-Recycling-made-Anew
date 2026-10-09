import 'package:flutter_test/flutter_test.dart';
import 'package:ecocharge/services/api_service.dart';

/// Prompt 19: saving a kiosk guest account from the app.
void main() {
  group('GuestClaimError.fromResponse', () {
    test("reads the server's own no_match as a mismatch", () {
      final e = GuestClaimError.fromResponse(401, {'error': 'no_match'});
      expect(e.kind, GuestClaimErrorKind.noMatch);
    });

    test('never reads an expired phone sign-in as a mismatch', () {
      // A 401 from requireAuth ("invalid token") is about THIS phone, not the
      // guest number - telling the person their PIN is wrong would be a lie.
      final e = GuestClaimError.fromResponse(401, {'error': 'invalid token'});
      expect(e.kind, GuestClaimErrorKind.other);
    });

    test('carries the lock time', () {
      final e = GuestClaimError.fromResponse(
        429,
        {'error': 'too_many_tries', 'retry_after_seconds': 840},
      );
      expect(e.kind, GuestClaimErrorKind.locked);
      expect(e.retryAfterSeconds, 840);
    });

    test('maps an already-saved account and a guest-to-guest attempt', () {
      expect(
        GuestClaimError.fromResponse(409, {}).kind,
        GuestClaimErrorKind.alreadySaved,
      );
      expect(
        GuestClaimError.fromResponse(403, {}).kind,
        GuestClaimErrorKind.notAllowed,
      );
      expect(
        GuestClaimError.fromResponse(500, {}).kind,
        GuestClaimErrorKind.other,
      );
    });
  });

  group('GuestClaim.fromJson', () {
    test('keeps half points', () {
      final c = GuestClaim.fromJson(
        {'moved': 3.5, 'new_balance': 6, 'guest_number': '48213'},
      );
      expect(c.moved, 3.5);
      expect(c.newBalance, 6.0);
      expect(c.guestNumber, '48213');
    });
  });

  group('ApiTransaction.label', () {
    ApiTransaction tx(String type, String? ref) => ApiTransaction.fromJson({
          'id': 1,
          'type': type,
          'amount': 2,
          'balance_after': 2,
          'timestamp': '2026-10-03T00:00:00Z',
          'ref_type': ref,
        });

    test('names a saved guest account', () {
      expect(tx('EARN', 'guest_claim').label, 'Saved from a guest account');
    });

    test('names the everyday rows in words, not ledger codes', () {
      expect(tx('EARN', 'bottle_deposit').label, 'Bottle recycled');
      expect(tx('SPEND', 'charging_session').label, 'Charging');
      expect(tx('EARN', null).label, 'Credits added');
      expect(tx('SPEND', null).label, 'Credits used');
    });
  });
}
