"use client";
import type { ConveyorField, ConveyorView } from "@/lib/api";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, NumberInput, Skeleton } from "@mantine/core";
import { RotateCcw, Save } from "lucide-react";

import s from "./conveyor.module.css";

import { PageBody, PageHeader } from "@/components/admin/PageHeader";
import { EmptyScene, StatusPill } from "@/components/admin/primitives";
import { admin, errorText } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { addToast } from "@/lib/toast";
import { useNow } from "@/lib/useNow";

/**
 * Conveyor configuration (user, 2026-10-12): how long the belt runs, waits and
 * gives bottles back. Times are typed in SECONDS; the board takes milliseconds,
 * and the conversion lives here and nowhere else.
 */

const GROUPS: Array<{
  id: ConveyorField["group"];
  title: string;
  blurb: string;
}> = [
  {
    id: "scanning",
    title: "Scanning a bottle",
    blurb:
      "A bottle is moved a little at a time so the camera can look at it while it is still.",
  },
  {
    id: "accepted",
    title: "When a bottle is accepted",
    blurb:
      "The belt carries it to the bin and the bin sensors watch for it to land.",
  },
  {
    id: "rejected",
    title: "When a bottle is rejected",
    blurb: "The belt runs backwards until the slot sensor sees it has left.",
  },
  {
    id: "speeds",
    title: "Belt speeds",
    blurb: "Motor power in each situation. Below 20% the motor stalls.",
  },
];

const isTime = (f: ConveyorField) => f.unit === "ms";
const toShown = (f: ConveyorField, v: number) => (isTime(f) ? v / 1000 : v);
const fromShown = (f: ConveyorField, v: number) =>
  isTime(f) ? Math.round(v * 1000) : Math.round(v);
const shownUnit = (f: ConveyorField) => (f.unit === "%" ? "%" : "s");

type Draft = Record<string, number | "">;

