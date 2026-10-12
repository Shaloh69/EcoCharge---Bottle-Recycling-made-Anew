"use client";
import { useSyncExternalStore } from "react";

/**
 * Dataset gathering, kiosk side (user, 2026-10-12): the API says whether the
 * admin has taken this kiosk out of service, and the screen follows.
 *
 * The state is polled by KioskRoot and kept here so any page can read it. It
 * also carries `binWaitMs`: how long the deposit screen should wait for the
 * board's bin verdict, which follows the admin's conveyor settings (it was a
 * hard-coded 18 s).
 */
const API = process.env.NEXT_PUBLIC_API_URL ?? "";

export interface DatasetState {
  /** The first answer has arrived. Until then nothing may redirect. */
  known: boolean;
  active: boolean;
  closing: boolean;
  sessionId: number | null;
  segmentS: number;
  binWaitMs: number;
}

const DEFAULT_BIN_WAIT_MS = 18_000;

let state: DatasetState = {
  known: false,
  active: false,
  closing: false,
  sessionId: null,
  segmentS: 600,
  binWaitMs: DEFAULT_BIN_WAIT_MS,
};
const listeners = new Set<() => void>();

export const datasetStore = {
  get: () => state,
  subscribe: (fn: () => void) => {
    listeners.add(fn);

    return () => {
      listeners.delete(fn);
    };
  },
  set: (next: DatasetState) => {
    const same =
      next.known === state.known &&
      next.active === state.active &&
      next.closing === state.closing &&
      next.sessionId === state.sessionId &&
      next.segmentS === state.segmentS &&
      next.binWaitMs === state.binWaitMs;

    if (same) return;
    state = next;
    listeners.forEach((l) => l());
  },
};

export function useDatasetState(): DatasetState {
  return useSyncExternalStore(
    datasetStore.subscribe,
    datasetStore.get,
    datasetStore.get,
  );
}

/** For timers created outside React. */
export const getBinWaitMs = () => state.binWaitMs;

export async function pollDatasetState(kioskId: number): Promise<void> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);

  try {
    const r = await fetch(`${API}/api/dataset/state?kiosk_id=${kioskId}`, {
      cache: "no-store",
      signal: ctl.signal,
    });

    if (!r.ok) return;
    const b = (await r.json()) as {
      active: boolean;
      closing: boolean;
      session_id: number | null;
      segment_s?: number;
      bin_wait_ms?: number;
    };

    datasetStore.set({
      known: true,
      active: b.active,
      closing: b.closing,
      sessionId: b.session_id,
      segmentS: b.segment_s ?? 600,
      binWaitMs: b.bin_wait_ms ?? DEFAULT_BIN_WAIT_MS,
    });
  } catch {
    // A missed poll changes nothing: the screen keeps what it last knew.
  } finally {
    clearTimeout(timer);
  }
}

// ── recorder endpoints ───────────────────────────────────────────────────────
export const datasetApi = {
  claim: async (kioskId: number, clientId: string) => {
    const r = await fetch(`${API}/api/dataset/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kiosk_id: kioskId, client_id: clientId }),
    });

    if (!r.ok) return { ok: false as const, status: r.status };
    const b = (await r.json()) as {
      session_id: number;
      upload_token: string;
      segment_s: number;
    };

    return {
      ok: true as const,
      sessionId: b.session_id,
      token: b.upload_token,
      segmentS: b.segment_s,
    };
  },

  chunk: async (
    sessionId: number,
    token: string,
    video: number,
    offset: number,
    blob: Blob,
  ) => {
    const r = await fetch(
      `${API}/api/dataset/${sessionId}/chunk?video=${video}&offset=${offset}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/octet-stream",
        },
        body: blob,
      },
    );
    const b = (await r.json().catch(() => ({}))) as { size?: number };

    return { status: r.status, ok: r.ok, size: b.size ?? offset + blob.size };
  },

  finish: async (
    sessionId: number,
    token: string,
    body: { video?: number; done?: boolean },
  ) => {
    const r = await fetch(`${API}/api/dataset/${sessionId}/finish`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    return { status: r.status, ok: r.ok };
  },
};
