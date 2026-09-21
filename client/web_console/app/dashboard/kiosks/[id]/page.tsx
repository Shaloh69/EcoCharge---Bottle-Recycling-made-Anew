"use client";
import { use, useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Modal, Skeleton, TextInput } from "@mantine/core";
import {
  Activity,
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  Pencil,
  Play,
  RefreshCw,
  Rewind,
  Square,
  Trash2,
  X,
} from "lucide-react";

import s from "./kiosk-detail.module.css";

import { GuardedButton } from "@/components/admin/kiosk/GuardedButton";
import { HeartbeatStrip } from "@/components/admin/kiosk/HeartbeatStrip";
import { PortCard } from "@/components/admin/kiosk/PortCard";
import { SensorPanel } from "@/components/admin/kiosk/SensorPanel";
import { useAdminEvents } from "@/components/admin/shell/AdminLive";
import { PageBody, PageHeader } from "@/components/admin/PageHeader";
import {
  BinMeter,
  EmptyScene,
  StatusPill,
} from "@/components/admin/primitives";
import {
  admin,
  type BinStatus,
  type KioskCommand,
  type PortStatus,
  type TelemetryPort,
  type UltrasonicFault,
  type UltrasonicReading,
} from "@/lib/api";
import { binTone, timeAgo, type Tone } from "@/lib/format";
import { judgeSensor } from "@/lib/sensors";
import { useKioskFleet } from "@/lib/useKioskFleet";
import { addToast } from "@/lib/toast";

/** Everything one telemetry frame can tell us, merged over the frames before it. */
type Frame = {
  ports: TelemetryPort[];
  portStatus: PortStatus[];
  binLevel: number | null;
  binStatus?: BinStatus;
  ultrasonic: UltrasonicReading | null;
  fault: UltrasonicFault | null;
  sensorLink: boolean | null;
  fsm?: string;
  bottleAtEntrance?: boolean;
};

const STATUS: Record<
  "online" | "offline" | "error",
  { tone: Tone; label: string }
> = {
  online: { tone: "ok", label: "Online" },
  offline: { tone: "bad", label: "Offline" },
  error: { tone: "warn", label: "Error" },
};

const COMMAND_NAME: Record<string, string> = {
  activate_port: "Start port",
  deactivate_port: "Stop port",
  open_conveyor: "Conveyor forward",
  close_conveyor: "Conveyor stop",
  reverse_conveyor: "Conveyor reverse",
  approve_bottle: "Approve bottle",
  reject_bottle: "Reject bottle",
  ping: "Ping",
};

/** Mandate §3: PENDING amber, ACKED green, FAILED and EXPIRED red. */
const COMMAND_STATUS: Record<
  KioskCommand["status"],
  { tone: Tone; label: string }
> = {
  ACKED: { tone: "ok", label: "Acknowledged" },
  PENDING: { tone: "warn", label: "Pending" },
  FAILED: { tone: "bad", label: "Failed" },
  EXPIRED: { tone: "bad", label: "Expired" },
};

const BIN_REASON: Record<string, string> = {
  no_echo: "The bin sensor isn't responding.",
  out_of_range: "The reading is outside the bin.",
  bad_calibration: "The bin distances in Settings don't make sense.",
};

const SENSOR_NAME = {
  entrance: "Entrance",
  bin_top: "Bin top",
  bin_bot: "Bin bottom",
} as const;

const SENSOR_CM = {
  entrance: "entrance_cm",
  bin_top: "bin_top_cm",
  bin_bot: "bin_bot_cm",
} as const;

// Tolerates a row with no command_type: one malformed entry must not take the page down.
const commandName = (raw: string | undefined) => {
  const t = raw ?? "unknown command";

  return (
    COMMAND_NAME[t] ??
    t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())
  );
};

function payloadText(p: Record<string, unknown> | null | undefined) {
  if (!p) return "";
  const parts: string[] = [];

  if (typeof p.port === "number") parts.push(`port ${p.port}`);
  if (typeof p.duration_seconds === "number") {
    const d = p.duration_seconds;

    parts.push(d < 60 ? `${d} s` : `${Math.round(d / 60)} min`);
  }
  if (parts.length) return parts.join(" · ");
  const raw = Object.keys(p).length ? JSON.stringify(p) : "";

  return raw.length > 60 ? `${raw.slice(0, 57)}…` : raw;
}

