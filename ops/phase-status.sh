#!/usr/bin/env bash
# Derive the phase standings from docs/planning/08-master-checklist.md.
#
# Why this is a script and not a remembered table: the standings must be
# RE-DERIVED at the end of every session, never recalled. A remembered count
# is stale the moment anything is checked off, and this project has already
# been bitten by a status claim that outranked reality for 15 days
# (05-feature-build-checklist.md vs 08-master-checklist.md).
#
# Usage:  bash ops/phase-status.sh
# Run from the repo root.

set -euo pipefail

CHECKLIST="docs/planning/08-master-checklist.md"

if [ ! -f "$CHECKLIST" ]; then
  echo "ERROR: $CHECKLIST not found — run from the repo root." >&2
  exit 1
fi

echo "EcoCharge phase standings — derived $(date +%Y-%m-%d) from $CHECKLIST"
echo

awk '
  /^## Phase /{
    if (prev != "") emit()
    split($0, a, "—")
    prev = a[1]
    sub(/^## /, "", prev)
    gsub(/[ \t]+$/, "", prev)
    d = 0; p = 0; t = 0; b = 0
    next
  }
  /^- \[x\]/ { d++ }
  /^- \[~\]/ { p++ }
  /^- \[ \]/ { t++ }
  /^- \[!\]/ { b++ }
  END { if (prev != "") emit() }

  function emit(  total) {
    total = d + p + t + b
    printf "  %-10s  done %-4d in-progress %-4d to-do %-4d BLOCKED %-3d   (%d total)\n", prev, d, p, t, b, total
    gd += d; gp += p; gt += t; gb += b
  }
' "$CHECKLIST"

echo
awk '
  /^- \[x\]/ { d++ } /^- \[~\]/ { p++ } /^- \[ \]/ { t++ } /^- \[!\]/ { b++ }
  END {
    total = d + p + t + b
    printf "  TOTAL       done %-4d in-progress %-4d to-do %-4d BLOCKED %-3d   (%d items)\n", d, p, t, b, total
    if (total > 0) printf "  %.0f%% done by item count.\n", (d * 100.0) / total
  }
' "$CHECKLIST"

echo
echo "  Key: [x] done+verified · [~] in progress / unverified · [ ] not started · [!] blocked on a decision or hardware"
echo "  BLOCKED items are the ones worth reading — they need a person, not more work."
