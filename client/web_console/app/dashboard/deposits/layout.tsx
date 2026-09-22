import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Bottle Deposits · EcoCharge Admin",
};

export default function DepositsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
