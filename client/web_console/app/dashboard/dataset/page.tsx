"use client";
import type { DatasetOverview, DatasetSession } from "@/lib/api";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Button,
  NumberInput,
  Skeleton,
  Switch,
  TextInput,
  Textarea,
} from "@mantine/core";
import { Download, Play, RefreshCw, Square, Trash2 } from "lucide-react";

import s from "./dataset.module.css";

import { PageBody, PageHeader } from "@/components/admin/PageHeader";
import { EmptyScene, StatusPill } from "@/components/admin/primitives";
import { admin, apiUrl, errorText } from "@/lib/api";
import {
  formatBytes,
  formatDuration,
  shortDateTime,
  type Tone,
} from "@/lib/format";
import { addToast } from "@/lib/toast";
import { useNow } from "@/lib/useNow";

/**
 * Dataset gathering (user, 2026-10-12). Start takes the kiosk out of service,
 * runs the belt and records one uncut video from the kiosk's camera; Stop cuts
 * it into frames and zips them. The table below is every run there has been.
 */

const STATUS: Record<DatasetSession["status"], { tone: Tone; label: string }> = {
  recording: { tone: "warn", label: "Recording" },
  processing: { tone: "warn", label: "Cutting frames" },
  ready: { tone: "ok", label: "Ready" },
  failed: { tone: "bad", label: "Failed" },
};

