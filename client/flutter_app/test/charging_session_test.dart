import 'package:flutter_test/flutter_test.dart';
import 'package:ecocharge/services/api_service.dart';

void main() {
  final json = {
    'id': 42,
    'user_id': 7,
    'kiosk_id': 1,
    'port_number': 3,
    'credits_used': 2,
    'duration_seconds': 600,
    'started_at': '2026-09-24T10:00:00.000Z',
    'ended_at': null,
    'status': 'active',
  };

  test('parses the server shape (sessionToJson)', () {
    final s = ApiChargingSession.fromJson(json);
    expect(s.id, 42);
    expect(s.kioskId, 1);
    expect(s.portNumber, 3);
    expect(s.durationSeconds, 600);
  });

  test('remaining time counts down from start + duration', () {
    final s = ApiChargingSession.fromJson(json);
    final at = s.startedAt.add(const Duration(seconds: 450));
    expect(s.remainingSeconds(at), 150);
  });

  test('remaining time never goes negative', () {
    final s = ApiChargingSession.fromJson(json);
    final late = s.startedAt.add(const Duration(hours: 1));
    expect(s.remainingSeconds(late), 0);
  });
}
