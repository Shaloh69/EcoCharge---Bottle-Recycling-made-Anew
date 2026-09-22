"use client";
import { useEffect, useRef, useState } from "react";
import {
  Button,
  Modal,
  NumberInput,
  Select,
  Skeleton,
  Textarea,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { TriangleAlert } from "lucide-react";

import s from "./credits.module.css";

import { admin, type Transaction, type User } from "@/lib/api";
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

const REF_LABELS: Record<string, string> = {
  bottle_deposit: "Bottle deposit",
  charging_session: "Charging session",
  charging_refund: "Charging refund",
};

function referenceLabel(t: Transaction) {
  if (!t.ref_type) return "—";

  return REF_LABELS[t.ref_type] ?? t.ref_type;
}

const columns: SortableColumn<Transaction>[] = [
  { key: "time", sortValue: (t) => new Date(t.timestamp).getTime() },
  { key: "amount", sortValue: (t) => t.amount },
  { key: "balance", sortValue: (t) => t.balance_after },
];

export default function CreditsPage() {
  const [page, setPage] = useState(1);
  const [shownPage, setShownPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [txns, setTxns] = useState<Transaction[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const firstLoadRetryRef = useRef<HTMLButtonElement>(null);
  const inlineRetryRef = useRef<HTMLButtonElement>(null);
  const { armIfFocused, landIfStranded } = useRefocusGuard();

  const load = (p: number) => {
    setLoading(true);
    setFailed(false);
    admin
      .transactions(p)
      .then((r) => {
        setTxns(r.items);
        setPages(Math.max(1, r.pages));
        setTotal(r.total);
        setShownPage(p);
      })
      .catch(() => {
        setFailed(true);
        addToast({
          title: "Failed to load the credit ledger",
          color: "danger",
        });
      })
      .finally(() => setLoading(false));
  };

  // Mount only - see Deposits'/Charging's note: later page turns call `load`
  // directly so a same-target retry after a failure isn't a no-op.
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
    txns ?? [],
    columns,
    { key: "time", dir: "desc" },
  );

  const tableColumns: RecordColumn<Transaction>[] = [
    {
      key: "id",
      label: "ID",
      mono: true,
      compact: true,
      minWidth: 80,
      render: (t) => `#${t.id}`,
    },
    {
      key: "user",
      label: "User",
      minWidth: 112,
      render: (t) => (
        <span className={s.who}>{t.user?.name ?? `User #${t.user_id}`}</span>
      ),
    },
    {
      key: "type",
      label: "Type",
      minWidth: 118,
      render: (t) => (
        <StatusPill tone={t.type === "EARN" ? "ok" : "muted"}>
          {t.type === "EARN" ? "Earn" : "Spend"}
        </StatusPill>
      ),
    },
    {
      key: "amount",
      label: "Amount",
      mono: true,
      sortable: true,
      render: (t) => (
        <span
          className={s.amount}
          data-type={t.type === "EARN" ? "earn" : "spend"}
        >
          {t.type === "EARN" ? "+" : "-"}
          {t.amount} min
        </span>
      ),
    },
    {
      key: "balance",
      label: "Balance After",
      mono: true,
      sortable: true,
      render: (t) => <span className={s.balance}>{t.balance_after} min</span>,
    },
    {
      key: "reference",
      label: "Reference",
      compact: true,
      minWidth: 152,
      render: (t) => <span className={s.reference}>{referenceLabel(t)}</span>,
    },
    {
      key: "time",
      label: "Time",
      sortable: true,
      minWidth: 140,
      render: (t) => shortDateTime(t.timestamp),
    },
  ];

  return (
    <>
      <PageHeader
        actions={<AdjustCreditsButton />}
        description="Every credit earned and spent, most recent first."
        title="Credit Ledger"
      />
      <PageBody>
        {failed && txns === null ? (
          <EmptyScene
            action={
              <Button ref={firstLoadRetryRef} onClick={retryFirstLoad}>
                Try again
              </Button>
            }
            title="We couldn't reach the credit ledger."
          >
            The server didn&apos;t answer. Try again in a moment.
          </EmptyScene>
        ) : txns === null ? (
          <Skeleton height={360} radius="lg" />
        ) : total === 0 ? (
          <EmptyScene title="No transactions yet.">
            A row shows up here the moment a deposit or a charge earns or spends
            credits.
          </EmptyScene>
        ) : (
          <>
            <p className={s.count}>
              <span className={`${s.n} ec-num`}>{total}</span>{" "}
              {total === 1 ? "transaction" : "transactions"} recorded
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
              getRowKey={(t) => t.id}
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

type AdjustType = "EARN" | "SPEND";

/**
 * The credit-adjustment form (user, 2026-09-22: "Move the Adjustment of the
 * Credits to here"). No server route exists to write one yet - checked
 * 2026-09-22, nothing in routes/admin.ts, no ref_type like
 * "admin_adjustment" anywhere `creditService.ts` is called from - and
 * writing one is backend work outside a UI-only session. The user chose
 * (2026-09-22) to build the form now, visibly not connected, rather than
 * defer it: every field and its validation work for real, but Save never
 * claims success - it says plainly that nothing was saved.
 */
function AdjustCreditsButton() {
  const [opened, { open, close }] = useDisclosure(false);
  const [users, setUsers] = useState<User[] | null>(null);
  const [usersFailed, setUsersFailed] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [type, setType] = useState<AdjustType>("EARN");
  const [amount, setAmount] = useState<number | string>("");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);

  const openForm = () => {
    open();
    if (users === null && !usersFailed) {
      admin
        .users()
        .then(setUsers)
        .catch(() => {
          setUsersFailed(true);
          addToast({ title: "Couldn't load the user list", color: "danger" });
        });
    }
  };

  const reset = () => {
    setUserId(null);
    setType("EARN");
    setAmount("");
    setReason("");
    setTouched(false);
  };

  const userOptions = (users ?? []).map((u) => ({
    value: String(u.id),
    label: `${u.name} — ${u.email} (${u.credit_balance} min)`,
  }));

  const amountInvalid = typeof amount !== "number" || amount <= 0;
  const reasonInvalid = reason.trim().length === 0;
  const userInvalid = userId === null;

  const submit = () => {
    setTouched(true);
    if (userInvalid || amountInvalid || reasonInvalid) return;
    // Deliberately does NOT call any API and does NOT close the modal or
    // clear the fields - a fake "Saved" here would be worse than the honest
    // truth (brief's own voice rule: never claim what the system can't back).
    addToast({
      title: "Not saved",
      description:
        "This form isn't connected to a server yet - there's nowhere for the adjustment to go. Nothing here was recorded.",
      color: "warning",
    });
  };

  return (
    <>
      <Button onClick={openForm}>Adjust credits</Button>
      <Modal
        centered
        opened={opened}
        title="Adjust a user's credits"
        onClose={() => {
          close();
          reset();
        }}
      >
        <p className={s.notice}>
          <TriangleAlert aria-hidden size={18} strokeWidth={1.75} />
          This form isn&apos;t connected to a server yet. Everything below
          works, but pressing Save won&apos;t change anyone&apos;s balance until
          that&apos;s built.
        </p>

        <div className={s.field}>
          <label className={s.fieldLabel} htmlFor="adjust-user">
            User
          </label>
          {usersFailed ? (
            <Button
              size="xs"
              variant="default"
              onClick={() => {
                setUsersFailed(false);
                openForm();
              }}
            >
              Couldn&apos;t load users — try again
            </Button>
          ) : (
            <Select
              searchable
              data={userOptions}
              disabled={users === null}
              error={touched && userInvalid ? "Pick a user." : undefined}
              id="adjust-user"
              placeholder={
                users === null ? "Loading users…" : "Search by name or email"
              }
              styles={{ input: { height: 44 } }}
              value={userId}
              onChange={setUserId}
            />
          )}
        </div>

        <div className={s.field}>
          <label className={s.fieldLabel} htmlFor="adjust-type">
            Direction
          </label>
          <Select
            allowDeselect={false}
            data={[
              { value: "EARN", label: "Add credits (Earn)" },
              { value: "SPEND", label: "Remove credits (Spend)" },
            ]}
            id="adjust-type"
            styles={{ input: { height: 44 } }}
            value={type}
            onChange={(v) => setType((v as AdjustType) ?? "EARN")}
          />
        </div>

        <div className={s.field}>
          <label className={s.fieldLabel} htmlFor="adjust-amount">
            Amount (minutes)
          </label>
          <NumberInput
            error={
              touched && amountInvalid ? "Enter a positive amount." : undefined
            }
            id="adjust-amount"
            min={1}
            styles={{ input: { height: 44 } }}
            value={amount}
            onChange={setAmount}
          />
        </div>

        <div className={s.field}>
          <label className={s.fieldLabel} htmlFor="adjust-reason">
            Reason
          </label>
          <Textarea
            error={
              touched && reasonInvalid
                ? "Say why, for the audit trail."
                : undefined
            }
            id="adjust-reason"
            minRows={2}
            placeholder="e.g. Refunded after a jammed deposit the kiosk didn't credit"
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
          />
        </div>

        <Button fullWidth mt="lg" onClick={submit}>
          Save adjustment
        </Button>
      </Modal>
    </>
  );
}
