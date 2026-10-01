import 'package:flutter_test/flutter_test.dart';
import 'package:ecocharge/services/api_service.dart';
import 'package:ecocharge/services/credit_format.dart';

// Thesis Table 2.3 (2026-10-01): a 190 mL bottle earns HALF a point. Until
// 1.4.1 the app read every credit with toInt(), so it showed as 0.
void main() {
  test('whole credits print without a decimal', () {
    expect(formatCredits(3), '3');
    expect(formatCredits(10.0), '10');
    expect(formatCredits(0), '0');
  });

  test('half credits keep their half', () {
    expect(formatCredits(0.5), '0.5');
    expect(formatCredits(2.5), '2.5');
  });

  test('display snaps to half steps', () {
    expect(formatCredits(2.74), '2.5');
    expect(formatCredits(2.76), '3');
  });

  test('a half-point balance and deposit survive parsing', () {
    final user = ApiUser.fromJson({
      'id': 1,
      'name': 'A',
      'email': 'a@b.c',
      'credit_balance': 0.5,
    });
    expect(user.creditBalance, 0.5);
    expect(user.balanceLabel, '0.5 min');
  });

  test('older whole-number payloads still parse', () {
    expect(readCredits(3), 3.0);
    expect(readCredits(null), 0.0);
  });
}
