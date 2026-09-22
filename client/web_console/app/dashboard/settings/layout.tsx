import type { Metadata } from "next";

export const metadata: Metadata = { title: "Settings · EcoCharge Admin" };

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
