# 15-claude-code-playbook.md — Practices, Gates, and Prompt Templates

Adapted from Anthropic's own Claude Code guidance
(`code.claude.com/docs/en/best-practices`) and from the equivalent playbook
built up on the sibling EngiRent project, to this project's specific
realities: mixed hardware + software, a self-hosted stack whose public URLs
rotate on every restart, decent test coverage on the Node API and almost
none on Flutter or the ESP firmware, and sessions that routinely span
infrastructure, firmware, and application code in the same sitting.

Every point below is grounded in something that actually happened in this
repo — not a hypothetical. That's deliberate: a rule justified by "this bit
us on `<date>`" is one you can judge the edges of; a rule stated as pure
policy isn't.

---

## 1. The loop: Explore → Plan → Implement → Verify

**Explore.** Read before writing. For a bug: the actual failing code, not
just the doc's analysis of it — `05-feature-build-checklist.md` outranking
`08-master-checklist.md` for 15 days happened because a doc's claim went
unchecked against the repo.

**Plan.** For anything touching more than one file or one surface (ESP
firmware + backend + client, say), state the plan before editing.

**Implement.** Small, verifiable commits — one logical change each.

**Verify.** This project has shipped silently-broken things behind a clean
build more than once: the web update-gate fail-open (a stale `.dart_tool`
plugin registrant ate the version-check exception silently), and five admin
console pages that could never show data because `Paginated<T>`'s keys were
all optional, so TypeScript never caught reads of a field that never
existed at runtime. **"Typecheck clean, tests green" is necessary and
nowhere near sufficient.** Open the thing. Screenshot it if it's a UI;
curl the actual endpoint if it's an API; watch the actual serial output if
it's firmware.

---

## 2. Verify the output, not the status — this project's sharpest lesson

**An exit code, a "completed" notification, or a green test is not proof.**
This has bitten the project from two completely different directions:

- **A brownout left the AI server's Scheduled Task reading `Running`, with
  four live `python` processes and a `restarts.log` that hadn't grown by a
  single line — while port 30012 was never bound and the service was
  effectively dead for six minutes.** The restart loop only catches a
  process that *exits*; a hang is invisible to it, and "the task says
  Running" was never evidence the service worked.
- **In this same project, a PlatformIO build failed *inside* a piped
  PowerShell command whose outer wrapper still reported exit 0** — the
  actual compiler error (`'LOG_LOCAL_LEVEL' redefined [-Werror]`) was
  visible only by reading the captured output text, not by checking whether
  the command "succeeded."

**The gate:** before trusting any result, write down — in the response, not
just internally — the specific line or observation that would distinguish
success from failure, then go read for *that*, not for the wrapper's
verdict on it. Concretely, on this repo:

- A firmware flash is verified by `Hash of data verified` in esptool's own
  output, never by the shell exiting 0.
- A service is verified by its actual port answering (`curl .../health`),
  never by a Scheduled Task or process list saying "Running."
- A background task's success is verified by reading its output file for
  the actual result line, never by the task-completion notification alone.
- A doc claim is verified by grepping the current code for the thing
  claimed, in the same response that repeats the claim.

---

## 3. Context management

A session here regularly spans infra recovery, firmware bring-up, and
application bugs in one sitting — it will not all fit one context window,
and long sessions have already shown the classic symptoms: re-deriving a
decision already made earlier in the same session, or reasoning that a
change is "obviously fine" instead of actually checking it.

- **Before ending a session or clearing:** update `memory.md` (newest-first)
  and `08-master-checklist.md` with real current status — not what should be
  true, what was actually checked.
- **Starting a session:** read `CLAUDE.md` → `memory.md` → `08-master-checklist.md`
  → `14-production-readiness.md` → `00-start-here.md`. Don't re-read the
  whole `docs/planning/00-14` series every time — those, plus whatever the
  current task specifically touches.
- **Self-diagnose:** if you're re-checking something you already worked out
  earlier this session, or reaching for "it's probably fine" instead of
  looking, say so and go verify properly rather than pushing through.

---

