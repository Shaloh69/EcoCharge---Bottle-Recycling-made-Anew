"use client";

import type { PortStatus, TelemetryPort } from "@/lib/api";

import { useId, useState } from "react";
import { NativeSelect } from "@mantine/core";
import { Power, PowerOff } from "lucide-react";

import s from "./port-card.module.css";
import { GuardedButton } from "./GuardedButton";

import { StatusPill } from "@/components/admin/primitives";

const METERING_TEXT: Record<NonNullable<PortStatus["metering"]>, string> = {
  enforced: "Load limits enforced",
  monitoring: "Monitoring only, not enforced",
  untrusted: "Sensor not trusted: time-only billing",
};

const DURATIONS = [15, 30, 60, 120, 300, 600, 900, 1800, 3600];

// Short on purpose: the select sits in a card a quarter of the page wide, and
// "30 seconds" was cut off at "30 second". The aria-label names what it is for.
const durationLabel = (sec: number) =>
  sec < 60 ? `${sec} s` : sec < 3600 ? `${sec / 60} min` : "1 hour";

/** "45 s left", "14 min left", "1 h 5 min left". */
function timeLeft(sec: number) {
  if (sec < 60) return `${Math.max(0, Math.round(sec))} s left`;
  if (sec < 3600) return `${Math.ceil(sec / 60)} min left`;
  const m = Math.ceil((sec % 3600) / 60);

  return `${Math.floor(sec / 3600)} h${m ? ` ${m} min` : ""} left`;
}

/**
 * One charging port: its live electrical readings, what is plugged in, and the
 * two things a technician can do (switch it on for a chosen time, or off).
 *
 * The relay switches in milliseconds but its new state only becomes visible on
 * the next telemetry frame, so a command shows "Switching..." immediately and
 * the card says so until the board reports the state that was asked for.
 *
 * Three rules from the design review (2026-09-22):
 *  - ONE button element, locked with aria-disabled rather than `disabled`: a
 *    disabled button cannot keep focus, so every press threw a keyboard user to
 *    the top of the page. While a command is out the button is locked, so a
 *    second press cannot send a second command.
 *  - With the relay open the socket is dead and its volts and watts are pickup,
 *    not measurements: they read "—", and no "estimated from V x I" note is
 *    printed beside a dash.
 *  - The time left is shown for ANY running session, not only inside the
 *    energy block.
 */