export default function DatasetPage() {
  const [data, setData] = useState<DatasetOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const now = useNow(1000);

  const load = useCallback(() => {
    admin
      .dataset()
      .then((d) => {
        setData(d);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, []);

  useEffect(load, [load]);

  // Fast while something is happening, slow when nothing is.
  const busy =
    !!data?.active || data?.sessions.some((x) => x.status === "processing");

  useEffect(() => {
    const id = setInterval(load, busy ? 3000 : 20000);

    return () => clearInterval(id);
  }, [load, busy]);

  return (
    <>
      <PageHeader
        actions={
          <Button
            leftSection={<RefreshCw size={16} strokeWidth={1.75} />}
            size="md"
            variant="default"
            onClick={load}
          >
            Refresh
          </Button>
        }
        description="Take the kiosk out of service, record bottles on the belt, and download the frames."
        title="Dataset gathering"
      />
      <PageBody>
        {failed && !data ? (
          <EmptyScene
            action={<Button onClick={load}>Try again</Button>}
            title="We couldn't reach dataset gathering."
          >
            The server didn&apos;t answer. Try again in a moment.
          </EmptyScene>
        ) : !data ? (
          <>
            <Skeleton height={260} mb={20} radius="lg" />
            <Skeleton height={240} radius="lg" />
          </>
        ) : (
          <>
            {!data.ffmpeg.ok && (
              <p className={s.warning} role="alert">
                ffmpeg is not installed on the server, so frames cannot be cut
                and a session cannot start. Install it, or set FFMPEG_PATH.
              </p>
            )}
            {data.free_gb !== null && data.free_gb < 20 && (
              <p className={s.warning} role="alert">
                Only {data.free_gb} GB is free where datasets are stored. A long
                recording can use several GB.
              </p>
            )}

            {data.active ? (
              <Running data={data} now={now} onChange={load} />
            ) : (
              <StartForm data={data} onChange={load} />
            )}

            <History data={data} onChange={load} />
          </>
        )}
      </PageBody>
    </>
  );
}

// ── Start ─────────────────────────────────────────────────────────────────────

function StartForm({
  data,
  onChange,
}: {
  data: DatasetOverview;
  onChange: () => void;
}) {
  const [kioskId, setKioskId] = useState<number | null>(
    data.kiosks[0]?.id ?? null,
  );
  const [label, setLabel] = useState("");
  const [notes, setNotes] = useState("");
  const [fps, setFps] = useState<number | "">(data.defaults.fps);
  const [conveyor, setConveyor] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const startRef = useRef<HTMLButtonElement>(null);

  const ok = kioskId !== null && label.trim().length > 0 && fps !== "" && data.ffmpeg.ok;

  const start = async () => {
    if (!ok) return;
    setBusy(true);
    try {
      await admin.startDataset({
        kiosk_id: kioskId!,
        label: label.trim(),
        notes: notes.trim() || undefined,
        fps: Number(fps),
        conveyor,
      });
      addToast({
        title: "Dataset gathering started",
        description: "The kiosk is out of service. Its screen starts recording in a few seconds.",
        color: "success",
      });
      onChange();
    } catch (e) {
      addToast({
        title: "Could not start",
        description: errorText(e, "The server refused to start a session."),
        color: "danger",
      });
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Start a session" className={s.card}>
      <h2 className={s.cardTitle}>Start a session</h2>
      <p className={s.cardBlurb}>
        The kiosk shows &ldquo;unavailable&rdquo;, anyone using it is signed
        out, and its camera records one video without cutting it until you stop.
      </p>

      <div className={s.form}>
        <TextInput
          description="What is on the belt. It names the download."
          label="What are you collecting?"
          maxLength={120}
          placeholder="e.g. 500 mL clear bottles, belt at 60%"
          size="md"
          value={label}
          onChange={(e) => setLabel(e.currentTarget.value)}
        />
        <Textarea
          autosize
          label="Notes (optional)"
          maxLength={1000}
          minRows={2}
          size="md"
          value={notes}
          onChange={(e) => setNotes(e.currentTarget.value)}
        />
        <div className={s.formRow}>
          {data.kiosks.length > 1 && (
            <label className={s.select}>
              <span>Kiosk</span>
              <select
                value={kioskId ?? ""}
                onChange={(e) => setKioskId(Number(e.target.value))}
              >
                {data.kiosks.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <NumberInput
            decimalScale={1}
            description="Pictures kept from every second of video."
            label="Frames per second"
            max={10}
            min={0.2}
            size="md"
            step={0.5}
            value={fps}
            w={210}
            onChange={(v) => setFps(v === "" ? "" : Number(v))}
          />
          <Switch
            checked={conveyor}
            description="Off if you feed bottles by hand."
            label="Run the conveyor"
            size="md"
            onChange={(e) => setConveyor(e.currentTarget.checked)}
          />
        </div>
      </div>

      {confirm ? (
        <div className={s.confirm} role="alert">
          <p>
            {conveyor
              ? "The kiosk goes out of service and the belt starts running now. Keep hands clear of it."
              : "The kiosk goes out of service now."}
          </p>
          <Button
            color="gray"
            disabled={busy}
            size="md"
            variant="default"
            onClick={() => setConfirm(false)}
          >
            Cancel
          </Button>
          <Button
            leftSection={<Play size={16} strokeWidth={1.75} />}
            loading={busy}
            size="md"
            onClick={() => void start()}
          >
            Start now
          </Button>
        </div>
      ) : (
        <div className={s.actions}>
          <Button
            ref={startRef}
            disabled={!ok}
            leftSection={<Play size={16} strokeWidth={1.75} />}
            size="md"
            onClick={() => setConfirm(true)}
          >
            Start gathering
          </Button>
        </div>
      )}
    </section>
  );
}

// ── Running ───────────────────────────────────────────────────────────────────

function Running({
  data,
  now,
  onChange,
}: {
  data: DatasetOverview;
  now: number;
  onChange: () => void;
}) {
  const a = data.active!;
  const [busy, setBusy] = useState(false);
  const elapsed = (now - new Date(a.started_at).getTime()) / 1000;
  const live = a.live;
  const connected = !!live?.recorder_connected;
  const limit = data.defaults.max_minutes * 60;

  const stop = async () => {
    setBusy(true);
    try {
      await admin.stopDataset(a.kiosk_id);
      addToast({
        title: "Stopping",
        description: "The kiosk is sending the last of the video, then the frames are cut.",
        color: "success",
      });
      onChange();
    } catch (e) {
      addToast({
        title: "Could not stop",
        description: errorText(e, "The server did not accept that."),
        color: "danger",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Session in progress" className={s.live} data-ok={connected || undefined}>
      <div className={s.liveHead}>
        <span aria-hidden className={s.rec} data-on={connected || undefined} />
        <div>
          <p className={s.liveKicker}>
            {live?.closing ? "Finishing up" : connected ? "Recording" : "Waiting for the kiosk screen"}
          </p>
          <h2 className={s.liveTitle}>{a.label}</h2>
        </div>
        <p className={`${s.clock} ec-num`}>{formatDuration(elapsed)}</p>
      </div>

      <dl className={s.facts}>
        <div>
          <dt>Camera</dt>
          <dd>
            {connected
              ? "Connected, video arriving"
              : live?.recorder_last_seen_s != null
                ? `Silent for ${live.recorder_last_seen_s} s`
                : "Not started yet"}
          </dd>
        </div>
        <div>
          <dt>Received</dt>
          <dd className="ec-num">{formatBytes(a.video_bytes)}</dd>
        </div>
        <div>
          <dt>Belt</dt>
          <dd>{a.conveyor ? "Running (renewed every 45 s)" : "Not used"}</dd>
        </div>
        <div>
          <dt>Frames kept</dt>
          <dd className="ec-num">{a.fps} per second</dd>
        </div>
        <div>
          <dt>Stops by itself</dt>
          <dd>after {formatDuration(limit)}</dd>
        </div>
      </dl>

      {!connected && !live?.closing && elapsed > 30 && (
        <p className={s.warning} role="alert">
          The kiosk screen has not started recording. Check that the kiosk PC is on, its
          browser is open, and the camera is plugged in. The belt stops by itself if no
          video arrives.
        </p>
      )}

      <div className={s.actions}>
        <Button
          color="red"
          disabled={!!live?.closing}
          leftSection={<Square size={16} strokeWidth={1.75} />}
          loading={busy}
          size="md"
          onClick={() => void stop()}
        >
          Stop and make the dataset
        </Button>
      </div>
    </section>
  );
}

// ── History ───────────────────────────────────────────────────────────────────

function History({
  data,
  onChange,
}: {
  data: DatasetOverview;
  onChange: () => void;
}) {
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [workingId, setWorkingId] = useState<number | null>(null);
  const rows = data.sessions;

  const download = async (id: number) => {
    setWorkingId(id);
    try {
      const { path } = await admin.datasetLink(id);

      // The browser opens the link itself so a large zip streams to disk
      // instead of being held in memory.
      window.location.href = apiUrl(path);
    } catch (e) {
      addToast({
        title: "Could not make a download link",
        description: errorText(e, "Try again in a moment."),
        color: "danger",
      });
    } finally {
      setWorkingId(null);
    }
  };

  const recut = async (id: number, fps: number) => {
    setWorkingId(id);
    try {
      await admin.reprocessDataset(id);
      addToast({ title: "Cutting the frames again", description: `At ${fps} per second.`, color: "success" });
      onChange();
    } catch (e) {
      addToast({ title: "Could not start", description: errorText(e, "Try again."), color: "danger" });
    } finally {
      setWorkingId(null);
    }
  };

  const remove = async (id: number) => {
    setWorkingId(id);
    try {
      await admin.deleteDataset(id);
      setConfirmId(null);
      onChange();
    } catch (e) {
      addToast({ title: "Could not delete", description: errorText(e, "Try again."), color: "danger" });
    } finally {
      setWorkingId(null);
    }
  };

  return (
    <section aria-label="Every dataset gathered" className={s.card}>
      <h2 className={s.cardTitle}>History</h2>
      <p className={s.cardBlurb}>
        Every run, newest first.
        {data.free_gb !== null && <> {data.free_gb} GB free on the server.</>}
      </p>

      {rows.length === 0 ? (
        <EmptyScene title="No datasets yet.">
          When you start and stop a session it will be listed here, ready to download.
        </EmptyScene>
      ) : (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>#</th>
                <th>What</th>
                <th>Started</th>
                <th>Length</th>
                <th>Frames</th>
                <th>Size</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const st = STATUS[r.status];
                const working = workingId === r.id;

                return (
                  <tr key={r.id}>
                    <td className="ec-num">{r.id}</td>
                    <td>
                      <p className={s.what}>{r.label}</p>
                      <p className={s.sub}>
                        {r.fps} fps · {r.conveyor ? "belt on" : "belt off"}
                        {r.notes ? ` · ${r.notes}` : ""}
                      </p>
                      {r.error && <p className={s.err}>{r.error}</p>}
                    </td>
                    <td>{shortDateTime(r.started_at)}</td>
                    <td className="ec-num">{formatDuration(r.duration_s)}</td>
                    <td className="ec-num">
                      {r.status === "ready" ? r.frame_count.toLocaleString() : "-"}
                    </td>
                    <td className="ec-num">
                      {r.status === "ready"
                        ? formatBytes(r.zip_bytes)
                        : formatBytes(r.video_bytes)}
                      {r.status !== "ready" && r.video_bytes > 0 ? " video" : ""}
                    </td>
                    <td>
                      <StatusPill tone={st.tone}>{st.label}</StatusPill>
                    </td>
                    <td>
                      {confirmId === r.id ? (
                        <span className={s.rowActions}>
                          <span className={s.sure}>Delete it for good?</span>
                          <Button
                            color="red"
                            loading={working}
                            size="xs"
                            onClick={() => void remove(r.id)}
                          >
                            Delete
                          </Button>
                          <Button
                            color="gray"
                            size="xs"
                            variant="default"
                            onClick={() => setConfirmId(null)}
                          >
                            Keep
                          </Button>
                        </span>
                      ) : (
                        <span className={s.rowActions}>
                          {r.status === "ready" && (
                            <Button
                              leftSection={<Download size={14} strokeWidth={1.75} />}
                              loading={working}
                              size="xs"
                              onClick={() => void download(r.id)}
                            >
                              Download zip
                            </Button>
                          )}
                          {(r.status === "ready" || r.status === "failed") && (
                            <Button
                              disabled={working}
                              size="xs"
                              variant="default"
                              onClick={() => void recut(r.id, r.fps)}
                            >
                              Cut again
                            </Button>
                          )}
                          {(r.status === "ready" || r.status === "failed") && (
                            <Button
                              aria-label={`Delete dataset ${r.id}`}
                              color="red"
                              size="xs"
                              variant="subtle"
                              onClick={() => setConfirmId(r.id)}
                            >
                              <Trash2 size={15} strokeWidth={1.75} />
                            </Button>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
