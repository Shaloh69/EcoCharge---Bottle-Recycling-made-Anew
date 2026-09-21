"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Drawer, Menu, UnstyledButton } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { ChevronsUpDown, LogOut, Menu as MenuIcon } from "lucide-react";

import s from "./shell.module.css";
import { AdminLiveProvider, useAdminLive } from "./AdminLive";
import { activeItem, NAV_GROUPS } from "./nav";

import { Logo } from "@/components/admin/brand/Logo";
import { MascotProvider } from "@/components/admin/brand/MascotContext";
import { MascotHead } from "@/components/admin/brand/MascotHead";
import { StickyAlertStrip } from "@/components/admin/StickyAlertStrip";
import { ThemeToggle } from "@/components/admin/ThemeToggle";
import { auth, type User } from "@/lib/api";

/**
 * The console's frame. Reference: shadcn-admin's shell (satnaing, MIT): a
 * grouped-label sidebar with an account footer, a header, and the page floating
 * on an inset panel over a tinted ground - two surface levels (B5). Under
 * 900 px the sidebar becomes a left sheet, as it does in the template.
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <AdminLiveProvider>
      <MascotProvider>
        <Frame>{children}</Frame>
      </MascotProvider>
    </AdminLiveProvider>
  );
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "?"
  );
}

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const { alerts } = useAdminLive();
  const current = activeItem(pathname);
  // Read after mount: the signed-in admin lives in sessionStorage, which the
  // server cannot see (reading it during render is a hydration mismatch).
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => setUser(auth.getUser()), []);

  const open = alerts?.length ?? 0;
  const urgent = (alerts ?? []).some(
    (a) => a.severity === "critical" || a.severity === "high",
  );

  const signOut = () => {
    auth.clear();
    router.push("/login");
  };

  return (
    <div className={s.nav}>
      <div className={s.brand}>
        <Logo height={32} />
      </div>

      <nav aria-label="Console" className={s.groups}>
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className={s.group}>
            <p className={s.groupLabel}>{group.label}</p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = current?.href === item.href;

              return (
                <Link
                  key={item.href}
                  aria-current={active ? "page" : undefined}
                  className={s.item}
                  data-active={active || undefined}
                  href={item.href}
                  onClick={onNavigate}
                >
                  <Icon aria-hidden size={18} strokeWidth={1.75} />
                  <span className={s.itemLabel}>{item.label}</span>
                  {item.badge === "alerts" && open > 0 && (
                    <span
                      aria-label={`${open} open`}
                      className={s.count}
                      data-urgent={urgent || undefined}
                    >
                      {open}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <Menu
        withinPortal
        position="top-start"
        styles={{ item: { minHeight: 44 } }}
        width={232}
      >
        <Menu.Target>
          <UnstyledButton aria-label="Account menu" className={s.account}>
            <span aria-hidden className={s.avatar}>
              {user ? initials(user.name) : ""}
            </span>
            <span className={s.accountText}>
              <span className={s.accountName}>{user?.name ?? "Signed in"}</span>
              <span className={s.accountEmail}>{user?.email ?? ""}</span>
            </span>
            <ChevronsUpDown aria-hidden size={16} strokeWidth={1.75} />
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item
            leftSection={<LogOut size={16} strokeWidth={1.75} />}
            onClick={signOut}
          >
            Sign out
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}

function LiveBadge() {
  const { live } = useAdminLive();

  return (
    <span className={s.live} data-live={live || undefined}>
      <i aria-hidden className={s.liveDot} />
      <span aria-live="polite" className={s.liveText}>
        {live ? "Live" : "Connecting…"}
      </span>
    </span>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [drawer, { open, close }] = useDisclosure(false);
  const current = activeItem(pathname);
  const group = NAV_GROUPS.find((g) => g.items.some((i) => i === current));

  // Choosing a page closes the sheet; so does a route change from anywhere.
  useEffect(close, [pathname, close]);

  return (
    <div className={s.frame}>
      {/* Eleven sidebar links come before the page; the first Tab stop lets a
          keyboard user step over them. */}
      <a className={s.skip} href="#main">
        Skip to content
      </a>
      <aside aria-label="Navigation" className={s.sidebar}>
        <SidebarNav />
      </aside>

      <Drawer
        withCloseButton
        closeButtonProps={{ "aria-label": "Close navigation", size: "xl" }}
        opened={drawer}
        padding={0}
        size={288}
        styles={{
          content: { background: "var(--ec-bg)" },
          header: { background: "var(--ec-bg)" },
        }}
        title={<span className={s.srOnly}>Navigation</span>}
        onClose={close}
      >
        <SidebarNav onNavigate={close} />
      </Drawer>

      <div className={s.main}>
        <header className={s.header}>
          <button
            aria-label="Open navigation"
            className={s.burger}
            type="button"
            onClick={open}
          >
            <MenuIcon aria-hidden size={20} strokeWidth={1.75} />
          </button>
          <p className={s.crumb}>
            {group && <span className={s.crumbGroup}>{group.label}</span>}
            {group && current && <span aria-hidden>/</span>}
            {current && <span className={s.crumbHere}>{current.label}</span>}
          </p>
          <div className={s.tools}>
            <LiveBadge />
            <ThemeToggle />
            <MascotHead size={40} />
          </div>
        </header>

        <StickyAlertStrip />

        <main className={s.content} id="main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
