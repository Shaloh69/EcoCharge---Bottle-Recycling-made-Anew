import type { Metadata } from "next";

export const metadata: Metadata = { title: "Sessions · EcoCharge Admin" };

export default function SessionsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
