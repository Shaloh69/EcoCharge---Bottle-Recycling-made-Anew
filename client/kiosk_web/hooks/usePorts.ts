"use client";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  kioskApi,
  NO_SENSORS,
  openKioskSSE,
  type KioskSensors,
  type PortStatus,
  type UnsupportedLoadNotice,
} from "@/lib/api";

/** How long an unsupported-device notice stays on screen. */
const REJECTION_NOTICE_MS = 30_000;

/**
 * Live state of the four charging ports — `02-design-mandate.md` §4.7.2/§4.7.4.
 *
 * Two sources, deliberately:
 *  - one REST fetch on mount, because SSE only pushes when the ESP32 sends
 *    telemetry, so a page opening between pushes would otherwise show nothing;
 *  - then SSE for live updates, so an on-screen timer matches what the server
 *    believes rather than a number the client invented.
 *
 * `receivedAt` is exported alongside the ports so consumers can tick timers
 * forward from the server's own value without trusting the browser clock.
 */
export interface UsePortsResult {
  ports: PortStatus[];
  /** Wall-clock ms when `ports` last changed. */
  receivedAt: number;
  loading: boolean;
  /** True once the initial fetch failed — SSE may still recover it. */
  error: boolean;
  /** Ports with no active session. */
  availablePorts: PortStatus[];
  /** Soonest `remaining_seconds` among occupied ports, or null. */
  soonestFreeSeconds: number | null;
  /**
   * Set when the server cut a port for an unsupported load (e.g. an
   * appliance). Clears itself after REJECTION_NOTICE_MS. Without it the user
   * would just watch the slot go idle with no idea why.
   */
  rejection: UnsupportedLoadNotice | null;
  /**
   * The machine's own sensors: bin level, ultrasonics, the A-to-B link.
   *
   * Carried on the SAME event stream as the ports rather than by a second
   * hook, deliberately - a separate hook would open a second long-poll per
   * screen against an API that holds each one open for 25 s.
   */
  sensors: KioskSensors;
  refresh: () => Promise<void>;
}

export function usePorts(kioskId: number): UsePortsResult {
  const [ports, setPorts] = useState<PortStatus[]>([]);
  const [receivedAt, setReceivedAt] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [rejection, setRejection] = useState<UnsupportedLoadNotice | null>(
    null,
  );
  const [sensors, setSensors] = useState<KioskSensors>(NO_SENSORS);

  // Avoids a late-returning fetch overwriting fresher SSE data.
  const lastUpdateRef = useRef(0);

  const apply = useCallback((next: PortStatus[], stamp: number) => {
    if (stamp < lastUpdateRef.current) return;
    lastUpdateRef.current = stamp;
    setPorts(next);
    setReceivedAt(stamp);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await kioskApi.ports(kioskId);

      apply(data, Date.now());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [apply, kioskId]);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const data = await kioskApi.ports(kioskId);

        if (!cancelled) {
          apply(data, Date.now());
          setError(false);
        }
      } catch {
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    const close = openKioskSSE(kioskId, (event) => {
      if (event.type === "unsupportedLoad" && typeof event.port === "number") {
        setRejection({
          port: event.port,
          message:
            event.message ?? "That device draws too much power for this kiosk.",
          refundedCredits: event.refundedCredits ?? 0,
          at: Date.now(),
        });
      }
      if (event.ports && event.ports.length > 0) {
        apply(event.ports, Date.now());
        setError(false);
        setLoading(false);
      }
      // Only a frame that actually carried bin data updates the sensors, so a
      // bottleInBin or unsupportedLoad event cannot blank them back to unknown.
      if (event.binStatus !== undefined || event.ultrasonic !== undefined) {
        setSensors({
          binLevel: event.binLevel ?? null,
          binStatus: event.binStatus ?? "no_reading",
          binDistanceCm: event.binDistanceCm ?? null,
          binAlmostFull: event.binAlmostFull ?? false,
          binFull: event.binFull ?? false,
          ultrasonic: event.ultrasonic ?? null,
          sensorLink: event.sensorLink ?? null,
          fsmState: event.fsmState ?? null,
          bottleAtEntrance: event.bottleAtEntrance ?? false,
          receivedAt: Date.now(),
        });
      }
    });

    return () => {
      cancelled = true;
      close();
    };
  }, [apply, kioskId]);

  useEffect(() => {
    if (!rejection) return;
    const t = setTimeout(() => setRejection(null), REJECTION_NOTICE_MS);

    return () => clearTimeout(t);
  }, [rejection]);

  const availablePorts = ports.filter((p) => p.available);

  const occupiedRemaining = ports
    .map((p) => p.remaining_seconds)
    .filter((s): s is number => s !== null);
  const soonestFreeSeconds =
    occupiedRemaining.length > 0 ? Math.min(...occupiedRemaining) : null;

  return {
    ports,
    receivedAt,
    loading,
    error,
    availablePorts,
    soonestFreeSeconds,
    rejection,
    sensors,
    refresh,
  };
}