/** One thing on this kiosk that needs a person, with where to look. */
type Attention = { key: string; tone: Tone; text: string; href: string };

/**
 * The faults spread across four cards, gathered in one place: an operator should
 * not have to hunt for an overcurrent port among small pills (design review).
 */
function needsALook(frame: Frame, level: number | null): Attention[] {
  const out: Attention[] = [];

  for (const p of frame.ports) {
    if (p.overcurrent)
      out.push({
        key: `oc${p.port}`,
        tone: "bad",
        text: `Port ${p.port}: overcurrent`,
        href: "#ports-h",
      });
    if (p.welded_relay_suspected)
      out.push({
        key: `wr${p.port}`,
        tone: "bad",
        text: `Port ${p.port}: relay may be welded`,
        href: "#ports-h",
      });
  }
  for (const st of frame.portStatus) {
    if (st.device_class === "unsupported")
      out.push({
        key: `ud${st.port}`,
        tone: "bad",
        text: `Port ${st.port}: unsupported device`,
        href: "#ports-h",
      });
  }
  if (frame.sensorLink === false)
    out.push({
      key: "link",
      tone: "bad",
      text: "The link between the two boards is down",
      href: "#connection",
    });
  for (const k of ["entrance", "bin_top", "bin_bot"] as const) {
    const v = judgeSensor(frame.ultrasonic?.[SENSOR_CM[k]], frame.fault?.[k]);

    if (v.state !== "ok")
      out.push({
        key: `s-${k}`,
        tone: "warn",
        text: `${SENSOR_NAME[k]} sensor: ${v.label.toLowerCase()}`,
        href: "#sensors-h",
      });
  }
  if (level != null && Math.round(level) >= 95)
    out.push({
      key: "bin",
      tone: "bad",
      text: "Bin full: empty it now",
      href: "#bin-h",
    });
  else if (level != null && Math.round(level) >= 80)
    out.push({
      key: "bin",
      tone: "warn",
      text: `Bin filling up (${Math.round(level)}%)`,
      href: "#bin-h",
    });

  return out.sort(
    (a, b) => Number(b.tone === "bad") - Number(a.tone === "bad"),
  );
}

/** A clock that ticks, so "3 s ago" and the heartbeat strip stay true. */
function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);

    return () => clearInterval(id);
  }, [ms]);

  return now;
}

