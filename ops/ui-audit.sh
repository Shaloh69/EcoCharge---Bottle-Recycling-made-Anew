#!/usr/bin/env bash
# UI audit - the OBJECTIVE half of "is the UI themed properly and on-brand?".
#
# Written 2026-09-19 for the UI overhaul (docs/planning/16-ui-overhaul-brief.md).
# It answers questions that can be settled by counting, so they stop being
# arguments: does a component take its colour from the token layer or from a
# literal? does the phone launcher say EcoCharge? can a user switch theme?
#
#   bash ops/ui-audit.sh            # print the table, always exit 0
#   bash ops/ui-audit.sh --strict   # exit 1 if any row misses its target
#
# It cannot judge taste. "Bland" is settled by the mandate's screenshot loop
# (02-design-mandate.md section 0), not by this. What it CAN do is stop a
# screenshot from passing while the code underneath is still hard-coded to one
# theme, which is how EngiRent shipped white cards on a dark page.
#
# Only counts what is in app/, components/ and lib/ source - never node_modules,
# .next or build output. Token files (CSS, mantineTheme.ts, app_theme.dart) are
# deliberately outside the scanned set: literals are SUPPOSED to live there.

cd "$(dirname "$0")/.." || exit 2
C=client
strict=0
[ "${1:-}" = "--strict" ] && strict=1
fail=0

# zero LABEL VALUE NOTE   - target is 0 (something bad we want gone)
zero() {
  local s="OK  "
  [ "$2" -ne 0 ] && { s="MISS"; fail=1; }
  printf "  %s  %-58s %6s   target 0   %s\n" "$s" "$1" "$2" "${3:-}"
}
# present LABEL VALUE NOTE - target is >= 1 (something we want to exist)
present() {
  local s="OK  "
  [ "$2" -lt 1 ] && { s="MISS"; fail=1; }
  printf "  %s  %-58s %6s   target >=1  %s\n" "$s" "$1" "$2" "${3:-}"
}

# count of grep -o matches, 0 if a directory is absent
cnt() { # ERE dir... ; remaining args are directories
  local re="$1"; shift
  local n=0 d c
  for d in "$@"; do
    [ -d "$d" ] || continue
    c=$(grep -rEoi --include=*.tsx --include=*.ts --include=*.css --include=*.dart "$re" "$d" 2>/dev/null | wc -l)
    n=$((n + c))
  done
  echo "$n"
}
# same but restricted to one file extension
cnt_ext() { # ERE ext dir...
  local re="$1" ext="$2"; shift 2
  local n=0 d c
  for d in "$@"; do
    [ -d "$d" ] || continue
    c=$(grep -rEo --include="*.$ext" "$re" "$d" 2>/dev/null | wc -l)
    n=$((n + c))
  done
  echo "$n"
}

LIT='#[0-9a-fA-F]{6}\b|rgba?\('
TW='\b(bg|text|border|from|to|via|ring|fill|stroke)-(white|black|gray|slate|neutral|zinc|stone|red|blue|green|yellow|orange|amber|emerald|lime|teal)(-[0-9]+)?\b'

echo "EcoCharge UI audit  ($(date +%Y-%m-%d))"
echo
echo "1. Colour comes from the token layer, not from literals in components"
zero "kiosk_web   hex/rgb literals in app+components (.tsx)" "$(cnt_ext "$LIT" tsx $C/kiosk_web/app $C/kiosk_web/components)"
zero "kiosk_web   Tailwind default-palette classes"          "$(cnt_ext "$TW"  tsx $C/kiosk_web/app $C/kiosk_web/components)"
zero "web_console hex/rgb literals in app+components (.tsx)" "$(cnt_ext "$LIT" tsx $C/web_console/app $C/web_console/components)"
zero "web         hex/rgb literals in app+components (.tsx)" "$(cnt_ext "$LIT" tsx $C/web/app $C/web/components)"
zero "web         Tailwind default-palette classes"          "$(cnt_ext "$TW"  tsx $C/web/app $C/web/components)"
# Named Colors.* and Color(0x..) outside the theme file. Transparent is legitimate.
fl=0
if [ -d $C/flutter_app/lib ]; then
  fl=$(grep -rEo --include=*.dart 'Colors\.(white|black|grey|red|green|blue|orange|amber|yellow|teal|purple)|Color\(0x[0-9A-Fa-f]+\)' $C/flutter_app/lib 2>/dev/null | grep -v '^client/flutter_app/lib/theme/' | wc -l)
fi
zero "flutter_app hard-coded Colors.* / Color(0x..) outside lib/theme" "$fl" "breaks dark mode"

