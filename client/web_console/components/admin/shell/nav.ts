import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  Coins,
  Database,
  LayoutDashboard,
  type LucideIcon,
  Recycle,
  Server,
  Settings,
  SlidersHorizontal,
  Users,
  Zap,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Shows the open-alert count next to the label. */
  badge?: "alerts";
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/**
 * Grouped the way shadcn-admin groups its sidebar (General / Pages / Other),
 * but by the operator's questions: is the fleet healthy, what is happening,
 * who is using it, how is it doing, and how is it set up.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Fleet",
    items: [
      { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
      { href: "/dashboard/kiosks", label: "Kiosks", icon: Server },
      {
        href: "/dashboard/alerts",
        label: "Alerts",
        icon: Bell,
        badge: "alerts",
      },
    ],
  },
  {
    label: "Activity",
    items: [
      { href: "/dashboard/sessions", label: "Sessions", icon: Activity },
      { href: "/dashboard/deposits", label: "Bottle deposits", icon: Recycle },
      { href: "/dashboard/charging", label: "Charging log", icon: Zap },
      { href: "/dashboard/credits", label: "Credits", icon: Coins },
    ],
  },
  {
    label: "People and AI",
    items: [
      { href: "/dashboard/users", label: "Users", icon: Users },
      { href: "/dashboard/ml-review", label: "ML review", icon: Bot },
    ],
  },
  {
    label: "Machine",
    items: [
      {
        href: "/dashboard/conveyor",
        label: "Conveyor",
        icon: SlidersHorizontal,
      },
      { href: "/dashboard/dataset", label: "Dataset gathering", icon: Database },
    ],
  },
  {
    label: "Insights",
    items: [
      { href: "/dashboard/analytics", label: "Analytics", icon: BarChart3 },
      { href: "/dashboard/settings", label: "Settings", icon: Settings },
    ],
  },
];

/** The item whose href is the longest prefix of `pathname` (Overview is exact). */
export function activeItem(pathname: string): NavItem | undefined {
  const all = NAV_GROUPS.flatMap((g) => g.items);

  return all
    .filter((i) =>
      i.href === "/dashboard"
        ? pathname === "/dashboard"
        : pathname === i.href || pathname.startsWith(i.href + "/"),
    )
    .sort((a, b) => b.href.length - a.href.length)[0];
}
