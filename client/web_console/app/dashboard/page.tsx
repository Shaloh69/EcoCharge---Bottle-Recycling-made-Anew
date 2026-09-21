"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Skeleton } from "@mantine/core";
import { RefreshCw } from "lucide-react";

import s from "./dashboard.module.css";

import { Mascot } from "@/components/admin/brand/Mascot";
import { MascotHead } from "@/components/admin/brand/MascotHead";
import { PageBody, PageHeader } from "@/components/admin/PageHeader";
import { BinMeter, StatusPill } from "@/components/admin/primitives";
import {
  useAdminEvents,
  useAdminLive,
} from "@/components/admin/shell/AdminLive";
import { addToast } from "@/lib/toast";
import { shownStatus, timeAgo, type Tone } from "@/lib/format";
import {
  admin,
  type Alert as AlertRecord,
  type Deposit,
  type Kiosk,
  type Overview,
} from "@/lib/api";

const SEVERITY: Record<AlertRecord["severity"], { tone: Tone; label: string }> =
  {
    critical: { tone: "bad", label: "Critical" },
    high: { tone: "bad", label: "High" },
    medium: { tone: "warn", label: "Medium" },
    low: { tone: "muted", label: "Low" },
  };

const KIOSK_STATUS: Record<Kiosk["status"], { tone: Tone; label: string }> = {
  online: { tone: "ok", label: "Online" },
  offline: { tone: "bad", label: "Offline" },
  error: { tone: "warn", label: "Error" },
};

/** 1240 -> "1,240"; a missing figure is a dash, never a zero. */
const n = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("en");

/** A value that flashes for 150 ms when it changes (mandate §3), not on mount. */
function Live({ value }: { value: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;

      return;
    }
    const el = ref.current;

    el?.classList.remove("ec-pulse");
    void el?.offsetWidth; // restart the animation
    el?.classList.add("ec-pulse");
  }, [value]);

  return (
    <span ref={ref} className="ec-num">
      {value}
    </span>
  );
}

function Empty({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className={s.empty}>
      <MascotHead size={56} />
      <p className={s.emptyText}>
        <strong>{title}</strong>
        {children}
      </p>
    </div>
  );
}

function Card({
  title,
  href,
  linkLabel,
  className,
  children,
}: {
  title: string;
  href?: string;
  linkLabel?: string;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className={className}>
      <div className={s.card}>
        <div className={s.cardHead}>
          <h2 className={s.cardTitle}>{title}</h2>
          {href && (
            <Link className={s.cardLink} href={href}>
              {linkLabel ?? "View all"}
            </Link>
          )}
        </div>
        {children}
      </div>
    </section>
  );
}

