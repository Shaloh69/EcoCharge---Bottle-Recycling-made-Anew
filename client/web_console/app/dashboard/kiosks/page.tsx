"use client";
import type { Kiosk } from "@/lib/api";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  SegmentedControl,
  Select,
  Skeleton,
  TextInput,
} from "@mantine/core";
import { ChevronRight, MapPin, RefreshCw, Search } from "lucide-react";

import s from "./kiosks.module.css";

import { MascotHead } from "@/components/admin/brand/MascotHead";
import { PageBody, PageHeader } from "@/components/admin/PageHeader";
import {
  BinMeter,
  EmptyScene,
  StatusPill,
} from "@/components/admin/primitives";
import { binTone, timeAgo, type Tone } from "@/lib/format";
import { useKioskFleet } from "@/lib/useKioskFleet";

type Filter = "all" | "online" | "offline";
type Sort = "attention" | "name" | "seen";

const STATUS: Record<Kiosk["status"], { tone: Tone; label: string }> = {
  online: { tone: "ok", label: "Online" },
  offline: { tone: "bad", label: "Offline" },
  error: { tone: "warn", label: "Error" },
};

/**
 * What the bin's number means, in words. A kiosk that is not reporting shows its
 * LAST reading as such: "Room to spare" under an offline card would be a claim
 * about a bin nobody has seen for hours.
 */
function binNote(level: number | null | undefined, reporting: boolean) {
  if (level == null) return "No reading";
  if (!reporting) return `Last reading: ${Math.round(level)}%`;
  if (level >= 95) return "Full: empty it now";
  if (level >= 80) return "Filling up";

  return "Room to spare";
}

export default function KiosksPage() {
  // useSearchParams needs a Suspense boundary for a static build.
  return (
    <Suspense fallback={null}>
      <Kiosks />
    </Suspense>
  );
}

