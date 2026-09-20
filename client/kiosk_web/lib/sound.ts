"use client";
import { useCallback, useEffect, useState } from "react";

/**
 * The kiosk's sound setting, set on /diag and read by whatever plays audio
 * (brief 16 §3.5 V3: the voice lines and event clips). It lives here so the
 * setting exists before the clips do - a machine in a quiet room has to be
 * mutable the day the sound lands, not a release later.
 *
 * localStorage, deliberately, not sessionStorage: this is the MACHINE's
 * setting, made by whoever installed it, and it must survive a visit ending,
 * a reload and a power cut. It is per browser profile, which on the kiosk PC
 * is the one Edge profile the autorun opens (ops/kiosk_autorun.ps1).
 *
 * Every read and write is wrapped: a kiosk browser with site data blocked
 * would otherwise throw on a property access and take the page down with it.
 */

const KEY = "kiosk.sound";
/** Sound OFF until someone turns it on: a machine that starts talking after a reboot in an empty room is worse than a silent one. */
const DEFAULT: SoundSetting = { muted: true, volume: 0.6 };

export interface SoundSetting {
  muted: boolean;
  /** 0..1, applied to every clip's own gain. */
  volume: number;
}

export function readSound(): SoundSetting {
  if (typeof window === "undefined") return DEFAULT;
  try {
    const raw = window.localStorage.getItem(KEY);

    if (!raw) return DEFAULT;
    const v = JSON.parse(raw) as Partial<SoundSetting>;

    return {
      muted: typeof v.muted === "boolean" ? v.muted : DEFAULT.muted,
      volume:
        typeof v.volume === "number" && v.volume >= 0 && v.volume <= 1
          ? v.volume
          : DEFAULT.volume,
    };
  } catch {
    return DEFAULT;
  }
}

export function writeSound(s: SoundSetting): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
    window.dispatchEvent(new CustomEvent("kiosk-sound", { detail: s }));
  } catch {
    /* a browser with site data blocked still has to render /diag */
  }
}

/**
 * The setting, live. Starts from the default so the server and the first
 * client render agree (reading storage during render was a real hydration
 * mismatch on /auth/linked), then fills in from storage on mount.
 */
export function useSound(): [SoundSetting, (next: SoundSetting) => void] {
  const [sound, setSound] = useState<SoundSetting>(DEFAULT);

  useEffect(() => {
    setSound(readSound());
    const onChange = (e: Event) =>
      setSound((e as CustomEvent<SoundSetting>).detail);

    window.addEventListener("kiosk-sound", onChange);

    return () => window.removeEventListener("kiosk-sound", onChange);
  }, []);

  const set = useCallback((next: SoundSetting) => {
    setSound(next);
    writeSound(next);
  }, []);

  return [sound, set];
}
