"use client";
import { useEffect, useRef, useState } from "react";
import { Button, Skeleton } from "@mantine/core";

import s from "./ml-review.module.css";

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

export default function MLReviewPage() {
  // Same requested-`page` vs `shownPage` split as Deposits: a failed page
  // turn must not leave the footer claiming a page the rows on screen don't
  // match.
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
      .mlReview(p)
      .then((r) => {
        setDeposits(r.items);
        setPages(Math.max(1, r.pages));
        setTotal(r.total);
        setShownPage(p);
      })
      .catch(() => {
        setFailed(true);
        addToast({ title: "Failed to load the review queue", color: "danger" });
      })
      .finally(() => setLoading(false));
  };

  // Mount only - see Deposits for why later turns call `load` directly
  // instead of running through a `[page]`-keyed effect.
  useEffect(() => load(1), []);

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

  const { sorted, sortKey, sortDir, toggleSort } = useSort(
    deposits ?? [],
    columns,
    { key: "confidence", dir: "asc" },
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
      compact: true,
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
      minWidth: 100,
      render: (d) => (
        <span className={s.confidence}>{Math.round(d.confidence * 100)}%</span>
      ),
    },
    {
      key: "credits",
      label: "Credits",
      mono: true,
      sortable: true,
      minWidth: 100,
      render: (d) => (
        <span className={s.credits}>+{d.credits_awarded} min</span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        description="Deposits with confidence below 70% - may need manual verification."
        title="ML Review"
      />
      <PageBody>
        {failed && deposits === null ? (
          <EmptyScene
            action={
              <Button ref={firstLoadRetryRef} onClick={retryFirstLoad}>
                Try again
              </Button>
            }
            title="We couldn't reach the review queue."
          >
            The server didn&apos;t answer. Try again in a moment.
          </EmptyScene>
        ) : deposits === null ? (
          <Skeleton height={360} radius="lg" />
        ) : total === 0 ? (
          <EmptyScene title="Nothing needs a second look.">
            Every recent deposit cleared with high confidence.
          </EmptyScene>
        ) : (
          <>
            <p className={s.count}>
              <span className={`${s.n} ec-num`}>{total}</span>{" "}
              {total === 1 ? "deposit" : "deposits"} below the threshold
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
