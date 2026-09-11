"use client";
import { useCallback, useEffect, useRef, useState } from "react";

import { kioskApi, openKioskSSE, type PortStatus } from "@/lib/api";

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
  refresh: () => Promise<void>;
}

export function usePorts(kioskId: number): UsePortsResult {
  const [ports, setPorts] = useState<PortStatus[]>([]);
  const [receivedAt, setReceivedAt] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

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
      if (event.ports && event.ports.length > 0) {
        apply(event.ports, Date.now());
        setError(false);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      close();
    };
  }, [apply, kioskId]);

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
    refresh,
  };
}