export default function ConveyorPage() {
  const [view, setView] = useState<ConveyorView | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const savedAt = useRef(0);
  const now = useNow(5000);

  const adopt = useCallback((v: ConveyorView, keepDraft = false) => {
    setView(v);
    if (!keepDraft) {
      setDraft(
        Object.fromEntries(v.fields.map((f) => [f.id, toShown(f, f.value)])),
      );
    }
  }, []);

  const load = useCallback(() => {
    setFailed(false);
    admin
      .conveyor()
      .then((v) => adopt(v))
      .catch(() => setFailed(true));
  }, [adopt]);

  useEffect(load, [load]);

  /** What the draft would send, in the board's units; null while a box is empty. */
  const values = useMemo(() => {
    if (!view) return null;
    const out: Record<string, number> = {};

    for (const f of view.fields) {
      const d = draft[f.id];

      if (d === "" || d === undefined) return null;
      out[f.id] = fromShown(f, d);
    }

    return out;
  }, [view, draft]);

  const dirty =
    !!view && !!values && view.fields.some((f) => values[f.id] !== f.value);

  const save = async (reset = false) => {
    if (!view || (!reset && !values)) return;
    setSaving(true);
    setErrors({});
    try {
      savedAt.current = Date.now();
      adopt(await admin.saveConveyor(reset ? {} : values!, reset));
      addToast({
        title: reset ? "Back to the factory settings" : "Saved",
        description: "Sent to the kiosk. It confirms below in a moment.",
        color: "success",
      });
      // The board answers within a couple of seconds; watch for its echo.
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const v = await admin.conveyor();

        adopt(v);
        if (v.boards.every((b) => (b.applied?.at ?? 0) > savedAt.current)) {
          break;
        }
      }
    } catch (e) {
      const body = (e as { body?: { errors?: Record<string, string> } }).body;

      setErrors(body?.errors ?? {});
      addToast({
        title: "Not saved",
        description: errorText(e, "The server did not accept those values."),
        color: "danger",
      });
    } finally {
      setSaving(false);
    }
  };

  // The scan cycle, drawn: how much of it is the belt moving.
  const scan = values?.scan_ms ?? view?.fields.find((f) => f.id === "scan_ms")?.value ?? 2000;
  const nudge = values?.nudge_ms ?? view?.fields.find((f) => f.id === "nudge_ms")?.value ?? 300;
  const movePct = Math.min(100, Math.max(0, (nudge / scan) * 100));

  return (
    <>
      <PageHeader
        description="How long the belt runs, waits and gives bottles back."
        title="Conveyor"
      />
      <PageBody>
        {failed && !view ? (
          <EmptyScene
            action={<Button onClick={load}>Try again</Button>}
            title="We couldn't reach the conveyor settings."
          >
            The server didn&apos;t answer. Try again in a moment.
          </EmptyScene>
        ) : !view ? (
          <>
            <Skeleton height={88} mb={16} radius="lg" />
            <Skeleton height={420} radius="lg" />
          </>
        ) : (
          <>
            {view.boards.map((b) => {
              const a = b.applied;
              const tone = !a
                ? "muted"
                : a.clamped || a.matches === false
                  ? "warn"
                  : "ok";

              return (
                <section
                  key={b.kiosk_id}
                  aria-label={`${b.kiosk_name} controller`}
                  className={s.board}
                  data-tone={tone}
                >
                  <div>
                    <p className={s.boardName}>{b.kiosk_name}</p>
                    <p className={s.boardLine}>
                      {!a
                        ? "The controller has not confirmed any settings since the server started. It does whenever it restarts, and right after you save."
                        : a.clamped
                          ? "The controller kept a value inside its own safe range, so it is not using exactly what is set below."
                          : a.matches === false
                            ? "The controller is using different values from the ones below. Save to send them again."
                            : "The controller confirmed it is using the values below."}
                    </p>
                  </div>
                  <StatusPill tone={tone}>
                    {a ? `Confirmed ${timeAgo(new Date(a.at).toISOString(), now)}` : "Waiting"}
                  </StatusPill>
                </section>
              );
            })}

            {GROUPS.map((g) => {
              const fields = view.fields.filter((f) => f.group === g.id);

              return (
                <section key={g.id} className={s.card}>
                  <h2 className={s.cardTitle}>{g.title}</h2>
                  <p className={s.cardBlurb}>{g.blurb}</p>

                  {g.id === "scanning" && (
                    <div
                      aria-label={`Each cycle: ${(nudge / 1000).toFixed(1)} seconds moving, ${((scan - nudge) / 1000).toFixed(1)} seconds still`}
                      className={s.cycle}
                      role="img"
                    >
                      <div className={s.cycleBar}>
                        <span
                          className={s.cycleMove}
                          style={{ width: `${movePct}%` }}
                        />
                      </div>
                      <p className={s.cycleText}>
                        <b>{(nudge / 1000).toFixed(1)} s</b> moving ·{" "}
                        <b>{(Math.max(0, scan - nudge) / 1000).toFixed(1)} s</b>{" "}
                        still for the camera
                      </p>
                    </div>
                  )}

                  {fields.map((f) => (
                    <div key={f.id} className={s.row}>
                      <div className={s.rowText}>
                        <label className={s.rowLabel} htmlFor={`f-${f.id}`}>
                          {f.label}
                        </label>
                        <p className={s.rowHelp}>{f.help}</p>
                        {errors[f.id] && (
                          <p className={s.rowError} role="alert">
                            {errors[f.id]}
                          </p>
                        )}
                      </div>
                      <div className={s.rowInput}>
                        <NumberInput
                          decimalScale={isTime(f) ? 1 : 0}
                          error={!!errors[f.id]}
                          id={`f-${f.id}`}
                          max={toShown(f, f.max)}
                          min={toShown(f, f.min)}
                          rightSection={
                            <span className={s.unit}>{shownUnit(f)}</span>
                          }
                          rightSectionWidth={36}
                          size="md"
                          step={isTime(f) ? 0.1 : f.unit === "%" ? 5 : 1}
                          value={draft[f.id] ?? ""}
                          onChange={(v) =>
                            setDraft((d) => ({
                              ...d,
                              [f.id]: v === "" ? "" : Number(v),
                            }))
                          }
                        />
                        <p className={s.range}>
                          {toShown(f, f.min)}–{toShown(f, f.max)}{" "}
                          {shownUnit(f)} · factory {toShown(f, f.default)}
                        </p>
                      </div>
                    </div>
                  ))}

                  {g.id === "accepted" && (
                    <p className={s.derived}>
                      The kiosk screen waits up to{" "}
                      <b>{(view.bin_wait_ms / 1000).toFixed(0)} s</b> for the
                      controller&apos;s verdict before it gives up, worked out
                      from the three times above.
                    </p>
                  )}
                </section>
              );
            })}

            {errors._ && (
              <p className={s.formError} role="alert">
                {errors._}
              </p>
            )}

            <div className={s.bar}>
              <p className={s.barText}>
                {dirty
                  ? "You have changes that are not sent yet."
                  : "Nothing to send. These are the values in use."}
              </p>
              <Button
                color="gray"
                disabled={saving}
                leftSection={<RotateCcw size={16} strokeWidth={1.75} />}
                size="md"
                variant="default"
                onClick={() => void save(true)}
              >
                Factory settings
              </Button>
              <Button
                disabled={!dirty || saving}
                leftSection={<Save size={16} strokeWidth={1.75} />}
                loading={saving}
                size="md"
                onClick={() => void save(false)}
              >
                Save and send to the kiosk
              </Button>
            </div>
          </>
        )}
      </PageBody>
    </>
  );
}