## 4. Task handling

**Subagents** — for genuinely parallel *read-only* work (auditing which
files reference a since-rotated URL, sweeping for a bug pattern across
surfaces). Never for parallel writes to the same files.

**Test-first where there's a correct answer** — the credit-enforcement and
port-conflict integration tests were written to fail first, then made to
pass; a test that never failed proves nothing.

**Diff, not file** — on anything touching several files, show the diff.

**The repo and the live system win over the docs.** When a doc conflicts
with what's actually running or actually in the code, flag it, fix the doc,
then proceed — don't work around the conflict silently.

**Ask when the answer changes hours of work, or is irreversible.** Routine
implementation choices don't need a check-in. Git history rewrites,
force-pushes, repo delete/recreate, and destructive actions on the live
host or kiosk do — every one of those specifically waited for an explicit
go-ahead on this project, separate from the fix that motivated them.

**Hardware gets extra care.** A wedged ESP32 needs a physical unplug/replug,
not another software reset flag — confirmed independently by two different
esptool implementations hitting the identical failure on the identical
board in the same session. Ports 3 and 4 currently read above the
overcurrent trip point; don't energize them. The relay boot-off fail-safe
in `relay_control.c` exists so a mid-session reboot can't leave a port
energized with nothing tracking it — don't refactor around it.

**Tunnel URLs never get a one-off hand edit.** Every `trycloudflare.com`
hostname rotates on restart (seven rotations so far); re-pointing one
client or doc without the others is how a stale URL survives into the next
session. Use the full runbook (`08-master-checklist.md` Phase A banner).

---

## 5. Prompt templates for this project's recurring session shapes

### Resuming a session
```
Read CLAUDE.md, memory.md (newest entries), 08-master-checklist.md, and
14-production-readiness.md. Tell me in your own words what changed since
the last session and what the current P0 is before doing anything else.
```

### Hardware bring-up / diagnosis
```
Board: <which ESP32, which COM port>. Before flashing anything:
1. Identify chip + flash via esptool (chip-id, flash-id) — don't assume
   identity from a MAC seen in a prior session; re-verify.
2. If it fails to respond, distinguish total silence (likely power/hardware)
   from a garbled/corrupted response (likely alive but marginal) — they get
   different next steps, not the same retry loop.
3. If recovery requires a physical action (replug, different port, different
   cable), say so and wait — don't keep retrying the same software reset.
Report the exact esptool output line, not just pass/fail.
```

### Tunnel rotation
```
Re-point all five services via the full runbook in 08-master-checklist.md
Phase A: repo configs, host env (.env.local on both Next.js apps AND
APP_DOWNLOAD_URL — the one that's easy to miss), rebuild both Next.js apps
locally (host can't reach Google Fonts to build), redeploy, then verify
end-to-end: API /health, app-config, kiosk-to-AI auth, kiosk-to-API, CORS,
/download. Update every doc that has the old URL baked in.
```

### Pre-production readiness sweep
```
Read 14-production-readiness.md in full. For each unchecked item, verify
its current state against the live system — don't assume it's still true
from when it was written. Flag anything newly discovered as [!] rather than
silently fixing it if it needs a decision only the user can make.
```

### When something looks wrong in the docs
```
You've flagged a conflict between a doc and the repo/live system. Before
changing either: show the specific claim and what the repo/system actually
shows, say which you think is right and why, and propose the doc edit.
Don't work around it silently and don't edit the doc without showing the
conflict first.
```

### End-of-session handoff
```
Before ending: update memory.md with what was actually verified (not just
attempted), update 08-master-checklist.md's status markers, and answer:
"Which parts of this did you actually verify by reading real output, and
what are you still unsure about?"
```

---

## 6. Report the phase standings at the end of every session — standing rule

**Added 2026-09-11 on direct user instruction:** *"after every done session or
process Tell me Where the phases Stand everytime add that to the
Documentation as a RULE you must follow."*

**The rule.** Every session, and every completed piece of work inside a
session, ends with the real phase standings. Not a vibe, not a summary of
what was touched — the actual per-phase counts, with the blocked items
called out.

