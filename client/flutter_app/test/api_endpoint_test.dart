import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:ecocharge/services/api_endpoint.dart';

const _gist = 'https://gist.githubusercontent.com/owner/abc/raw/endpoint.json';
const _old = 'https://essence-choose-figures-bailey.trycloudflare.com';
const _fresh = 'https://brand-new-tunnel-today.trycloudflare.com';
const _stale = 'https://dead-tunnel-from-last-week.trycloudflare.com';

/// A fake network: [gistBody] answers the gist (null = unreachable) and only
/// the hosts in [alive] answer /health.
http.Client _net({String? gistBody, int gistStatus = 200, Set<String> alive = const {}}) {
  return MockClient((req) async {
    if (req.url.host == 'gist.githubusercontent.com') {
      if (gistBody == null) throw Exception('offline');
      return http.Response(gistBody, gistStatus);
    }
    if (req.url.path == '/health' && alive.contains('https://${req.url.host}')) {
      return http.Response('{"status":"ok"}', 200);
    }
    return http.Response('', 530);
  });
}

Future<SharedPreferences> _prefs([Map<String, Object> seed = const {}]) async {
  SharedPreferences.setMockInitialValues(seed);

  return SharedPreferences.getInstance();
}

void main() {
  setUp(ApiEndpoint.reset);

  group('normalize - the only gate between a text file and the login token', () {
    test('accepts https on a tunnel host and strips any path', () {
      expect(ApiEndpoint.normalize('https://a-b-c.trycloudflare.com/'), 'https://a-b-c.trycloudflare.com');
      expect(ApiEndpoint.normalize(' https://A-B.trycloudflare.com/api '), 'https://a-b.trycloudflare.com');
    });

    test('refuses plain http, other hosts, ports, userinfo and junk', () {
      expect(ApiEndpoint.normalize('http://a.trycloudflare.com'), isNull);
      expect(ApiEndpoint.normalize('https://evil.example.com'), isNull);
      // A lookalike that merely CONTAINS the allowed name.
      expect(ApiEndpoint.normalize('https://trycloudflare.com.evil.io'), isNull);
      expect(ApiEndpoint.normalize('https://nottrycloudflare.com'), isNull);
      expect(ApiEndpoint.normalize('https://a.trycloudflare.com:8443'), isNull);
      expect(ApiEndpoint.normalize('https://user:pw@a.trycloudflare.com'), isNull);
      expect(ApiEndpoint.normalize(''), isNull);
      expect(ApiEndpoint.normalize(null), isNull);
    });
  });

  group('parseGist', () {
    test('reads {"api": ...}', () {
      expect(ApiEndpoint.parseGist('{"api":"$_fresh"}'), _fresh);
    });

    test('ignores anything that is not a usable address', () {
      expect(ApiEndpoint.parseGist('not json'), isNull);
      expect(ApiEndpoint.parseGist('[]'), isNull);
      expect(ApiEndpoint.parseGist('{"api": 5}'), isNull);
      expect(ApiEndpoint.parseGist('{"api":"https://evil.example.com"}'), isNull);
      expect(ApiEndpoint.parseGist('{}'), isNull);
    });
  });

  group('recover - an open app whose address died', () {
    test('moves to the new address and says so', () async {
      final prefs = await _prefs({});

      // The app launched on the old address; the gist now names a fresh one.
      await ApiEndpoint.resolve(client: _net(gistBody: '{"api":"$_old"}', alive: {_old}), prefs: prefs, gist: _gist);
      expect(ApiEndpoint.current, _old);

      final moved = await ApiEndpoint.recover(
        failed: _old,
        client: _net(gistBody: '{"api":"$_fresh"}', alive: {_fresh}),
        prefs: prefs,
        gist: _gist,
      );

      expect(moved, isTrue);
      expect(ApiEndpoint.current, _fresh);
    });

    test('says false when the address did not move (the server is just down)', () async {
      final prefs = await _prefs({});

      await ApiEndpoint.resolve(client: _net(gistBody: '{"api":"$_old"}', alive: {_old}), prefs: prefs, gist: _gist);
      final moved = await ApiEndpoint.recover(
        failed: _old,
        client: _net(gistBody: '{"api":"$_old"}'),
        prefs: prefs,
        gist: _gist,
      );

      expect(moved, isFalse);
    });

    test('does not look up again within 10 seconds', () async {
      final prefs = await _prefs({});
      final t0 = DateTime(2026, 10, 14, 12);

      await ApiEndpoint.resolve(client: _net(gistBody: '{"api":"$_old"}', alive: {_old}), prefs: prefs, gist: _gist);
      await ApiEndpoint.recover(failed: _old, client: _net(gistBody: '{"api":"$_old"}'), prefs: prefs, gist: _gist, now: t0);
      // 5 s later the gist has changed, but the throttle holds.
      final early = await ApiEndpoint.recover(
        failed: _old,
        client: _net(gistBody: '{"api":"$_fresh"}', alive: {_fresh}),
        prefs: prefs,
        gist: _gist,
        now: t0.add(const Duration(seconds: 5)),
      );

      expect(early, isFalse);
      expect(ApiEndpoint.current, _old);
      // After the window it does.
      final later = await ApiEndpoint.recover(
        failed: _old,
        client: _net(gistBody: '{"api":"$_fresh"}', alive: {_fresh}),
        prefs: prefs,
        gist: _gist,
        now: t0.add(const Duration(seconds: 11)),
      );

      expect(later, isTrue);
    });

    test('a request that fails after another already moved us on just retries', () async {
      final prefs = await _prefs({});

      await ApiEndpoint.resolve(client: _net(gistBody: '{"api":"$_fresh"}', alive: {_fresh}), prefs: prefs, gist: _gist);
      expect(ApiEndpoint.current, _fresh);
      // `_old` is what the slow request used; the app is already on `_fresh`.
      expect(await ApiEndpoint.recover(failed: _old), isTrue);
    });

    test('concurrent failures share one lookup', () async {
      final prefs = await _prefs({});
      var gistReads = 0;
      final net = MockClient((req) async {
        if (req.url.host == 'gist.githubusercontent.com') {
          gistReads++;

          return http.Response('{"api":"$_fresh"}', 200);
        }

        return req.url.host == Uri.parse(_fresh).host
            ? http.Response('{"status":"ok"}', 200)
            : http.Response('', 530);
      });

      await ApiEndpoint.resolve(client: _net(gistBody: '{"api":"$_old"}', alive: {_old}), prefs: prefs, gist: _gist);
      final results = await Future.wait([
        for (var i = 0; i < 4; i++) ApiEndpoint.recover(failed: _old, client: net, prefs: prefs, gist: _gist),
      ]);

      expect(results, everyElement(isTrue));
      expect(gistReads, 1);
    });
  });

  group('resolve', () {
    test('uses the gist when its address answers, and remembers it', () async {
      final prefs = await _prefs();
      await ApiEndpoint.resolve(
        client: _net(gistBody: '{"api":"$_fresh"}', alive: {_fresh, _old}),
        prefs: prefs,
        gist: _gist,
      );
      expect(ApiEndpoint.current, _fresh);
      expect(ApiEndpoint.source, 'gist');
      expect(prefs.getString('api_endpoint_last_good'), _fresh);
    });

    test('a gist left on a dead tunnel does not break the app', () async {
      final prefs = await _prefs({'api_endpoint_last_good': _old});
      await ApiEndpoint.resolve(
        client: _net(gistBody: '{"api":"$_stale"}', alive: {_old}),
        prefs: prefs,
        gist: _gist,
      );
      expect(ApiEndpoint.current, _old);
      expect(ApiEndpoint.source, 'remembered');
    });

    test('an unreachable gist falls back to the remembered address', () async {
      final prefs = await _prefs({'api_endpoint_last_good': _fresh});
      await ApiEndpoint.resolve(client: _net(alive: {_fresh}), prefs: prefs, gist: _gist);
      expect(ApiEndpoint.current, _fresh);
      expect(ApiEndpoint.source, 'remembered');
    });

    test('with nothing remembered and no gist it uses the built-in address', () async {
      final prefs = await _prefs();
      await ApiEndpoint.resolve(client: _net(alive: {_old}), prefs: prefs, gist: '');
      expect(ApiEndpoint.current, _old);
      expect(ApiEndpoint.source, 'built-in');
    });

    test('a gist pointing outside the allowed hosts is never contacted', () async {
      final prefs = await _prefs();
      final hit = <String>[];
      final client = MockClient((req) async {
        hit.add(req.url.host);
        if (req.url.host == 'gist.githubusercontent.com') {
          return http.Response('{"api":"https://evil.example.com"}', 200);
        }

        return http.Response('{}', req.url.host.endsWith('trycloudflare.com') ? 200 : 500);
      });
      await ApiEndpoint.resolve(client: client, prefs: prefs, gist: _gist);
      expect(hit, isNot(contains('evil.example.com')));
      expect(ApiEndpoint.current, _old);
    });

    test('when nothing answers it keeps the remembered address, not the built-in', () async {
      final prefs = await _prefs({'api_endpoint_last_good': _fresh});
      await ApiEndpoint.resolve(client: _net(), prefs: prefs, gist: '');
      expect(ApiEndpoint.current, _fresh);
      expect(ApiEndpoint.source, 'unverified');
      // ...and an address that never answered is not remembered as good.
      expect(prefs.getString('api_endpoint_last_good'), _fresh);
    });

    test('a gist error status is ignored', () async {
      final prefs = await _prefs();
      await ApiEndpoint.resolve(
        client: _net(gistBody: '{"api":"$_fresh"}', gistStatus: 404, alive: {_fresh, _old}),
        prefs: prefs,
        gist: _gist,
      );
      expect(ApiEndpoint.current, _old);
    });
  });
}
