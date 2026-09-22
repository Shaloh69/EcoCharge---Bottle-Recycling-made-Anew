"use client";
import { useEffect, useRef, useState } from "react";
import { Button, Select, Skeleton } from "@mantine/core";
import Link from "next/link";

import s from "./charging.module.css";

import { admin, type ChargingSession } from "@/lib/api";
import { shortDateTime } from "@/lib/format";
import { addToast } from "@/lib/toast";
import { useRefocusGuard } from "@/lib/useRefocusGuard";
import { useSort, type SortableColumn } from "@/lib/useSort";
import { PageBody, PageHeader } from "@/components/admin/PageHeader";
import { EmptyScene, StatusPill } from "@/components/admin/primitives";
import { Pagination } from "@/components/admin/table/Pagination";
import {
  RecordTable,
  type RecordColumn,
} from "@/components/admin/table/RecordTable";

type StatusFilter = "all" | ChargingSession["status"];

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Every status" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
  { value: "interrupted", label: "Interrupted" },
  { value: "error", label: "Error" },
];

const STATUS_TONE: Record<
  ChargingSession["status"],
  "ok" | "warn" | "bad" | "muted"
> = {
  active: "ok",
  completed: "muted",
  interrupted: "warn",
  error: "bad",
};

function formatSeconds(sec: number) {
  if (!sec || sec <= 0) return "—";
  const mins = Math.round(sec / 60);

  if (mins < 60) return `${mins} min`;

  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

const columns: SortableColumn<ChargingSession>[] = [
  { key: "started", sortValue: (c) => new Date(c.started_at).getTime() },
  { key: "port", sortValue: (c) => c.port_number },
  { key: "duration", sortValue: (c) => c.duration_seconds },
  { key: "credits", sortValue: (c) => c.credits_used },
];

export default function ChargingPage() {
  const [page, setPage] = useState(1);
  const [shownPage, setShownPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [sessions, setSessions] = useState<ChargingSession[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<StatusFilter>("all");
  const firstLoadRetryRef = useRef<HTMLButtonElement>(null);
  const inlineRetryRef = useRef<HTMLButtonElement>(null);
  const showAllRef = useRef<HTMLButtonElement>(null);
  const { armIfFocused, landIfStranded } = useRefocusGuard();

  const load = (p: number, st: StatusFilter) => {
    setLoading(true);
    setFailed(false);
    admin
      .charging(p, st === "all" ? undefined : st)
      .then((r) => {
        setSessions(r.items);
        setPages(Math.max(1, r.pages));
        setTotal(r.total);
        setShownPage(p);
      })
      .catch(() => {
        setFailed(true);
        addToast({ title: "Failed to load the charging log", color: "danger" });
      })
      .finally(() => setLoading(false));
  };

  // Mount only - see Deposits' note: a later page/filter change calls
  // `load` directly so a same-target retry after a failure isn't a no-op.
  useEffect(() => load(1, "all"), []);

  // Any of the three retry/reset buttons below can unmount ITSELF on a
  // successful load (the EmptyScene it sat in stops being the branch that
  // renders) - without this, focus drops to <body> (design review, 2026-09-22).
  useEffect(() => {
    if (!loading) landIfStranded();
  }, [loading]);

  const goToPage = (p: number) => {
    setPage(p);
    load(p, status);
  };
  const changeStatus = (v: string | null) => {
    const st = (v ?? "all") as StatusFilter;

    setStatus(st);
    setPage(1);
    load(1, st);
  };
  const retryFirstLoad = () => {
    armIfFocused(firstLoadRetryRef.current);
    load(page, status);
  };
  const retryInline = () => {
    armIfFocused(inlineRetryRef.current);
    load(page, status);
  };
  const showEveryStatus = () => {
    armIfFocused(showAllRef.current);
    changeStatus("all");
  };

  const { sorted, sortKey, sortDir, toggleSort } = useSort(
    sessions ?? [],
    columns,
    { key: "started", dir: "desc" },
  );

  const tableColumns: RecordColumn<ChargingSession>[] = [
    {
      key: "id",
      label: "ID",
      mono: true,
      compact: true,
      minWidth: 64,
      render: (c) => `#${c.id}`,
    },
    {
      key: "user",
      label: "User",
      minWidth: 112,
      render: (c) => (
        <span className={s.who}>{c.user?.name ?? `User #${c.user_id}`}</span>
      ),
    },
    {
      key: "kiosk",
      label: "Kiosk",
      compact: true,
      minWidth: 104,
      render: (c) => (
        <Link className={s.kioskLink} href={`/dashboard/kiosks/${c.kiosk_id}`}>
          {c.kiosk?.name ?? `Kiosk #${c.kiosk_id}`}
        </Link>
      ),
    },
    {
      key: "port",
      label: "Port",
      mono: true,
      sortable: true,
      compact: true,
      render: (c) => <span className={s.port}>Port {c.port_number}</span>,
    },
    {
      key: "started",
      label: "Started",
      sortable: true,
      minWidth: 140,
      render: (c) => shortDateTime(c.started_at),
    },
    {
      key: "duration",
      label: "Duration",
      mono: true,
      sortable: true,
      minWidth: 108,
      render: (c) => (
        <span
          className={s.duration}
          data-live={c.status === "active" || undefined}
        >
          {c.status === "active"
            ? "In progress"
            : formatSeconds(c.duration_seconds)}
        </span>
      ),
    },
    {
      key: "credits",
      label: "Credits",
      mono: true,
      sortable: true,
      render: (c) => <span className={s.credits}>{c.credits_used} min</span>,
    },
    {
      key: "status",
      label: "Status",
      minWidth: 150,
      render: (c) => (
        <StatusPill tone={STATUS_TONE[c.status]}>
          {STATUS_OPTIONS.find((o) => o.value === c.status)?.label ?? c.status}
        </StatusPill>
      ),
    },
  ];

  const filtered = status !== "all";

  return (
    <>
      <PageHeader
        description="Every charging session across the fleet, most recent first."
        title="Charging Log"
      />
      <PageBody>
        {failed && sessions === null ? (
          <EmptyScene
            action={
              <Button ref={firstLoadRetryRef} onClick={retryFirstLoad}>
                Try again
              </Button>
            }
            title="We couldn't reach the charging log."
          >
            The server didn&apos;t answer. Try again in a moment.
          </EmptyScene>
        ) : sessions === null ? (
          <Skeleton height={360} radius="lg" />
        ) : total === 0 && !filtered ? (
          <EmptyScene title="No charging sessions yet.">
            A session shows up here the moment someone plugs into a port.
          </EmptyScene>
        ) : (
          <>
            <div className={s.toolbar}>
              <Select
                aria-label="Filter by status"
                className={s.status}
                comboboxProps={{ withinPortal: true }}
                data={STATUS_OPTIONS}
                size="md"
                styles={{ input: { height: 46, fontSize: 15 } }}
                value={status}
                onChange={changeStatus}
              />
            </div>

            {(total > 0 || !filtered) && (
              <p className={s.count}>
                <span className={`${s.n} ec-num`}>{total}</span>{" "}
                {total === 1 ? "session" : "sessions"}
                {filtered
                  ? ` with status "${STATUS_OPTIONS.find((o) => o.value === status)?.label}"`
                  : " recorded"}
              </p>
            )}

            {failed && (
              <p className={s.failure} role="alert">
                We couldn&apos;t load that page, so this is the page you had
                before.{" "}
                <button
                  ref={inlineRetryRef}
                  className={s.linkButton}
                  type="button"
                  onClick={retryInline}
                >
                  Try again
                </button>
                .
              </p>
            )}

            {total === 0 ? (
              <EmptyScene
                action={
                  <Button
                    ref={showAllRef}
                    variant="default"
                    onClick={showEveryStatus}
                  >
                    Show every status
                  </Button>
                }
                title="No session has that status."
              >
                Try a different status, or look at the whole log.
              </EmptyScene>
            ) : (
              <>
                <RecordTable
                  columns={tableColumns}
                  data={sorted}
                  getRowKey={(c) => c.id}
                  sortDir={sortDir}
                  sortKey={sortKey}
                  onSort={toggleSort}
                />
                <Pagination
                  disabled={loading}
                  page={shownPage}
                  pages={pages}
                  onChange={goToPage}
                />
              </>
            )}
          </>
        )}
      </PageBody>
    </>
  );
}
