import type { Metadata } from "next";

export const metadata: Metadata = { title: "Credit Ledger · EcoCharge Admin" };

export default function CreditsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