export function PortCard({
  port,
  data,
  status,
  pending,
  busy,
  waiting,
  onActivate,
  onDeactivate,
}: {
  port: number;
  data?: TelemetryPort;
  status?: PortStatus;
  /** A command is out but the board has not reported the new state yet. */
  pending?: "on" | "off";
  busy: boolean;
  /** No reading has arrived from the kiosk yet: show that, not zeros. */
  waiting: boolean;
  onActivate: (port: number, seconds: number) => void;
  onDeactivate: (port: number) => void;
}) {
  const id = useId();
  const [seconds, setSeconds] = useState(30);
  const on = data?.relay_on ?? false;
  const overcurrent = !!data?.overcurrent;
  const welded = !!data?.welded_relay_suspected;
  const locked = busy || !!pending || waiting;

  // Open relay: the socket is dead, so volts and watts are pickup, not power.
  const dead = status?.voltage_valid === false;
  const real = typeof data?.watts === "number";
  const showPower = !waiting && !dead;
  const volts =
    showPower && typeof data?.voltage === "number"
      ? data.voltage.toFixed(1)
      : "—";
  const amps =
    !waiting && typeof data?.current === "number"
      ? data.current.toFixed(2)
      : "—";
  const watts = !showPower
    ? "—"
    : real
      ? data!.watts!.toFixed(1)
      : data?.voltage && data?.current
        ? (data.voltage * data.current).toFixed(1)
        : "—";
  // Real power when the firmware measured it; V x I otherwise, which overstates
  // a charger's draw at typical power factors - so say which it is.
  const estimated = showPower && !real && watts !== "—";
  const left = status?.remaining_seconds ?? null;

  return (
    <article
      aria-labelledby={`${id}-t`}
      className={s.card}
      data-state={overcurrent || welded ? "alert" : on ? "on" : undefined}
    >
      <header className={s.head}>
        <h3 className={s.title} id={`${id}-t`}>
          Port {port}
        </h3>
        <span className={s.pills}>
          {overcurrent && <StatusPill tone="bad">Overcurrent</StatusPill>}
          {welded && <StatusPill tone="bad">Relay may be welded</StatusPill>}
          {pending ? (
            <StatusPill tone="warn">
              {pending === "on" ? "Switching on" : "Switching off"}
            </StatusPill>
          ) : waiting ? (
            <StatusPill tone="muted">Waiting</StatusPill>
          ) : on ? (
            <StatusPill tone="ok">Charging</StatusPill>
          ) : (
            <StatusPill tone="muted">Idle</StatusPill>
          )}
        </span>
      </header>

      <dl className={s.readouts}>
        <div>
          <dt>Volts</dt>
          <dd className="ec-num">{volts}</dd>
        </div>
        <div>
          <dt>Amps</dt>
          <dd className="ec-num">{amps}</dd>
        </div>
        <div>
          <dt>Watts</dt>
          <dd className="ec-num">{watts}</dd>
        </div>
      </dl>

      <div className={s.notes}>
        {welded && (
          <p className={s.note} data-tone="bad">
            Current flows although the relay is off: the socket may be live.
          </p>
        )}
        {estimated && (
          <p className={s.note}>Watts estimated from volts × amps.</p>
        )}
        {status?.device_label && status.metering !== "untrusted" && (
          <StatusPill
            tone={status.device_class === "unsupported" ? "bad" : "ok"}
          >
            {status.device_label}
          </StatusPill>
        )}
        {typeof status?.energy_wh === "number" &&
          typeof status.energy_budget_wh === "number" && (
            <p className={`${s.note} ec-num`}>
              {status.energy_wh.toFixed(2)} /{" "}
              {status.energy_budget_wh.toFixed(1)} Wh
            </p>
          )}
        {status?.metering && (
          <p
            className={s.note}
            data-tone={status.metering === "untrusted" ? "warn" : undefined}
          >
            {METERING_TEXT[status.metering]}
          </p>
        )}
      </div>

      <div className={s.controls}>
        {on ? (
          // A running session shows what is left, not a duration picker that
          // still says "30 s" beside "14 min left".
          <p className={`${s.left} ec-num`}>
            {left !== null ? timeLeft(left) : "Charging"}
          </p>
        ) : (
          <NativeSelect
            aria-label={`How long to charge port ${port}`}
            className={s.duration}
            data={DURATIONS.map((d) => ({
              value: String(d),
              label: durationLabel(d),
            }))}
            disabled={locked}
            size="md"
            styles={{ input: { height: 44 } }}
            value={String(seconds)}
            onChange={(e) => setSeconds(Number(e.currentTarget.value))}
          />
        )}
        {/* One element for both jobs: swapping two buttons drops keyboard focus. */}
        <GuardedButton
          aria-label={`${on ? "Stop" : "Start"} port ${port}`}
          color={on ? "dangerRed" : undefined}
          leftSection={
            on ? (
              <PowerOff size={16} strokeWidth={1.75} />
            ) : (
              <Power size={16} strokeWidth={1.75} />
            )
          }
          locked={locked}
          // A stuck relay is not a port to start with the primary green; an
          // overcurrent port's Stop is the one action that matters, so it is solid.
          styles={{ root: { height: 44 } }}
          variant={
            on
              ? overcurrent
                ? "filled"
                : "light"
              : welded
                ? "default"
                : "filled"
          }
          onClick={() => (on ? onDeactivate(port) : onActivate(port, seconds))}
        >
          {on ? "Stop" : "Start"}
        </GuardedButton>
      </div>
    </article>
  );
}
