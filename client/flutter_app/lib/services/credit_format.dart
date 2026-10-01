/// Credits are minutes of charging, in half steps since 2026-10-01: thesis
/// Table 2.3 pays a 190 mL bottle half a point. Until 1.4.1 every credit
/// field was read with `toInt()`, so that half point showed as 0 and a
/// balance of 2.5 as 2.
///
/// Whole numbers print without a decimal ("3"), halves with one ("2.5").
String formatCredits(num value) {
  final half = (value * 2).round() / 2;
  return half == half.truncateToDouble()
      ? half.toInt().toString()
      : half.toStringAsFixed(1);
}

/// Reads a credit field from JSON, whether the server sent 3 or 2.5.
double readCredits(Object? raw) => (raw as num?)?.toDouble() ?? 0;
