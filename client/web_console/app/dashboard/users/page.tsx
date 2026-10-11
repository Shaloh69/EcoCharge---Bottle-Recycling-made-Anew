"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, SegmentedControl, Skeleton, TextInput } from "@mantine/core";
import { Search } from "lucide-react";

import s from "./users.module.css";

import { admin, type User } from "@/lib/api";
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

function formatJoined(iso: string) {
  const d = new Date(iso);

  if (Number.isNaN(d.getTime())) return "unknown";

  return d.toLocaleDateString("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

type Kind = "all" | "registered" | "guest";

/** What a temporary account is doing, in the console's words. */
const GUEST_LABEL = {
  active: "Guest",
  claimed: "Guest · saved",
  expired: "Guest · expired",
} as const;

const columns: SortableColumn<User>[] = [
  { key: "balance", sortValue: (u) => u.credit_balance },
  { key: "joined", sortValue: (u) => new Date(u.created_at).getTime() },
];

export default function UsersPage() {
  const [users, setUsers] = useState<User[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [page, setPage] = useState(1);
  const retryRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { armIfFocused, landIfStranded } = useRefocusGuard();

  const load = () => {
    setFailed(false);
    admin
      .users()
      .then(setUsers)
      .catch(() => {
        setFailed(true);
        addToast({ title: "Failed to load users", color: "danger" });
      });
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (users !== null || failed) landIfStranded();
  }, [users, failed]);

  const retry = () => {
    armIfFocused(retryRef.current);
    load();
  };

  const { sorted, sortKey, sortDir, toggleSort } = useSort(
    users ?? [],
    columns,
    { key: "joined", dir: "desc" },
  );

  const filtered = useMemo(() => {
    const q = text.trim().toLowerCase();
    const byKind = sorted.filter(
      (u) => kind === "all" || (kind === "guest" ? Boolean(u.guest) : !u.guest),
    );

    if (!q) return byKind;

    return byKind.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        // A guest is found by the number on its card.
        (u.guest?.number ?? "").includes(q),
    );
  }, [sorted, text, kind]);

  useEffect(() => setPage(1), [text, kind]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const clear = () => {
    setText("");
    setKind("all");
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  const tableColumns: RecordColumn<User>[] = [
    {
      key: "id",
      label: "ID",
      mono: true,
      compact: true,
      minWidth: 80,
      render: (u) => `#${u.id}`,
    },
    {
      key: "name",
      label: "Name",
      minWidth: 140,
      render: (u) => <span className={s.name}>{u.name}</span>,
    },
    {
      key: "email",
      label: "Email",
      minWidth: 200,
      render: (u) => u.email,
    },
    {
      key: "phone",
      label: "Phone",
      compact: true,
      minWidth: 140,
      render: (u) => (
        <span className={u.phone ? undefined : s.muted}>{u.phone ?? "—"}</span>
      ),
    },
    {
      key: "balance",
      label: "Balance",
      mono: true,
      sortable: true,
      minWidth: 100,
      render: (u) => <span className={s.balance}>{u.credit_balance} min</span>,
    },
    {
      key: "admin",
      label: "Type",
      minWidth: 130,
      render: (u) =>
        u.is_admin ? (
          <StatusPill tone="ok">Admin</StatusPill>
        ) : u.guest ? (
          <StatusPill tone={u.guest.status === "active" ? "warn" : "muted"}>
            {GUEST_LABEL[u.guest.status]}
          </StatusPill>
        ) : (
          <span className={s.muted}>Registered</span>
        ),
    },
    {
      key: "joined",
      label: "Joined",
      sortable: true,
      minWidth: 130,
      render: (u) => formatJoined(u.created_at),
    },
  ];

  const total = users?.length ?? 0;
  const isFiltered = text.trim() !== "" || kind !== "all";

  return (
    <>
      <PageHeader description="Registered user accounts." title="Users" />
      <PageBody>
        {failed && users === null ? (
          <EmptyScene
            action={
              <Button ref={retryRef} onClick={retry}>
                Try again
              </Button>
            }
            title="We couldn't reach the users."
          >
            The server didn&apos;t answer. Try again in a moment.
          </EmptyScene>
        ) : users === null ? (
          <Skeleton height={360} radius="lg" />
        ) : total === 0 ? (
          <EmptyScene title="No users yet.">
            An account shows up here the moment someone registers.
          </EmptyScene>
        ) : (
          <>
            <div className={s.toolbar}>
              <TextInput
                ref={searchRef}
                aria-label="Filter users"
                leftSection={<Search size={16} strokeWidth={1.75} />}
                placeholder="Filter by name, email or guest number"
                size="md"
                styles={{ input: { height: 46, fontSize: 15 } }}
                value={text}
                onChange={(e) => setText(e.currentTarget.value)}
              />
              <SegmentedControl
                aria-label="Account type"
                data={[
                  { label: "All", value: "all" },
                  { label: "Registered", value: "registered" },
                  { label: "Guests", value: "guest" },
                ]}
                size="md"
                value={kind}
                onChange={(v) => setKind(v as Kind)}
              />
            </div>

            {isFiltered && (
              <p aria-live="polite" className={s.count}>
                Showing {filtered.length} of {total} users
              </p>
            )}

            {filtered.length === 0 ? (
              <EmptyScene
                action={
                  <Button variant="default" onClick={clear}>
                    Clear the filter
                  </Button>
                }
                title="No user matches that."
              >
                Try a different name or email, or look at every user.
              </EmptyScene>
            ) : (
              <>
                <RecordTable
                  columns={tableColumns}
                  data={visible}
                  getRowKey={(u) => u.id}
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
