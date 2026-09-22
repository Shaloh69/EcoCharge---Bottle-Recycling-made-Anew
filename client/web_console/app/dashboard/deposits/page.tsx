"use client";
import { useEffect, useRef, useState } from "react";
import { Button, Skeleton } from "@mantine/core";

import s from "./deposits.module.css";

import { admin, type Deposit } from "@/lib/api";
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

const columns: SortableColumn<Deposit>[] = [
  { key: "time", sortValue: (d) => new Date(d.timestamp).getTime() },
  { key: "volume", sortValue: (d) => d.volume_ml },
  { key: "confidence", sortValue: (d) => d.confidence },
  { key: "credits", sortValue: (d) => d.credits_awarded },
];

function conditionLabel(condition: string | null | undefined) {
  if (condition === "perfect") return { label: "Perfect", tone: "ok" as const };
  if (condition === "imperfect")
    return { label: "Imperfect", tone: "warn" as const };

  return { label: "Not judged", tone: "muted" as const };
}

export default function DepositsPage() {
  // `page` is the page being REQUESTED (drives the fetch below); `shownPage`
  // only moves once that fetch actually lands, alongside the rows it
  // brought. Without the split, a failed page turn left `page` pointing at
  // the page that failed while `deposits` still held the old one's rows -
  // the footer would claim "Page 2 of 3" over page 1's data.
  const [page, setPage] = useState(1);
  const [shownPage, setShownPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [deposits, setDeposits] = useState<Deposit[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const firstLoadRetryRef = useRef<HTMLButtonElement>(null);
  const inlineRetryRef = useRef<HTMLButtonElement>(null);
  const { armIfFocused, landIfStranded } = useRefocusGuard();

  const load = (p: number) => {
    setLoading(true);
    setFailed(false);
    admin
      .deposits(p)
      .then((r) => {
        setDeposits(r.items);
        setPages(Math.max(1, r.pages));
        setTotal(r.total);
        setShownPage(p);
      })
      .catch(() => {
        setFailed(true);
        addToast({ title: "Failed to load deposits", color: "danger" });
      })
      .finally(() => setLoading(false));
  };

  // Mount only: later page turns call `load` directly (below), not through
  // this effect. Driving them off a `[page]` dependency would mean clicking
  // "Next" again after a FAILED turn is a no-op - `page` is already the
  // target, so setting it to the same value fires no re-render and no retry.

  useEffect(() => load(1), []);

  // Either retry button unmounts on a SUCCESSFUL retry (the EmptyScene it
  // sat in, or the inline failure banner) - without this, focus drops to
  // <body> (design review, 2026-09-22).
  useEffect(() => {
    if (!loading) landIfStranded();
  }, [loading]);

  const goToPage = (p: number) => {
    setPage(p);
    load(p);
  };
  const retryFirstLoad = () => {
    armIfFocused(firstLoadRetryRef.current);
    load(page);
  };
  const retryInline = () => {
    armIfFocused(inlineRetryRef.current);
    load(page);
  };

  // A client-side convenience over the rows THIS page holds - it reorders
  // what's already loaded, never claims to reorder rows the browser hasn't
  // received (same shape Sessions' Started/Ended sort uses).
  const { sorted, sortKey, sortDir, toggleSort } = useSort(
    deposits ?? [],
    columns,
    { key: "time", dir: "desc" },
  );

  const tableColumns: RecordColumn<Deposit>[] = [
    {
      key: "id",
      label: "ID",
      mono: true,
      compact: true,
      minWidth: 80,
      render: (d) => `#${d.id}`,
    },
    {
      key: "time",
      label: "Time",
      sortable: true,
      minWidth: 140,
      render: (d) => shortDateTime(d.timestamp),
    },
    {
      key: "brand",
      label: "Brand",
      minWidth: 96,
      render: (d) => <span className={s.brand}>{d.brand || "Unknown"}</span>,
    },
    {
      key: "volume",
      label: "Volume",
      mono: true,
      sortable: true,
      render: (d) => <span className={s.volume}>{d.volume_ml} ml</span>,
    },
    {
      key: "condition",
      label: "Condition",
      minWidth: 130,
      render: (d) => {
        const c = conditionLabel(d.condition);

        return <StatusPill tone={c.tone}>{c.label}</StatusPill>;
      },
    },
    {
      key: "confidence",
      label: "Confidence",
      mono: true,
      sortable: true,
      compact: true,
      render: (d) => (
        <span
          className={s.confidence}
          data-tone={d.confidence >= 0.8 ? "ok" : "warn"}
        >
          {Math.round(d.confidence * 100)}%
        </span>
      ),
    },
    {
      key: "credits",
      label: "Credits",
      mono: true,
      sortable: true,
      render: (d) => (
        <span className={s.credits}>+{d.credits_awarded} min</span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        description="Every bottle scanned and accepted, most recent first."
        title="Bottle Deposits"
      />
      <PageBody>
        {failed && deposits === null ? (
          <EmptyScene
            action={
              <Button ref={firstLoadRetryRef} onClick={retryFirstLoad}>
                Try again
              </Button>
            }
            title="We couldn't reach the deposits."
          >
            The server didn&apos;t answer. Try again in a moment.
          </EmptyScene>
        ) : deposits === null ? (
          // Only the TRUE first load shows the full skeleton. A later page
          // turn keeps the table and Pagination mounted (just re-fetching
          // behind them) - swapping to a skeleton on every turn used to
          // unmount the very Pagination button someone had just pressed,
          // which is what actually dropped keyboard focus to <body>
          // (design review, 2026-09-22 - not the disabled attribute alone).
          <Skeleton height={360} radius="lg" />
        ) : total === 0 ? (
          <EmptyScene title="No deposits yet.">
            A bottle shows up here the moment a kiosk accepts one.
          </EmptyScene>
        ) : (
          <>
            <p className={s.count}>
              <span className={`${s.n} ec-num`}>{total}</span>{" "}
              {total === 1 ? "deposit" : "deposits"} recorded
            </p>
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
            <RecordTable
              columns={tableColumns}
              data={sorted}
              getRowKey={(d) => d.id}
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
      </PageBody>
    </>
  );
}