**Derive it, never recall it.** Run:

```bash
bash ops/phase-status.sh
```

That script reads `docs/planning/08-master-checklist.md` and counts
`[x]` / `[~]` / `[ ]` / `[!]` per phase. It exists specifically so this rule
can't decay into a remembered table — a recalled count is stale the moment
anything is checked off, and this project has already lost 15 days to a
status claim that outranked reality (`05-feature-build-checklist.md` vs
`08-master-checklist.md`). Reciting numbers from earlier in the session is
the failure mode this rule is designed to prevent, and it is the same
failure G3 covers for irreversible actions: **assert from the source, in the
same response that makes the claim.**

**What to emphasise when reporting it:**

- **The blocked (`[!]`) count is the headline**, not the done count. Blocked
  items need a *person* — a decision, a bench, a signature — so they're the
  only rows the user can act on directly. A phase at 90% with three blocked
  items is in worse shape than one at 60% with none.
- **Say which phase is actually the bottleneck**, and be honest when the
  bottleneck isn't where the work is happening. Software running far ahead
  of hardware is the standing shape of this project and worth restating
  plainly rather than burying.
- **A rising to-do count is not bad news** — new items usually mean newly
  specified work, not regression. Say which, so a jump from 5 to 13 reads as
  "a rework got specified" rather than "something broke."

**Keep it short.** A table and two or three sentences. This runs at the end
of every session, so it has to stay cheap enough that it never feels like a
reason to skip.

---

## 7. Hard rules — full statement

See `CLAUDE.md` for the auto-loaded summary. In full, with the incident
each one traces to:

1. **Repo/live system > docs.** `05-feature-build-checklist.md` wrongly
   claimed primacy over `08-master-checklist.md` for 15 days; 27 items
   needed correction once caught.
2. **Irreversible actions need an explicit go-ahead in-session.** The
   `/api/health-ai` leak's fix, key rotation, and git-history rewrite were
   kept as three separate decisions specifically because the rewrite can't
   be walked back.
3. **Verify the output, not the status** (§2 above) — the AI-server hang
   and the PlatformIO exit-0-but-failed build.
4. **Ports 3-4 above the overcurrent trip point — don't energize.** The
   trip itself has never been tested with a real load; this is the single
   most safety-relevant open item in the repo.
5. **Relay boot-off fail-safe is load-bearing** — don't refactor init order
   around it.
6. **A wedged ESP32 needs a physical replug, not another reset flag** —
   confirmed by two independent esptool versions on the same board.
7. **Tunnel URLs rotate on every restart** — full runbook, never a spot edit.
8. **`NEXT_PUBLIC_*` is build-time inlined** — rebuild and redeploy, editing
   host env alone does nothing.
9. **Security findings fixed immediately, keys rotated, reported** — never
   backlogged.
10. **Predated docs archived and bannered, never deleted.**
11. **PowerShell 5.1 traps**: `Set-Content -Encoding utf8` BOM-corrupts line
    1 of `.env` files; a bash heredoc crossing into a written file still
    eats one backslash level.

---

## 8. Build against the strict toolchain first

**Added 2026-09-11, after wasting three remote build cycles.**

This repo's two machines resolve different ESP-IDF versions, because
`platform = espressif32` is unpinned:

| Machine | ESP-IDF | Behaviour |
|---|---|---|
| Dev laptop | 5.3.2 | warns |
| Kiosk PC | 6.1.0 | **`-Werror`** |

Three real defects — `bool` undeclared, `nvs_config_init` implicitly declared,
`LOG_TAG` redefined — compiled clean on the laptop and failed on the kiosk.
Each discovery cost a full sync plus a ~100-second remote build, and the user
noticed the wasted time before I did.

**The rule:** when two toolchains disagree, iterate against the strict one.
Build remotely until it is clean, *then* sync and flash once. Treating a slow
remote build as a compiler is the mistake, not the toolchain difference.

The deeper fix is to pin `platform = espressif32` to an exact version so both
machines agree — still not done, and still worth doing.
