# Ops scripts — `desktop-gklhcri`

Versioned copies of the scripts that actually run on the self-hosting server.
**These are the source of truth; the copies at `D:\EcoCharge\*.ps1` on the host
are deployments.** If you change one here, copy it over.

| Script | Scheduled task | When | What it does |
|---|---|---|---|
| `backup_mysql.ps1` | `EcoChargeBackup` | daily 03:30 | `mysqldump` of the `ecocharge` database into `D:\EcoCharge\backups\mysql`, 14-day retention |
| `restore_test.ps1` | *(manual)* | after any backup change | Restores the newest dump into a scratch database and compares every table's row count against live, then drops it |
| `rotate_logs.ps1` | `EcoChargeLogRotate` | daily 03:45 | Archives any `.log` over 10 MB, zipped, 21-day retention |

All tasks are registered `/RU SYSTEM /RL HIGHEST`. **Confirm Logon Mode reads
`Interactive/Background`** after registering — a task created under a normal
user account gets "Interactive only" and will never fire at boot. That defect
cost this project a 7-hour outage in August 2026.

## Things worth knowing before editing these

**The database password is never handled outside the container.** Both database
scripts pass `MYSQL_PWD` from the container's own environment, so the
credential never appears in a file, a command line, or a Task Scheduler entry.
Keep it that way.

**`mysqldump` warnings go to stderr, and PowerShell 5.1 turns a native
command's stderr into `ErrorRecord`s** — which, under
`$ErrorActionPreference = 'Stop'`, throws on a harmless warning. Both scripts
let `cmd` handle native-process redirection for that reason.

**Log rotation must stop the owning service.** The launcher `.bat` files
redirect with `>>`, which opens the file without write-sharing, so in-place
truncation fails while the service runs. Rotation therefore stops the service,
truncates, and restarts — but only for a file actually over the threshold.

**An untested backup is a hope.** `restore_test.ps1` exists because a dump that
is the right size can still restore nothing. It compares `COUNT(*)` per table
rather than `information_schema.table_rows`, which is only an estimate on
InnoDB and would make the test meaningless.

---

## health_watchdog.ps1 / register_watchdog.ps1 — liveness that probes

Added 2026-09-11, after the 2026-09-03 brownout produced the one failure the
existing safety net was structurally incapable of catching: the AI server hung
during startup with its Scheduled Task reporting `Running`, four live `python`
processes, and `restarts.log` at **zero** entries — while port 30012 was never
bound and the service was dead for six minutes.

**The `.bat` restart loops only catch a process that EXITS.** A process that
hangs without exiting is invisible to them, and "the task says Running" was
never evidence that a service works. This probes whether the port answers, and
acts on that.

```powershell
# observe only (default), one pass
powershell -ExecutionPolicy Bypass -File ops\health_watchdog.ps1 -Once

# register it to run continuously at boot, report-only
powershell -ExecutionPolicy Bypass -File ops\register_watchdog.ps1

# arm it (restarts services that fail their probe)
powershell -ExecutionPolicy Bypass -File ops\register_watchdog.ps1 -Arm
```

**Report-only is the default on purpose.** An auto-restarter loose on a live
host should be watched doing nothing before it is trusted to act — read
`D:\EcoCharge\logs\watchdog.log`, confirm the restarts it *would* have made are
ones you agree with, then arm it.

**It logs a roll-call every cycle even when everything is healthy**
(`5/5 healthy - API=OK ...`). A watchdog whose healthy output is silence cannot
be distinguished from a watchdog that never ran — which is precisely the class
of mistake it exists to fix. That flaw was present in the first version and
caught on its own first run.

**The per-service cooldown is a safety feature, not a nicety.** A service that
keeps failing for a real reason — bad config, dead database — must not be
restarted every cycle forever; that converts one broken service into a machine
under permanent load and buries the actual cause. After the cooldown it logs
`This needs a person` rather than restarting again.

**Host-side PowerShell must be pure ASCII.** The first version of this script
failed to parse on the host (`The string is missing the terminator`) because of
em-dashes in its comments — 36 non-ASCII characters. Same family as the
BOM-corrupts-`.env` and heredoc-eats-backslashes traps documented above.
