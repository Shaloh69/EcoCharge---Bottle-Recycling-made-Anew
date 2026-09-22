"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, SegmentedControl, Skeleton, TextInput } from "@mantine/core";
import { Search } from "lucide-react";
import Link from "next/link";

import s from "./sessions.module.css";

import { admin, type KioskSession } from "@/lib/api";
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

const PAGE_SIZE = 15;

type Filter = "all" | "active" | "completed";

function formatDuration(startIso: string, endIso: string | null | undefined) {
  const start = new Date(startIso).getTime();

  if (!endIso) return "In progress";
  const ms = new Date(endIso).getTime() - start;

  if (!Number.isFinite(ms) || ms < 0) return "—";
  const mins = Math.round(ms / 60000);

  if (mins < 60) return `${mins} min`;

  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

const columns: SortableColumn<KioskSession>[] = [
  { key: "started", sortValue: (s) => new Date(s.started_at).getTime() },
  {
    key: "ended",
    sortValue: (s) => (s.ended_at ? new Date(s.ended_at).getTime() : Infinity),
  },
];

export default function SessionsPage() {
  const [sessions, setSessions] = useState<KioskSession[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const searchRef = useRef<HTMLInputElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const { armIfFocused, landIfStranded } = useRefocusGuard();

  const load = () => {
    setLoading(true);
    setFailed(false);
    admin
      .sessions()
      .then((r) => setSessions(r))
      .catch(() => {
        setFailed(true);
        addToast({ title: "Failed to load sessions", color: "danger" });
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  // A successful "Try again" unmounts the EmptyScene the button sat in,
  // which would otherwise drop focus to <body> (design review, 2026-09-22).
  useEffect(() => {
    if (!loading) landIfStranded();
  }, [loading]);
  const retry = () => {
    armIfFocused(retryRef.current);
    load();
  };

  const { sorted, sortKey, sortDir, toggleSort } = useSort(
    sessions ?? [],
    columns,
    { key: "started", dir: "desc" },
  );

  const filtered = useMemo(() => {
    const q = text.trim().toLowerCase();

    return sorted.filter((sess) => {
      if (filter === "active" && sess.ended_at) return false;
      if (filter === "completed" && !sess.ended_at) return false;
      if (!q) return true;

      return (
        (sess.user?.name ?? "").toLowerCase().includes(q) ||
        (sess.user?.email ?? "").toLowerCase().includes(q) ||
        (sess.kiosk?.name ?? "").toLowerCase().includes(q)
      );
    });
  }, [sorted, filter, text]);

  useEffect(() => setPage(1), [text, filter]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const clear = () => {
    setText("");
    setFilter("all");
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  const tableColumns: RecordColumn<KioskSession>[] = [
    {
      key: "id",
      label: "ID",
      mono: true,
      compact: true,
      minWidth: 80,
      render: (sess) => `#${sess.id}`,
    },
    {
      key: "user",
      label: "User",
      minWidth: 112,
      render: (sess) => sess.user?.name ?? `User #${sess.user_id}`,
    },
    {
      key: "kiosk",
      label: "Kiosk",
      minWidth: 104,
      render: (sess) => (
        <Link
          className={s.kioskLink}
          href={`/dashboard/kiosks/${sess.kiosk_id}`}
        >
          {sess.kiosk?.name ?? `Kiosk #${sess.kiosk_id}`}
        </Link>
      ),
    },
    {
      key: "started",
      label: "Started",
      sortable: true,
      minWidth: 140,
      render: (sess) => shortDateTime(sess.started_at),
    },
    {
      key: "ended",
      label: "Ended",
      sortable: true,
      compact: true,
      minWidth: 140,
      render: (sess) => shortDateTime(sess.ended_at),
    },
    {
      key: "duration",
      label: "Duration",
      mono: true,
      minWidth: 118,
      render: (sess) => (
        <span className={s.duration} data-live={!sess.ended_at || undefined}>
          {formatDuration(sess.started_at, sess.ended_at)}
        </span>
      ),
    },
    {
      key: "status",
      label: "Status",
      minWidth: 140,
      render: (sess) => (
        <StatusPill tone={sess.ended_at ? "muted" : "ok"}>
          {sess.ended_at ? "Completed" : "Active"}
        </StatusPill>
      ),
    },
  ];

  const total = sessions?.length ?? 0;
  const isFiltered = text.trim() !== "" || filter !== "all";

  return (
    <>
      <PageHeader
        description="Every kiosk visit, most recent first."
        title="Sessions"
      />
      <PageBody>
        {failed && sessions === null ? (
          <EmptyScene
            action={
              <Button ref={retryRef} onClick={retry}>
                Try again
              </Button>
            }
            title="We couldn't reach the sessions."
          >
            The server didn&apos;t answer. Try again in a moment.
          </EmptyScene>
        ) : loading ? (
          <Skeleton height={360} radius="lg" />
        ) : total === 0 ? (
          <EmptyScene title="No sessions yet.">
            A visit shows up here the moment someone links their account at a
            kiosk.
          </EmptyScene>
        ) : (
          <>
            <div className={s.toolbar}>
              <TextInput
                ref={searchRef}
                aria-label="Filter sessions"
                className={s.search}
                leftSection={<Search size={16} strokeWidth={1.75} />}
                placeholder="Filter by user or kiosk"
                size="md"
                styles={{ input: { height: 46, fontSize: 15 } }}
                value={text}
                onChange={(e) => setText(e.currentTarget.value)}
              />
              <div className={s.segment}>
                <SegmentedControl
                  aria-label="Session status"
                  data={[
                    { value: "all", label: "All" },
                    { value: "active", label: "Active" },
                    { value: "completed", label: "Completed" },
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
                  onChange={(v) => setFilter(v as Filter)}
                />
              </div>
            </div>

            {isFiltered && (
              <p aria-live="polite" className={s.count}>
                Showing {filtered.length} of {total} sessions
              </p>
            )}

            {filtered.length === 0 ? (
              <EmptyScene
                action={
                  <Button variant="default" onClick={clear}>
                    Clear the filter
                  </Button>
                }
                title="No session matches that."
              >
                Try a different name, or look at every session.
              </EmptyScene>
            ) : (
              <>
                <RecordTable
                  columns={tableColumns}
                  data={visible}
                  getRowKey={(sess) => sess.id}
                  sortDir={sortDir}
                  sortKey={sortKey}
                  onSort={toggleSort}
                />
                <Pagination page={page} pages={pages} onChange={setPage} />
              </>
            )}
          </>
        )}
      </PageBody>
    </>
  );
}
