/// One sentence a person can act on, for any failed API call.
///
/// Two things used to reach the screen verbatim: the API's zod issue list (a
/// JSON array) when a request fails validation, and the raw `ClientException
/// ... host lookup` text when the tunnel is down. Neither belongs in front of
/// someone at a kiosk (brief B7: one warm sentence).
String friendlyError(Object error, {required String fallback}) {
  final text = error.toString().replaceFirst('Exception: ', '').trim();
  final lower = text.toLowerCase();

  const known = {
    'invalid credentials': "That email and password don't match. Try again.",
    'email already registered':
        'That email already has an account. Sign in instead.',
  };
  if (known.containsKey(lower)) return known[lower]!;

  const offline = [
    'clientexception',
    'socketexception',
    'host lookup',
    'failed to fetch',
    'timeoutexception',
    'connection refused',
    'connection closed',
  ];
  if (offline.any(lower.contains)) {
    return "We can't reach EcoCharge right now. Check your connection and "
        'try again.';
  }

  final technical =
      text.isEmpty ||
      text.startsWith('[') ||
      text.startsWith('{') ||
      RegExp(r'^HTTP \d{3}$').hasMatch(text) ||
      text.length > 140;

  return technical ? fallback : text;
}