function Kiosks() {
  const fleet = useKioskFleet();
  const { kiosks, shown, level, lastSeen } = fleet;
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // The filter lives in the URL, so Back from a kiosk returns to the same view
  // and a view can be shared.
  const filter = (params.get("status") as Filter) || "all";
  const sort = (params.get("sort") as Sort) || "attention";
  const urlQuery = params.get("q") ?? "";
  const [text, setText] = useState(urlQuery);

  // The query as last REQUESTED, not as last committed: router.replace is async, so a
  // second change made before the first lands ("All", then a sort a moment later) used to
  // start from the OLD params and quietly bring the old filter back.
  const wanted = useRef(params.toString());

  useEffect(() => {
    wanted.current = params.toString();
  }, [params]);

  const setParam = (key: string, value: string) => {
    const p = new URLSearchParams(wanted.current);

    if (
      !value ||
      value === "all" ||
      (key === "sort" && value === "attention")
    ) {
      p.delete(key);
    } else {
      p.set(key, value);
    }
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

  /** How urgently a kiosk needs a person: offline and a full bin lead. */
  const urgency = (k: Kiosk) => {
    const lv = level(k);
    const st = shown(k);
    let score = 0;

    if (st === "offline") score += 3;
    if (st === "error") score += 2;
    if (st === "online" && lv != null && Math.round(lv) >= 95) score += 3;
    else if (st === "online" && lv != null && Math.round(lv) >= 80) score += 1;

    return score;
  };

  // The ORDER is decided when the list loads, is refreshed, or the view changes,
  // not on every live tick: cards that move while someone is reading them are
  // worse than a list that is a few seconds behind. Values still update live.
  // (useMemo, not an effect that sets state: an effect leaves one render where
  // the list has loaded but the order has not, which would flash "no match".)
  const [tick, setTick] = useState(0);

  const order = useMemo(() => {
    if (!kiosks) return null;
    const q = urlQuery.trim().toLowerCase();

    return kiosks
      .filter((k) => {
        if (filter === "online" && shown(k) !== "online") return false;
        if (filter === "offline" && shown(k) === "online") return false;

        return (
          !q ||
          k.name.toLowerCase().includes(q) ||
          (k.location ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Numeric collation ("Kiosk 2" before "Kiosk 10"); and a kiosk that has
        // never reported (last_seen_at is null in the database) sorts LAST, never
        // in the middle - Date.parse(null) is NaN, which poisons a comparator.
        if (sort === "name") {
          return a.name.localeCompare(b.name, undefined, { numeric: true });
        }
        if (sort === "seen") {
          return (
            (Date.parse(lastSeen(b) ?? "") || 0) -
            (Date.parse(lastSeen(a) ?? "") || 0)
          );
        }

        return (
          urgency(b) - urgency(a) ||
          a.name.localeCompare(b.name, undefined, { numeric: true })
        );
      })
      .map((k) => k.id);
    // Deliberately NOT keyed on the live values: see the comment above.
  }, [kiosks, urlQuery, filter, sort, tick]);

  const byId = new Map((kiosks ?? []).map((k) => [k.id, k]));
  const visible = (order ?? [])
    .map((id) => byId.get(id))
    .filter((k): k is Kiosk => k !== undefined);

  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    void fleet.reload().finally(() => {
      setRefreshing(false);
      setTick((t) => t + 1);
    });
  };

  const filtered = urlQuery.trim() !== "" || filter !== "all";
  const clear = () => {
    setText("");
    wanted.current = "";
    router.replace(pathname, { scroll: false });
  };

  // ---- the fleet in one look ------------------------------------------------
  const all = kiosks ?? [];
  const total = all.length;
  const offline = all.filter((k) => shown(k) === "offline").length;
  const errored = all.filter((k) => shown(k) === "error").length;
  const full = all.filter(
    (k) => shown(k) === "online" && Math.round(level(k) ?? -1) >= 95,
  ).length;
  const filling = all.filter((k) => {
    const lv = level(k);

    return (
      shown(k) === "online" &&
      lv != null &&
      Math.round(lv) >= 80 &&
      Math.round(lv) < 95
    );
  }).length;
  const needs = all.filter((k) => urgency(k) > 0).length;
  const headline =
    total === 1
      ? needs
        ? "Your kiosk needs a look."
        : "Your kiosk is healthy."
      : needs === 0
        ? `All ${total} kiosks are healthy.`
        : needs === total
          ? `All ${total} kiosks need a look.`
          : `${needs} of ${total} kiosks need a look.`;
  const chips: { tone: Tone; n: number; label: string }[] = [
    { tone: "bad", n: offline, label: "offline" },
    { tone: "bad", n: full, label: full === 1 ? "bin full" : "bins full" },
    { tone: "warn", n: errored, label: "with an error" },
    { tone: "warn", n: filling, label: "filling up" },
    { tone: "ok", n: total - needs, label: "healthy" },
  ].filter((c) => c.n > 0) as { tone: Tone; n: number; label: string }[];

  const loadingFirst = kiosks === null && !fleet.failed;
  const failedFirst = kiosks === null && fleet.failed;

  return (
    <>
      <PageHeader
        actions={
          <Button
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
        description="Every machine in the fleet, and how it is doing."
        title="Kiosks"
      />

      <PageBody>
        {failedFirst ? (
          <EmptyScene
            action={
              <Button loading={refreshing} onClick={refresh}>
                Try again
              </Button>
            }
            title="We couldn't reach the fleet."
          >
            The server didn&apos;t send the kiosk list. Try again in a moment.
          </EmptyScene>
        ) : (
          <>
            {fleet.failed && (
              <p className={s.failure} role="alert">
                We couldn&apos;t refresh the kiosks, so this is the last list we
                had.{" "}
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

            {total > 0 && (
              <section aria-label="Fleet at a glance" className={s.summary}>
                <MascotHead size={72} />
                <div className={s.summaryText}>
                  <p className={s.headline}>{headline}</p>
                  <div className={s.chips}>
                    {chips.map((c) => (
                      <StatusPill key={c.label} tone={c.tone}>
                        <span className="ec-num">{c.n}</span> {c.label}
                      </StatusPill>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {total >= 4 && (
              <div className={s.toolbar}>
                <TextInput
                  aria-label="Filter kiosks"
                  className={s.search}
                  leftSection={<Search size={16} strokeWidth={1.75} />}
                  placeholder="Filter by name or place"
                  size="md"
                  styles={{ input: { height: 46, fontSize: 15 } }}
                  value={text}
                  onChange={(e) => setText(e.currentTarget.value)}
                />
                <div className={s.segment}>
                  <SegmentedControl
                    aria-label="Status"
                    data={[
                      { value: "all", label: "All" },
                      { value: "online", label: "Online" },
                      { value: "offline", label: "Not online" },
                    ]}
                    radius="xl"
                    size="md"
                    styles={{
                      label: {
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        minHeight: 42,
                        fontSize: 15,
                      },
                    }}
                    value={filter}
                    onChange={(v) => setParam("status", v)}
                  />
                </div>
                <Select
                  allowDeselect={false}
                  aria-label="Sort kiosks"
                  className={s.sort}
                  data={[
                    { value: "attention", label: "Needs a look first" },
                    { value: "name", label: "Name" },
                    { value: "seen", label: "Last seen" },
                  ]}
                  size="md"
                  styles={{ input: { height: 46, fontSize: 15 } }}
                  value={sort}
                  onChange={(v) => setParam("sort", v ?? "attention")}
                />
              </div>
            )}

            {filtered && total >= 4 && (
              <p aria-live="polite" className={s.count}>
                Showing {visible.length} of {total} kiosks
              </p>
            )}

            {loadingFirst ? (
              <div className={s.skeletons}>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} height={244} radius="lg" />
                ))}
              </div>
            ) : kiosks !== null && total === 0 ? (
              <EmptyScene
                action={
                  <Button
                    loading={refreshing}
                    variant="default"
                    onClick={refresh}
                  >
                    Check again
                  </Button>
                }
                title="No kiosks yet."
              >
                When a kiosk sends its first reading, it shows up here.
              </EmptyScene>
            ) : kiosks !== null && visible.length === 0 ? (
              <EmptyScene
                action={
                  <Button variant="default" onClick={clear}>
                    Clear the filter
                  </Button>
                }
                title="No kiosk matches that."
              >
                Try a different name or place, or look at every kiosk.
              </EmptyScene>
            ) : (
              <ul className={`${s.grid} ec-stagger`}>
                {visible.map((k) => {
                  const st = shown(k);
                  const lv = level(k);
                  const reporting = st !== "offline";
                  const binPct = lv == null ? null : Math.round(lv);
                  const binFlag =
                    st === "online" && binPct != null && binPct >= 95
                      ? ({ tone: "bad", label: "Bin full" } as const)
                      : st === "online" && binPct != null && binPct >= 80
                        ? ({ tone: "warn", label: "Filling up" } as const)
                        : null;
                  const tint =
                    st === "offline" || binFlag?.tone === "bad"
                      ? "bad"
                      : st === "error" || binFlag?.tone === "warn"
                        ? "warn"
                        : undefined;
                  const where = k.location || "No location";
                  // "Seen never" reads as a typo; a kiosk with no reading yet
                  // has simply never been seen.
                  const seenText = (x: Kiosk) =>
                    lastSeen(x) ? `Seen ${timeAgo(lastSeen(x))}` : "Never seen";

                  return (
                    <li key={k.id}>
                      <Link
                        aria-label={`${k.name}, ${STATUS[st].label}, ${where}. ${binNote(lv, reporting)}. ${seenText(k)}.`}
                        className={s.card}
                        data-attention={tint}
                        href={`/dashboard/kiosks/${k.id}`}
                      >
                        <div className={s.top}>
                          <span className={s.pills}>
                            <StatusPill tone={STATUS[st].tone}>
                              {STATUS[st].label}
                            </StatusPill>
                            {binFlag && (
                              <StatusPill tone={binFlag.tone}>
                                {binFlag.label}
                              </StatusPill>
                            )}
                          </span>
                          <span className={`${s.id} ec-num`}>
                            #{String(k.id).padStart(3, "0")}
                          </span>
                        </div>

                        <div>
                          <h2 className={s.name} dir="auto" title={k.name}>
                            {k.name}
                          </h2>
                          <p className={s.where}>
                            <MapPin aria-hidden size={14} strokeWidth={1.75} />
                            <span dir="auto" title={where}>
                              {where}
                            </span>
                          </p>
                        </div>

                        <div aria-hidden className={s.bin}>
                          <div className={s.binLabel}>
                            <span>Bin</span>
                          </div>
                          <BinMeter dim={!reporting} level={lv} />
                          <p
                            className={s.binNote}
                            data-tone={reporting ? binTone(lv) : "muted"}
                          >
                            {binNote(lv, reporting)}
                          </p>
                        </div>

                        <div className={s.foot}>
                          <span>{seenText(k)}</span>
                          <span className={s.open}>
                            Open
                            <ChevronRight
                              aria-hidden
                              size={14}
                              strokeWidth={2}
                            />
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </PageBody>
    </>
  );
}