export default function KioskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: idStr } = use(params);
  const kioskId = parseInt(idStr, 10);
  const router = useRouter();
  const fleet = useKioskFleet();
  const kiosk = fleet.kiosks?.find((k) => k.id === kioskId) ?? null;

  const now = useNow(1000);
  const [since] = useState(() => Date.now());
  const [frame, setFrame] = useState<Frame | null>(null);
  const [arrivals, setArrivals] = useState<number[]>([]);
  // port -> the state we asked for, cleared when telemetry confirms it.
  const [pending, setPending] = useState<Record<number, "on" | "off">>({});
  const [busy, setBusy] = useState(false);

  const [commands, setCommands] = useState<KioskCommand[] | null>(null);
  const [commandsFailed, setCommandsFailed] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [nameError, setNameError] = useState("");
  const [saving, setSaving] = useState(false);
  const [keyShown, setKeyShown] = useState(false);

  // Every kiosk had the same tab title; a person with three tabs open could not tell them apart.
  const kioskName = kiosk?.name;

  useEffect(() => {
    if (!kioskName) return;
    const before = document.title;

    document.title = `${kioskName} · EcoCharge Admin`;

    return () => {
      document.title = before;
    };
  }, [kioskName]);

  const loadCommands = useCallback(() => {
    setCommandsFailed(false);

    return (
      admin
        .commandHistory(kioskId, 30)
        // Defensive: a non-array body must not take the whole page down.
        .then((c) => setCommands(Array.isArray(c) ? c : []))
        .catch(() => setCommandsFailed(true))
    );
  }, [kioskId]);

  useEffect(() => {
    void loadCommands();
  }, [loadCommands]);

  useAdminEvents((ev) => {
    if (ev.kioskId !== kioskId) return;
    if (ev.type === "unsupportedLoad") {
      addToast({
        title: `Port ${ev.port}: unsupported device cut off`,
        description: `${Math.round(ev.watts ?? 0)} W exceeds the ${ev.maxWatts} W limit. ${ev.refundedCredits ?? 0} credit(s) refunded.`,
        color: "danger",
      });

      return;
    }
    if (ev.type !== "telemetry") return;
    const t = Date.now();

    setArrivals((prev) => [...prev.filter((x) => t - x < 200_000), t]);
    setFrame((prev) => ({
      ports: ev.portData ?? prev?.ports ?? [],
      portStatus: ev.portStatus ?? prev?.portStatus ?? [],
      binLevel:
        "binLevel" in ev ? (ev.binLevel ?? null) : (prev?.binLevel ?? null),
      binStatus: ev.binStatus ?? prev?.binStatus,
      ultrasonic:
        "ultrasonic" in ev
          ? (ev.ultrasonic ?? null)
          : (prev?.ultrasonic ?? null),
      fault:
        "ultrasonicFault" in ev
          ? (ev.ultrasonicFault ?? null)
          : (prev?.fault ?? null),
      sensorLink:
        "sensorLink" in ev
          ? (ev.sensorLink ?? null)
          : (prev?.sensorLink ?? null),
      fsm: ev.fsmState ?? prev?.fsm,
      bottleAtEntrance: ev.bottleAtEntrance ?? prev?.bottleAtEntrance,
    }));
    // Clear "switching" once the board reports the state we asked for.
    if (ev.portData) {
      setPending((prev) => {
        const next = { ...prev };
        let changed = false;

        for (const p of ev.portData ?? []) {
          const want = next[p.port];

          if (want && p.relay_on === (want === "on")) {
            delete next[p.port];
            changed = true;
          }
        }

        return changed ? next : prev;
      });
    }
  });

  const send = useCallback(
    async (type: string, payload?: object) => {
      setBusy(true);
      try {
        await admin.sendCommand(kioskId, type, payload);
        addToast({ title: `Sent: ${commandName(type)}`, color: "success" });
        setTimeout(() => void loadCommands(), 2500);
      } catch (err) {
        addToast({ title: (err as Error).message, color: "danger" });
      } finally {
        setBusy(false);
      }
    },
    [kioskId, loadCommands],
  );

  const openEdit = () => {
    setEditName(kiosk?.name ?? "");
    setEditLocation(kiosk?.location ?? "");
    setNameError("");
    setEditOpen(true);
  };

  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    // A name of only spaces used to do nothing at all: no message, no error state.
    if (!editName.trim()) {
      setNameError("Give the kiosk a name.");

      return;
    }
    setSaving(true);
    try {
      await admin.updateKiosk(kioskId, {
        name: editName.trim(),
        location: editLocation.trim(),
      });
      addToast({ title: "Kiosk updated", color: "success" });
      setEditOpen(false);
      void fleet.reload();
    } catch (err) {
      addToast({ title: (err as Error).message, color: "danger" });
    } finally {
      setSaving(false);
    }
  };

  const deleteKiosk = async () => {
    setSaving(true);
    try {
      await admin.deleteKiosk(kioskId);
      addToast({ title: "Kiosk deleted", color: "success" });
      router.push("/dashboard/kiosks");
    } catch (err) {
      addToast({ title: (err as Error).message, color: "danger" });
      setSaving(false);
    }
  };

  const copyKey = async () => {
    try {
      await navigator.clipboard.writeText(kiosk?.api_key ?? "");
      addToast({ title: "Device key copied", color: "success" });
    } catch {
      addToast({
        title: "Couldn't copy. Select it and copy by hand.",
        color: "danger",
      });
    }
  };

  // ---- loading, failure, and "no such kiosk" --------------------------------
  const back = (
    <Link className={s.back} href="/dashboard/kiosks">
      <ArrowLeft aria-hidden size={16} strokeWidth={1.75} />
      All kiosks
    </Link>
  );

  if (fleet.kiosks === null) {
    return (
      <>
        <PageHeader
          title={fleet.failed ? "Couldn't load this kiosk" : "Kiosk"}
        />
        <PageBody>
          {back}
          {fleet.failed ? (
            <EmptyScene
              action={
                <Button onClick={() => void fleet.reload()}>Try again</Button>
              }
              title="We couldn't load this kiosk."
            >
              The server didn&apos;t send the kiosk list. Try again in a moment.
            </EmptyScene>
          ) : (
            <div aria-busy className={s.skeletons}>
              <Skeleton height={148} radius="lg" />
              <Skeleton height={96} radius="lg" />
              <Skeleton height={260} radius="lg" />
            </div>
          )}
        </PageBody>
      </>
    );
  }

  if (!kiosk) {
    return (
      <>
        <PageHeader title="Kiosk not found" />
        <PageBody>
          {back}
          <EmptyScene title="We can't find that kiosk.">
            It may have been deleted, or the address is wrong.
          </EmptyScene>
        </PageBody>
      </>
    );
  }

  // ---- what to show ---------------------------------------------------------
  const shown = fleet.shown(kiosk);
  const lastSeen = fleet.lastSeen(kiosk);
  const waiting = frame === null;
  const offline = shown === "offline";
  const neverSeen = !lastSeen && arrivals.length === 0;
  // No reading and either offline or never connected: silence is the EXPECTED state, so
  // say it once, in one scene, instead of dashes and "Waiting" on every card.
  const quiet = waiting && (offline || neverSeen);
  const st = neverSeen
    ? { tone: "muted" as Tone, label: "Not connected yet" }
    : STATUS[shown];
  const level = waiting ? fleet.level(kiosk) : frame.binLevel;
  const tone = binTone(level);
  const binNote = waiting
    ? level == null
      ? offline
        ? "No reading yet."
        : "Waiting for the first reading."
      : `Last reading: ${Math.round(level)}%`
    : level == null
      ? (BIN_REASON[frame.binStatus ?? ""] ?? "No reading.")
      : tone === "bad"
        ? "Full: empty it now."
        : tone === "warn"
          ? "Filling up."
          : "Room to spare.";
  const binSensorProblem =
    !waiting &&
    (["bin_top", "bin_bot"] as const).some(
      (k) =>
        judgeSensor(frame.ultrasonic?.[SENSOR_CM[k]], frame.fault?.[k])
          .state !== "ok",
    );
  const fsmText = waiting
    ? "—"
    : frame.fsm
      ? frame.fsm.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())
      : "Not reported";
  const bottleText = waiting
    ? "—"
    : frame.bottleAtEntrance === undefined
      ? "Not reported"
      : frame.bottleAtEntrance
        ? "Yes"
        : "No";
  const attention = waiting ? [] : needsALook(frame, level);
  const key = kiosk.api_key ?? "";
  const maskedKey = key ? `${"•".repeat(20)}${key.slice(-4)}` : "";
  const lastBin = fleet.level(kiosk);

  return (
    <>
      <PageHeader
        actionsFill
        actions={
          <div aria-label="Kiosk actions" className={s.actionBar} role="group">
            <button type="button" onClick={openEdit}>
              <Pencil aria-hidden size={16} strokeWidth={1.75} />
              Edit
            </button>
            <button
              data-danger
              type="button"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 aria-hidden size={16} strokeWidth={1.75} />
              Delete
            </button>
          </div>
        }
        description={`#${String(kiosk.id).padStart(3, "0")} · ${kiosk.location || "No location set"}`}
        title={kiosk.name}
      />

      <PageBody>
        {back}

        <section aria-label="Connection" className={s.status} id="connection">
          <div className={s.statusMain}>
            <p className={s.eyebrow}>Readings from this kiosk</p>
            <HeartbeatStrip
              arrivals={arrivals}
              now={now}
              quiet={quiet}
              since={since}
            />
            <p aria-live="polite" className={s.caption}>
              {arrivals.length
                ? `Last reading ${timeAgo(new Date(arrivals[arrivals.length - 1]).toISOString(), now)}.`
                : lastSeen
                  ? `Nothing has arrived since you opened this page. Last heard ${timeAgo(lastSeen, now)}.`
                  : "Never heard from this kiosk."}
            </p>
          </div>
          <div className={s.statusSide}>
            <span className={s.big} data-tone={st.tone}>
              {st.label}
            </span>
          </div>
        </section>

        {attention.length > 0 && (
          <section
            aria-labelledby="attn-h"
            className={s.attention}
            data-tone={attention.some((a) => a.tone === "bad") ? "bad" : "warn"}
          >
            <h2 className={s.attnTitle} id="attn-h">
              Needs a look
            </h2>
            <ul className={s.chips}>
              {attention.map((a) => (
                <li key={a.key}>
                  <a className={s.chip} href={a.href}>
                    <StatusPill tone={a.tone}>{a.text}</StatusPill>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {quiet ? (
          <EmptyScene
            action={
              <Button
                component={Link}
                href="/dashboard/alerts"
                variant="default"
              >
                See alerts
              </Button>
            }
            title={
              neverSeen
                ? "This kiosk hasn't connected yet."
                : "No readings from this kiosk."
            }
          >
            {neverSeen
              ? "Its readings show here after its first report. Check that it is powered and on the network."
              : `Last heard ${lastSeen ? timeAgo(lastSeen, now) : "a while ago"}${lastBin != null ? `, when its bin was ${Math.round(lastBin)}% full` : ""}. Readings show here the moment it reports again.`}
          </EmptyScene>
        ) : (
          <>
            <dl className={s.tiles}>
              <div>
                <dt>Machine state</dt>
                <dd>{fsmText}</dd>
              </div>
              <div>
                <dt>Bottle at entrance</dt>
                <dd>{bottleText}</dd>
              </div>
              <div>
                <dt>Link between the two boards</dt>
                <dd>
                  {waiting ? (
                    "—"
                  ) : frame.sensorLink === null ? (
                    <StatusPill tone="muted">Unknown</StatusPill>
                  ) : frame.sensorLink ? (
                    <StatusPill tone="ok">Up</StatusPill>
                  ) : (
                    <StatusPill tone="bad">Down</StatusPill>
                  )}
                </dd>
              </div>
            </dl>

            <section aria-labelledby="ports-h" className={s.section}>
              <h2 className={s.h2} id="ports-h">
                Charging ports
              </h2>
              <div className={s.ports}>
                {[1, 2, 3, 4].map((port) => (
                  <PortCard
                    key={port}
                    busy={busy}
                    data={frame?.ports.find((p) => p.port === port)}
                    pending={pending[port]}
                    port={port}
                    status={frame?.portStatus.find((p) => p.port === port)}
                    waiting={waiting}
                    onActivate={(p, seconds) => {
                      setPending((x) => ({ ...x, [p]: "on" }));
                      void send("activate_port", {
                        port: p,
                        duration_seconds: seconds,
                      });
                    }}
                    onDeactivate={(p) => {
                      setPending((x) => ({ ...x, [p]: "off" }));
                      void send("deactivate_port", { port: p });
                    }}
                  />
                ))}
              </div>
            </section>

            <div className={s.cols}>
              <section aria-labelledby="bin-h" className={s.card}>
                <h2 className={s.h2} id="bin-h">
                  Bin
                </h2>
                {level != null && (
                  <p className={s.binBig} data-dim={waiting || undefined}>
                    <span className="ec-num">{Math.round(level)}</span>
                    <span aria-hidden>%</span>
                  </p>
                )}
                <BinMeter dim={waiting} level={level} showValue={false} />
                <p className={s.binNote} data-tone={waiting ? "muted" : tone}>
                  {binNote}
                  {!waiting && frame.binStatus === "bad_calibration" && (
                    <>
                      {" "}
                      <Link href="/dashboard/settings">Open settings</Link>
                    </>
                  )}
                </p>
                {binSensorProblem && (
                  <p className={s.binHint}>
                    A bin sensor is reporting a problem. See{" "}
                    <a href="#sensors-h">Sensors</a>.
                  </p>
                )}
              </section>

              <section aria-labelledby="sensors-h" className={s.card}>
                <h2 className={s.h2} id="sensors-h">
                  Sensors
                </h2>
                <SensorPanel
                  fault={frame?.fault ?? null}
                  ultrasonic={frame?.ultrasonic ?? null}
                  waiting={waiting}
                />
              </section>
            </div>
          </>
        )}

        <section aria-labelledby="controls-h" className={s.card}>
          <h2 className={s.h2} id="controls-h">
            Conveyor and bottle controls
          </h2>
          {offline && (
            <p className={s.warnNote} role="status">
              This kiosk is offline. A command sent now waits for it and may
              expire.
            </p>
          )}
          <div className={s.controlGroups}>
            <div>
              <p className={s.groupLabel}>Conveyor</p>
              <div className={s.buttons}>
                <GuardedButton
                  leftSection={<Play size={16} strokeWidth={1.75} />}
                  locked={busy}
                  styles={{ root: { height: 44 } }}
                  onClick={() => void send("open_conveyor")}
                >
                  Forward
                </GuardedButton>
                <GuardedButton
                  leftSection={<Square size={16} strokeWidth={1.75} />}
                  locked={busy}
                  styles={{ root: { height: 44 } }}
                  variant="default"
                  onClick={() => void send("close_conveyor")}
                >
                  Stop
                </GuardedButton>
                <GuardedButton
                  leftSection={<Rewind size={16} strokeWidth={1.75} />}
                  locked={busy}
                  styles={{ root: { height: 44 } }}
                  variant="default"
                  onClick={() => void send("reverse_conveyor")}
                >
                  Reverse
                </GuardedButton>
              </div>
            </div>
            <div>
              <p className={s.groupLabel}>Bottle</p>
              <div className={s.buttons}>
                <GuardedButton
                  leftSection={<Check size={16} strokeWidth={1.75} />}
                  locked={busy}
                  styles={{ root: { height: 44 } }}
                  onClick={() => void send("approve_bottle")}
                >
                  Approve
                </GuardedButton>
                <GuardedButton
                  color="dangerRed"
                  leftSection={<X size={16} strokeWidth={1.75} />}
                  locked={busy}
                  styles={{ root: { height: 44 } }}
                  variant="light"
                  onClick={() => void send("reject_bottle")}
                >
                  Reject
                </GuardedButton>
                <GuardedButton
                  leftSection={<Activity size={16} strokeWidth={1.75} />}
                  locked={busy}
                  styles={{ root: { height: 44 } }}
                  variant="default"
                  onClick={() => void send("ping")}
                >
                  Ping
                </GuardedButton>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="log-h" className={s.card}>
          <div className={s.cardHead}>
            <h2 className={s.h2} id="log-h">
              Command log
            </h2>
            <Button
              leftSection={<RefreshCw size={16} strokeWidth={1.75} />}
              styles={{ root: { height: 44 } }}
              variant="subtle"
              onClick={() => void loadCommands()}
            >
              Refresh
            </Button>
          </div>
          {commandsFailed && (
            <div className={s.failRow} role="alert">
              <p>
                {commands && commands.length > 0
                  ? "We couldn't refresh the log, so this is the last list we had."
                  : "We couldn't load the command log."}
              </p>
              <Button
                styles={{ root: { height: 44 } }}
                variant="default"
                onClick={() => void loadCommands()}
              >
                Try again
              </Button>
            </div>
          )}
          {commands === null && !commandsFailed ? (
            <Skeleton height={120} radius="md" />
          ) : commands && commands.length === 0 ? (
            <EmptyScene
              action={
                <GuardedButton
                  leftSection={<Activity size={16} strokeWidth={1.75} />}
                  locked={busy}
                  styles={{ root: { height: 44 } }}
                  variant="default"
                  onClick={() => void send("ping")}
                >
                  Send a ping
                </GuardedButton>
              }
              title="No commands sent yet."
            >
              Anything you send from this page shows up here, with whether the
              kiosk acknowledged it.
            </EmptyScene>
          ) : commands ? (
            <div className={s.tableWrap}>
              <table className={s.table}>
                <caption className={s.srOnly}>
                  Commands sent to this kiosk, newest first
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Command</th>
                    <th scope="col">Status</th>
                    <th scope="col">Sent</th>
                  </tr>
                </thead>
                <tbody>
                  {commands.map((cmd) => {
                    const cs = COMMAND_STATUS[cmd.status] ?? {
                      tone: "muted" as Tone,
                      label: cmd.status,
                    };
                    const detail = payloadText(cmd.payload);

                    return (
                      <tr key={cmd.id}>
                        <td>
                          <span className={s.cmd}>
                            {commandName(cmd.command_type)}
                          </span>
                          {detail && (
                            <span className={`${s.detail} ec-num`}>
                              {detail}
                            </span>
                          )}
                        </td>
                        <td>
                          <StatusPill tone={cs.tone}>{cs.label}</StatusPill>
                        </td>
                        <td>
                          <time
                            dateTime={cmd.created_at}
                            title={new Date(cmd.created_at).toLocaleString()}
                          >
                            {timeAgo(cmd.created_at, now)}
                          </time>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>

        <section aria-labelledby="key-h" className={s.card}>
          <h2 className={s.h2} id="key-h">
            Device key
          </h2>
          {key ? (
            <>
              <div className={s.keyRow}>
                <code className={s.key}>{keyShown ? key : maskedKey}</code>
                {/* The label flips Show/Hide; that is the one signal (no aria-pressed too). */}
                <Button
                  leftSection={
                    keyShown ? (
                      <EyeOff size={16} strokeWidth={1.75} />
                    ) : (
                      <Eye size={16} strokeWidth={1.75} />
                    )
                  }
                  styles={{ root: { height: 44 } }}
                  variant="default"
                  onClick={() => setKeyShown((v) => !v)}
                >
                  {keyShown ? "Hide" : "Show"}
                </Button>
                <Button
                  leftSection={<Copy size={16} strokeWidth={1.75} />}
                  styles={{ root: { height: 44 } }}
                  variant="default"
                  onClick={() => void copyKey()}
                >
                  Copy
                </Button>
              </div>
              <p className={s.hint}>
                Flash this as DEVICE_API_KEY in the ESP firmware. Anyone with it
                can speak as this kiosk, so it is hidden until you ask.
              </p>
            </>
          ) : (
            <p className={s.hint}>The key isn&apos;t available here.</p>
          )}
        </section>
      </PageBody>

      <Modal
        centered
        returnFocus
        closeButtonProps={{ "aria-label": "Close", size: "xl" }}
        opened={editOpen}
        radius="lg"
        title="Edit kiosk"
        onClose={() => setEditOpen(false)}
      >
        <form noValidate className={s.modalForm} onSubmit={saveEdit}>
          <TextInput
            data-autofocus
            required
            error={nameError || undefined}
            label="Name"
            size="md"
            styles={{ input: { height: 44 } }}
            value={editName}
            onChange={(e) => {
              setEditName(e.currentTarget.value);
              if (nameError) setNameError("");
            }}
          />
          <TextInput
            label="Location"
            size="md"
            styles={{ input: { height: 44 } }}
            value={editLocation}
            onChange={(e) => setEditLocation(e.currentTarget.value)}
          />
          <div className={s.modalActions}>
            <Button
              styles={{ root: { height: 44 } }}
              variant="default"
              onClick={() => setEditOpen(false)}
            >
              Cancel
            </Button>
            <Button
              loading={saving}
              styles={{ root: { height: 44 } }}
              type="submit"
            >
              Save
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        centered
        returnFocus
        closeButtonProps={{ "aria-label": "Close", size: "xl" }}
        opened={deleteOpen}
        radius="lg"
        title={`Delete ${kiosk.name}?`}
        onClose={() => setDeleteOpen(false)}
      >
        <p className={s.modalText}>
          This removes the kiosk from the console and cannot be undone. If it
          still has sessions attached, the server may refuse and say why.
        </p>
        <div className={s.modalActions}>
          <Button
            data-autofocus
            styles={{ root: { height: 44 } }}
            variant="default"
            onClick={() => setDeleteOpen(false)}
          >
            Keep it
          </Button>
          <Button
            color="dangerRed"
            loading={saving}
            styles={{ root: { height: 44 } }}
            onClick={() => void deleteKiosk()}
          >
            Delete kiosk
          </Button>
        </div>
      </Modal>
    </>
  );
}