echo
echo "2. The mandate's authored palettes (02-design-mandate.md section 2) exist in code"
hexin() { # HEX dir...  (case-insensitive; also matches Flutter 0xFFRRGGBB)
  local h="${1#\#}"; shift
  local n=0 d c
  for d in "$@"; do
    [ -d "$d" ] || continue
    c=$(grep -rEil --include=*.tsx --include=*.ts --include=*.css --include=*.dart "(#|0xFF)$h" "$d" 2>/dev/null | wc -l)
    n=$((n + c))
  done
  echo "$n"
}
CONSOLE="$C/web_console/app $C/web_console/lib $C/web_console/components $C/web_console/styles $C/web_console/config"
WEB="$C/web/app $C/web/lib $C/web/components $C/web/styles $C/web/config"
FLUT="$C/flutter_app/lib"
for p in "dark app bg:0A0F0D" "LIGHT app bg:F4FAF6" "dark panel:111816" "LIGHT soft surface:EAF7EF" "LIGHT border:D7E9DE"; do
  present "console  ${p%%:*} #${p#*:}" "$(hexin "${p#*:}" $CONSOLE)"
done
for p in "LIGHT bg:F7FBF8" "dark bg:08150F" "dark surface:102A1E" "dark soft surface:173A29" "LIGHT border:D2E8D8"; do
  present "web      ${p%%:*} #${p#*:}" "$(hexin "${p#*:}" $WEB)"
  present "flutter  ${p%%:*} #${p#*:}" "$(hexin "${p#*:}" $FLUT)"
done

echo
echo "3. A user can actually switch theme (mandate: light is real, not a stub)"
sw() {
  local n=0 d c
  for d in "$@"; do
    [ -d "$d" ] || continue
    c=$(grep -rEl --include=*.tsx --include=*.ts --include=*.dart 'useMantineColorScheme|setColorScheme|toggleColorScheme|next-themes|ThemeToggle|setTheme|setThemeMode|themeNotifier|ThemeMode[.](light|dark)' "$d" 2>/dev/null | wc -l)
    n=$((n + c))
  done
  echo "$n"
}
present "web_console has a theme switcher" "$(sw $C/web_console/app $C/web_console/components $C/web_console/lib)"
present "web         has a theme switcher" "$(sw $C/web/app $C/web/components $C/web/lib)"
present "flutter_app has an in-app theme choice" "$(sw $C/flutter_app/lib)"
darkweb=0
[ -f $C/web/app/globals.css ] && darkweb=$(grep -Ec 'prefers-color-scheme|\.dark|data-theme' $C/web/app/globals.css)
present "web         globals.css handles a dark scheme" "$darkweb" "mandate section 2: Website ships light AND dark"

echo
echo "4. The mobile app is called EcoCharge everywhere a person can see it"
F=$C/flutter_app
ident=0
for f in $F/android/app/src/main/AndroidManifest.xml $F/web/manifest.json $F/web/index.html $F/ios/Runner/Info.plist; do
  [ -f "$f" ] || continue
  c=$(grep -Eic 'android:label="[^"]*flutter[_ ]app|"(name|short_name)" *: *"flutter_app|<title>flutter_app|<string>(flutter_app|Flutter App)</string>' "$f")
  ident=$((ident + c))
done
zero "user-visible fields still reading flutter_app / Flutter App" "$ident" "launcher label, web manifest, iOS name"
appid=0; grep -q 'com\.example\.' $F/android/app/build.gradle.kts 2>/dev/null && appid=1
zero "Android applicationId is still com.example.*" "$appid" "renaming it = new app on the phone; see brief"
# Only a build that never selects the release key counts. The debug config
# also appears as the fallback for a checkout without key.properties, which is
# correct and is not a debug-signed release.
sign=0
if grep -q 'signingConfigs.getByName("debug")' $F/android/app/build.gradle.kts 2>/dev/null \
   && ! grep -q 'signingConfigs.getByName("release")' $F/android/app/build.gradle.kts 2>/dev/null; then
  sign=1
fi
zero "release build is signed with the DEBUG key" "$sign" "lose/replace that key = no in-place updates"
stock=0
SDK="${FLUTTER_ROOT:-/d/Projects-Shem/Flutter/flutter}"
S="$SDK/packages/flutter_tools/templates/app/android.tmpl/app/src/main/res/mipmap-hdpi/ic_launcher.png"
if [ -f "$S" ] && [ -f $F/android/app/src/main/res/mipmap-hdpi/ic_launcher.png ]; then
  cmp -s "$S" $F/android/app/src/main/res/mipmap-hdpi/ic_launcher.png && stock=1
fi
zero "launcher icon is byte-identical to Flutter's stock icon" "$stock" "0 also if SDK not found - check FLUTTER_ROOT"

echo
echo "5. The animation stack the mandate calls for has something to play"
af=0; [ -d $F/assets ] && af=$(find $F/assets -type f 2>/dev/null | wc -l)
present "flutter_app assets/ files (Lottie/Rive/mascot)" "$af" "lottie+rive+flutter_animate are in pubspec, nothing to play"

echo
if [ "$fail" -eq 0 ]; then echo "RESULT: every row meets its target."; else echo "RESULT: rows marked MISS are open. Counting cannot judge taste - screenshots (mandate section 0) still decide 'bland'."; fi
[ "$strict" -eq 1 ] && exit "$fail"
exit 0
