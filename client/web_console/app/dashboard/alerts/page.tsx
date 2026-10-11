"use client";
import type { Alert } from "@/lib/api";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Button, SegmentedControl, Skeleton, TextInput } from "@mantine/core";
import {
  ChevronRight,
  type LucideIcon,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert,
  WifiOff,
} from "lucide-react";

import s from "./alerts.module.css";

import { MascotHead } from "@/components/admin/brand/MascotHead";
import { PageBody, PageHeader } from "@/components/admin/PageHeader";
import { EmptyScene, StatusPill } from "@/components/admin/primitives";
import { useAdminLive } from "@/components/admin/shell/AdminLive";
import {
  type AlertKind,
  describeAlert,
  severityLabel,
  severityTone,
  sortAlerts,
} from "@/lib/alerts";
import { timeAgo, type Tone } from "@/lib/format";
import { useKioskFleet } from "@/lib/useKioskFleet";
import { useNow } from "@/lib/useNow";

type Filter = "all" | "offline" | "bin";

/** Below this many alerts a search box and a filter are noise, not a tool. */
const TOOLBAR_FROM = 4;

const KIND_ICON: Record<AlertKind, LucideIcon> = {
  offline: WifiOff,
  bin: Trash2,
  other: TriangleAlert,
};

export default function AlertsPage() {
  // useSearchParams needs a Suspense boundary for a static build.
  return (
    <Suspense fallback={null}>
      <Alerts />
    </Suspense>
  );
}

