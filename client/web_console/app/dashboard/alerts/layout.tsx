import type { Metadata } from "next";

// A tab title of its own (WCAG 2.4.2): the page adds the open count to it live.
export const metadata: Metadata = { title: "Alerts · EcoCharge Admin" };

export default function AlertsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
