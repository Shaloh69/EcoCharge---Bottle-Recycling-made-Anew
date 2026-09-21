"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { addToast } from "@/lib/toast";
import {
  admin,
  openAdminSSE,
  type Alert as AlertRecord,
  type SseEvent,
} from "@/lib/api";

/**
 * ONE live connection and ONE alerts poll for the whole console.
 *
 * Before this, every page that wanted live data opened its own long-poll and
 * the sticky strip ran a second poll of its own, so the header could not tell
 * you whether the feed was up. The shell now owns both; pages subscribe with
 * `useAdminEvents`, and the strip, the sidebar's Alerts count and the dashboard
 * all read the same `alerts`.
 */
type Handler = (event: SseEvent) => void;

interface AdminLiveValue {
  /** The feed has answered and has not since dropped. */
  live: boolean;
  /** `null` until the first poll returns, so a page can show a skeleton. */
  alerts: AlertRecord[] | null;
  subscribe: (handler: Handler) => () => void;
}

const AdminLiveContext = createContext<AdminLiveValue | null>(null);

const ALERT_POLL_MS = 30_000;

export function AdminLiveProvider({ children }: { children: React.ReactNode }) {
  const [live, setLive] = useState(false);
  const [alerts, setAlerts] = useState<AlertRecord[] | null>(null);
  const handlers = useRef(new Set<Handler>());
  const everOpened = useRef(false);

  useEffect(() => {
    const close = openAdminSSE(
      (event) => handlers.current.forEach((h) => h(event)),
      () => {
        setLive(false);
        // Only a DROP is news; failing to connect at all is already on screen.
        if (everOpened.current) {
          addToast({
            title: "Live feed disconnected",
            description: "Trying to reconnect…",
            color: "warning",
          });
        }
      },
      () => {
        everOpened.current = true;
        setLive(true);
      },
    );

    return close;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const poll = () =>
      admin
        .alerts()
        .then((data) => {
          if (!cancelled) setAlerts(data);
        })
        .catch(() => {
          /* best effort: a failed alert fetch must not itself alarm the UI */
        });

    void poll();
    const id = setInterval(poll, ALERT_POLL_MS);

    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const subscribe = useCallback((handler: Handler) => {
    handlers.current.add(handler);

    return () => {
      handlers.current.delete(handler);
    };
  }, []);

  const value = useMemo(
    () => ({ live, alerts, subscribe }),
    [live, alerts, subscribe],
  );

  return (
    <AdminLiveContext.Provider value={value}>
      {children}
    </AdminLiveContext.Provider>
  );
}

export function useAdminLive(): AdminLiveValue {
  const ctx = useContext(AdminLiveContext);

  if (!ctx) throw new Error("useAdminLive needs <AdminLiveProvider>");

  return ctx;
}

/** Run `handler` for every live event while the component is mounted. */
export function useAdminEvents(handler: Handler): void {
  const { subscribe } = useAdminLive();
  const latest = useRef(handler);

  latest.current = handler;
  useEffect(() => subscribe((e) => latest.current(e)), [subscribe]);
}