function Alerts() {
  const { alerts, alertsCheckedAt, alertsFailed, refreshAlerts } =
    useAdminLive();
  const fleet = useKioskFleet();
  const now = useNow();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const total = alerts?.length ?? 0;
  // A filter only counts while its controls are on screen: an alert that clears
  // must not leave a hidden filter still hiding the rest.
  const toolbar = total >= TOOLBAR_FROM;
  const rawType = params.get("type");
  const filter: Filter =
    toolbar && (rawType === "offline" || rawType === "bin") ? rawType : "all";
  const urlQuery = toolbar ? (params.get("q") ?? "") : "";
  const [text, setText] = useState(urlQuery);

  // The query as last REQUESTED, not as last committed: router.replace is async,
  // so two changes made close together would otherwise start from the old params.
  const wanted = useRef(params.toString());

  useEffect(() => {
    wanted.current = params.toString();
  }, [params]);

  const setParam = (key: string, value: string) => {
    const p = new URLSearchParams(wanted.current);

    if (!value || value === "all") p.delete(key);
    else p.set(key, value);
    const qs = p.toString();

    wanted.current = qs;
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  useEffect(() => {
    const id = setTimeout(() => {
      if (text.trim() !== urlQuery) setParam("q", text.trim());
    }, 250);

    return () => clearTimeout(id);
  }, [text]);

  useEffect(() => setText(urlQuery), [urlQuery]);

  // The tab title carries the count, because this is the page people leave open
  // in a background tab to be told when something goes wrong. The layout gives
  // the page its base title; Next writes that in a PARENT effect, which runs
  // after this one, so setting the count synchronously would be overwritten
  // whenever `total` does not change afterwards. Hence the deferral.
  useEffect(() => {
    const id = setTimeout(() => {
      document.title = `${total ? `(${total}) ` : ""}Alerts · EcoCharge Admin`;
    }, 0);

    return () => clearTimeout(id);
  }, [total]);

  const byId = useMemo(
    () => new Map((fleet.kiosks ?? []).map((k) => [k.id, k])),
    [fleet.kiosks],
  );

  const all = useMemo(() => sortAlerts(alerts ?? []), [alerts]);

  /** The kiosk list says it has never reported (`last_seen_at` is null). */
  const neverSeen = (id: number) => {
    const k = byId.get(id);

    return k !== undefined && fleet.lastSeen(k) === null;
  };

  const visible = useMemo(() => {
    const q = urlQuery.trim().toLowerCase();

    return all.filter((a) => {
      const kind = describeAlert(a).kind;

      if (filter === "offline" && kind !== "offline") return false;
      if (filter === "bin" && kind !== "bin") return false;
      if (!q) return true;

      return (
        a.kiosk_name.toLowerCase().includes(q) ||
        (byId.get(a.kiosk_id)?.location ?? "").toLowerCase().includes(q)
      );
    });
  }, [all, filter, urlQuery, byId]);

  // Mantine's `loading` disables the button the instant a click starts it, and a
  // browser drops focus to <body> the moment the focused element is disabled —
  // found by the design-review agent on this page (Refresh, and "Try again" in
  // the first-load-failure scene, which shares this same handler). Refocus once
  // the request settles, but only if focus was actually on one of these buttons
  // and the button is still there to take it back (a SUCCESSFUL "Try again"
  // unmounts the failure scene; the header's own Refresh button, always
  // mounted, is the next reasonable landing spot then).
  const [refreshing, setRefreshing] = useState(false);
  const refreshBtnRef = useRef<HTMLButtonElement>(null);
  const tryAgainBtnRef = useRef<HTMLButtonElement>(null);
  const refresh = () => {
    if (refreshing) return;
    const active = document.activeElement;
    const hadFocus =
      active === refreshBtnRef.current || active === tryAgainBtnRef.current;

    setRefreshing(true);
    void Promise.all([refreshAlerts(), fleet.reload()]).finally(() => {
      setRefreshing(false);
      if (hadFocus) {
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) {
            (tryAgainBtnRef.current ?? refreshBtnRef.current)?.focus();
          }
        });
      }
    });
  };

  const filtered = urlQuery.trim() !== "" || filter !== "all";
  const searchRef = useRef<HTMLInputElement>(null);
  // Clearing the filter unmounts the EmptyScene the "Clear the filter" button
  // sat in, which drops focus to <body> the same way. The search box is what
  // the person is left looking at, so it takes focus back.
  const clear = () => {
    setText("");
    wanted.current = "";
    router.replace(pathname, { scroll: false });
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  // ---- the alerts in one look ----------------------------------------------
  const bySeverity = ["critical", "high", "medium", "low"]
    .map((sev) => ({
      sev,
      n: all.filter((a) => a.severity === sev).length,
    }))
    .filter((c) => c.n > 0);
  const worst: Tone | undefined = bySeverity.some(
    (c) => severityTone(c.sev) === "bad",
  )
    ? "bad"
    : bySeverity.some((c) => severityTone(c.sev) === "warn")
      ? "warn"
      : undefined;

  const loadingFirst = alerts === null && !alertsFailed;
  const failedFirst = alerts === null && alertsFailed;
  const checkedIso =
    alertsCheckedAt == null ? null : new Date(alertsCheckedAt).toISOString();

  return (
    <>
      <PageHeader
        actions={
          <Button
            ref={refreshBtnRef}
            leftSection={<RefreshCw size={16} strokeWidth={1.75} />}
            loading={refreshing}
            size="md"
            styles={{ root: { height: 46 } }}
            variant="default"
            onClick={refresh}
          >
            Refresh
          </Button>
        }
        description="Anything that needs a person, worst first."
        title="Alerts"
      />

      <PageBody>
        {failedFirst ? (
          <EmptyScene
            action={
              <Button
                ref={tryAgainBtnRef}
                loading={refreshing}
                onClick={refresh}
              >
                Try again
              </Button>
            }
            title="We couldn't reach the alerts."
          >
            The server didn&apos;t answer. Try again in a moment.
          </EmptyScene>
        ) : (
          <>
            {alertsFailed && alerts !== null && (
              <p className={s.failure} role="alert">
                We couldn&apos;t refresh the alerts, so this is the last list we
                had, checked {timeAgo(checkedIso, now)}.{" "}
                <button
                  className={s.linkButton}
                  type="button"
                  onClick={refresh}
                >
                  Try again
                </button>
                .
              </p>
            )}

            {loadingFirst ? (
              <>
                <Skeleton height={136} mb={24} radius="lg" />
                <Skeleton height={232} radius="lg" />
              </>
            ) : (
              <section
                aria-label="Alerts at a glance"
                className={s.summary}
                data-clear={total === 0 || undefined}
                data-tone={worst}
              >
                <MascotHead size={total === 0 ? 112 : 80} />
                <div className={s.lead}>
                  {total === 0 ? (
                    <>
                      <p className={s.clear}>All clear.</p>
                      <p className={s.sentence}>
                        No kiosk has gone quiet, and no bin reading has reached
                        its warning level.
                      </p>
                    </>
                  ) : (
                    <>
                      <p className={s.headline}>
                        <span className={`${s.big} ec-num`}>{total}</span>{" "}
                        <span className={s.bigWords}>
                          {total === 1 ? "alert needs" : "alerts need"} a look.
                        </span>
                      </p>
                      <p className={s.sentence}>
                        Worst first. Each one clears by itself once the cause is
                        fixed.
                      </p>
                      <div className={s.chips}>
                        {bySeverity.map((c) => (
                          <StatusPill key={c.sev} tone={severityTone(c.sev)}>
                            <span className="ec-num">{c.n}</span>{" "}
                            {severityLabel(c.sev).toLowerCase()}
                          </StatusPill>
                        ))}
                      </div>
                    </>
                  )}
                </div>
                <p
                  className={s.checked}
                  data-failed={alertsFailed || undefined}
                >
                  <i aria-hidden className={s.beat} />
                  {alertsFailed
                    ? "Couldn't check"
                    : checkedIso
                      ? `Checked ${timeAgo(checkedIso, now)}`
                      : "Checking…"}
                </p>
              </section>
            )}

            {toolbar && (
              <div className={s.toolbar}>
                <TextInput
                  ref={searchRef}
                  aria-label="Filter alerts"
                  className={s.search}
                  leftSection={<Search size={16} strokeWidth={1.75} />}
                  placeholder="Filter by kiosk name or place"
                  size="md"
                  styles={{ input: { height: 46, fontSize: 15 } }}
                  value={text}
                  onChange={(e) => setText(e.currentTarget.value)}
                />
                <div className={s.segment}>
                  <SegmentedControl
                    aria-label="Kind of alert"
                    data={[
                      { value: "all", label: "All" },
                      { value: "offline", label: "Not reporting" },
                      { value: "bin", label: "Bins" },
                    ]}
                    radius="xl"
                    size="md"
                    styles={{
                      label: {
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        minHeight: 44,
                        fontSize: 15,
                      },
                    }}
                    value={filter}
                    onChange={(v) => setParam("type", v)}
                  />
                </div>
              </div>
            )}

            {filtered && toolbar && (
              <p aria-live="polite" className={s.count}>
                Showing {visible.length} of {total} alerts
              </p>
            )}

            {alerts !== null && total > 0 && visible.length === 0 ? (
              <EmptyScene
                action={
                  <Button variant="default" onClick={clear}>
                    Clear the filter
                  </Button>
                }
                title="No alert matches that."
              >
                Try a different name or place, or look at every alert.
              </EmptyScene>
            ) : visible.length > 0 ? (
              <section aria-label="Open alerts" className={s.feed} role="table">
                <div role="rowgroup">
                  <div className={s.head} role="row">
                    <span role="columnheader">Severity</span>
                    <span role="columnheader">Kiosk</span>
                    <span role="columnheader">What is wrong</span>
                    <span role="columnheader">Since</span>
                  </div>
                </div>
                <div className="ec-stagger" role="rowgroup">
                  {visible.map((a) => (
                    <AlertRow
                      key={`${a.kiosk_id}-${a.type}`}
                      alert={a}
                      location={byId.get(a.kiosk_id)?.location ?? ""}
                      neverSeen={neverSeen(a.kiosk_id)}
                      now={now}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            <dl className={s.notes}>
              <div>
                <dt>Not reporting</dt>
                <dd>A kiosk that has sent nothing for 2 minutes.</dd>
              </div>
              <div>
                <dt>Bins</dt>
                <dd>
                  A bin whose latest reading is at its warning or full level,
                  both set in <Link href="/dashboard/settings">Settings</Link>.
                  A bin with no reading is not flagged here; Kiosks shows it.
                </dd>
              </div>
              <div>
                <dt>Controller board</dt>
                <dd>
                  The board that runs the belt and sensors restarting again and
                  again (4 times in 10 minutes), or gone from the kiosk PC
                  altogether. Both usually mean a wiring or power fault.
                </dd>
              </div>
              <div>
                <dt>No dismiss button</dt>
                <dd>
                  An alert is worked out fresh each time, so it leaves on its
                  own when the cause does.
                </dd>
              </div>
            </dl>
          </>
        )}
      </PageBody>
    </>
  );
}

function AlertRow({
  alert: a,
  location,
  neverSeen,
  now,
}: {
  alert: Alert;
  location: string;
  neverSeen: boolean;
  now: number;
}) {
  const v = describeAlert(a, now, neverSeen);
  const Icon = KIND_ICON[v.kind];

  return (
    <div className={s.row} data-tone={v.tone} role="row">
      <div className={s.sev} role="cell">
        <StatusPill tone={v.tone}>{severityLabel(v.severity)}</StatusPill>
      </div>
      <div className={s.kiosk} role="cell">
        <Link
          className={s.link}
          dir="auto"
          href={`/dashboard/kiosks/${a.kiosk_id}`}
          title={a.kiosk_name}
        >
          {a.kiosk_name}
        </Link>
        <p
          className={s.sub}
          dir="auto"
          title={`#${String(a.kiosk_id).padStart(3, "0")}${location ? ` · ${location}` : ""}`}
        >
          <span className="ec-num">#{String(a.kiosk_id).padStart(3, "0")}</span>
          {location && ` · ${location}`}
        </p>
      </div>
      <div className={s.what} role="cell">
        <p className={s.title} data-tone={v.tone}>
          <Icon aria-hidden size={16} strokeWidth={1.75} />
          {v.title}
        </p>
        {v.detail && <p className={s.detail}>{v.detail}</p>}
      </div>
      <div className={s.since} role="cell">
        <p className={s.when}>{v.since}</p>
        {v.at && <p className={s.at}>{v.at}</p>}
      </div>
      <ChevronRight aria-hidden className={s.go} size={18} strokeWidth={1.75} />
    </div>
  );
}