export default function DashboardPage() {
  const { alerts } = useAdminLive();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [kiosks, setKiosks] = useState<Kiosk[] | null>(null);
  const [deposits, setDeposits] = useState<Deposit[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Live bin levels from the feed, keyed by kiosk id; they win over the list.
  const [bins, setBins] = useState<Record<number, number | null>>({});
  // When the feed last heard from each kiosk: telemetry is proof of life, and
  // it outranks a stale `status` column (see shownStatus).
  const [seen, setSeen] = useState<Record<number, number>>({});
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);

    return () => clearInterval(id);
  }, []);

  const load = useCallback(() => {
    setFailed(false);
    Promise.allSettled([
      admin.overview().then(setOverview),
      admin.kiosks().then(setKiosks),
      admin.deposits(1).then((r) => setDeposits(r.items.slice(0, 5))),
    ]).then((results) => {
      if (results.some((r) => r.status === "rejected")) {
        setFailed(true);
        addToast({
          title: "Some of the overview didn't load",
          color: "danger",
        });
      }
    });
  }, []);

  useEffect(load, [load]);

  useAdminEvents((event) => {
    if (event.type === "telemetry" && event.kioskId != null) {
      setBins((prev) => ({
        ...prev,
        [event.kioskId!]: event.binLevel ?? null,
      }));
      setSeen((prev) => ({ ...prev, [event.kioskId!]: Date.now() }));
    }
    if (event.type === "overview") {
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              kiosks_online: event.kiosks_online ?? prev.kiosks_online,
              active_charging: event.active_charging ?? prev.active_charging,
              total_credits_earned:
                event.total_credits_earned ?? prev.total_credits_earned,
              total_deposits: event.total_deposits ?? prev.total_deposits,
              total_users: event.total_users ?? prev.total_users,
            }
          : prev,
      );
    }
  });

  // What each kiosk shows AS: silence longer than the server's own alert
  // threshold beats an "online" flag nobody has updated.
  const shown = (k: Kiosk) =>
    shownStatus(
      k.status,
      Math.max(Date.parse(k.last_seen_at) || 0, seen[k.id] ?? 0),
      now,
    );
  const total = kiosks?.length ?? 0;
  const online = kiosks
    ? kiosks.filter((k) => shown(k) === "online").length
    : 0;
  const offline = total - online;
  const open = alerts?.length ?? 0;
  const ready = overview !== null && kiosks !== null;

  const sentence = !ready
    ? "Checking the fleet…"
    : total === 0
      ? "No kiosks are registered yet."
      : offline === 0
        ? open > 0
          ? "Every kiosk is up, and something needs a look."
          : "Every kiosk is up. Nothing needs you."
        : online === 0
          ? "No kiosk is online right now."
          : `${offline} of ${total} kiosks ${offline === 1 ? "is" : "are"} offline.`;

  const stats: { label: string; value: React.ReactNode }[] = [
    { label: "Bottles deposited", value: n(overview?.total_deposits) },
    { label: "Credits earned", value: n(overview?.total_credits_earned) },
    { label: "Charging now", value: n(overview?.active_charging) },
    { label: "Users", value: n(overview?.total_users) },
  ];

  return (
    <>
      <PageHeader
        actions={
          <Button
            leftSection={<RefreshCw size={16} strokeWidth={1.75} />}
            variant="default"
            onClick={load}
          >
            Refresh
          </Button>
        }
        description="How the fleet is doing, right now."
        title="Overview"
      />

      <PageBody>
        {failed && (
          <p className={s.failure} role="alert">
            We couldn&apos;t reach the server for part of this page. What loaded
            is shown;{" "}
            <button className={s.linkButton} type="button" onClick={load}>
              try again
            </button>
            .
          </p>
        )}

        <div className={s.grid}>
          <section aria-label="Fleet status" className={s.hero}>
            <div className={s.heroCard}>
              <svg
                aria-hidden
                className={s.heroBlob}
                focusable="false"
                preserveAspectRatio="xMinYMin slice"
                viewBox="0 0 720 360"
              >
                <path d="M-40 -40 L420 -40 C450 60 380 140 290 176 C200 212 170 260 130 300 C90 340 10 330 -40 300 Z" />
              </svg>
              <div aria-hidden className={s.halo} />
              <Mascot className={`${s.mascot} ec-rise`} />

              <div className={s.heroText}>
                <p className={s.kicker}>Fleet status</p>
                <div className={s.bigNumber}>
                  {ready ? (
                    <>
                      <span className={`${s.value} ec-num`}>
                        <Live value={online} />
                      </span>
                      <span className={s.of}>
                        {total > 0
                          ? `of ${total} kiosks online`
                          : "kiosks online"}
                      </span>
                    </>
                  ) : (
                    <Skeleton height={64} width={160} />
                  )}
                </div>
                <p className={s.sentence}>{sentence}</p>
              </div>

              <div aria-hidden className={s.sheet}>
                <svg
                  focusable="false"
                  preserveAspectRatio="none"
                  viewBox="0 0 720 112"
                >
                  <path d="M0 40 C150 6 330 0 360 0 C390 0 570 6 720 40 L720 112 L0 112 Z" />
                </svg>
              </div>
              <dl className={s.stats}>
                {stats.map((st) => (
                  <div key={st.label} className={s.stat}>
                    <dt>{st.label}</dt>
                    <dd className="ec-num">
                      <Live value={st.value} />
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          <Card className={s.alerts} href="/dashboard/alerts" title="Alerts">
            {alerts === null ? (
              <Skeleton height={168} />
            ) : alerts.length === 0 ? (
              <Empty title="All quiet.">Nothing needs your attention.</Empty>
            ) : (
              <ul className={s.list}>
                {alerts.slice(0, 4).map((a, i) => (
                  <li key={`${a.kiosk_id}-${a.type}-${i}`} className={s.row}>
                    <div className={s.rowMain}>
                      <span className={`${s.rowTitle} ${s.wrap}`}>
                        {a.message}
                      </span>
                      <span className={s.rowSub}>
                        {a.kiosk_name} · {timeAgo(a.timestamp)}
                      </span>
                    </div>
                    <StatusPill tone={SEVERITY[a.severity].tone}>
                      {SEVERITY[a.severity].label}
                    </StatusPill>
                  </li>
                ))}
              </ul>
            )}
            {alerts !== null && alerts.length > 0 && (
              <Link className={s.cardAction} href="/dashboard/alerts">
                Open alerts
              </Link>
            )}
          </Card>

          <Card className={s.kiosks} href="/dashboard/kiosks" title="Kiosks">
            {kiosks === null ? (
              <Skeleton height={190} />
            ) : kiosks.length === 0 ? (
              <Empty title="No kiosks yet.">
                When a kiosk sends its first reading, it appears here.
              </Empty>
            ) : (
              <ul className={s.list}>
                {kiosks.map((k) => {
                  const level = k.id in bins ? bins[k.id] : k.bin_level;

                  return (
                    <li key={k.id}>
                      <Link
                        className={`${s.row} ${s.kioskRow}`}
                        href={`/dashboard/kiosks/${k.id}`}
                      >
                        <div className={s.rowMain}>
                          <span className={s.rowTitle}>{k.name}</span>
                          <span className={s.rowSub}>
                            {k.location || "No location"} · seen{" "}
                            {timeAgo(k.last_seen_at)}
                          </span>
                        </div>
                        <div className={s.rowSide}>
                          <div className={s.meterCell}>
                            <BinMeter level={level} />
                          </div>
                          <span className={s.pillCell}>
                            <StatusPill tone={KIOSK_STATUS[shown(k)].tone}>
                              {KIOSK_STATUS[shown(k)].label}
                            </StatusPill>
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card
            className={s.bottles}
            href="/dashboard/deposits"
            title="Recent bottles"
          >
            {deposits === null ? (
              <Skeleton height={190} />
            ) : deposits.length === 0 ? (
              <Empty title="No bottles yet.">
                The first one will show up here.
              </Empty>
            ) : (
              <ul className={s.list}>
                {deposits.map((d) => (
                  <li key={d.id} className={s.row}>
                    <div className={s.rowMain}>
                      <span className={s.rowTitle}>
                        {d.brand || "Unknown brand"}
                      </span>
                      <span className={s.rowSub}>
                        {d.volume_ml} ml · {timeAgo(d.timestamp)}
                        {d.confidence < 0.7 ? " · low confidence" : ""}
                      </span>
                    </div>
                    <span className={`${s.credits} ec-num`}>
                      +{d.credits_awarded}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </PageBody>
    </>
  );
}
