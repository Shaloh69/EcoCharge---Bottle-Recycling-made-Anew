# Where these reference images come from

- `flutter-auth/`, `flutter-fintech/`, `flutter-fitness/`, `flutter-travel/`,
  `flutter-dashboard/` → `repo-screenshots/*.png` are the screenshots committed in
  `github.com/danilo62x/flutter-<kit>` (`screenshots/` folder, `main`, pushed
  2026-07-08). MIT License, © 2026 Danilo Quinelato. Files 1–8 are the light
  screens, 9–16 the same screens in dark (dashboard: 1–9 / 10–18).
- `flutter-gallery/` — Playwright captures of the Flutter Gallery preview build at
  `flutter-web-demo.firebaseapp.com` (Google, BSD-3-Clause), 412×915, 2026-09-24.
- `make_side_by_side.py` builds `../<screen>/side-by-side.png` from these and our
  captures. Pairing and findings: `docs/design-reference/REFERENCES.md`,
  "App reference rerun, with published template images".
