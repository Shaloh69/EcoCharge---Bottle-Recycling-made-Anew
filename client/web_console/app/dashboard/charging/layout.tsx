import type { Metadata } from "next";

export const metadata: Metadata = { title: "Charging Log · EcoCharge Admin" };

export default function ChargingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
