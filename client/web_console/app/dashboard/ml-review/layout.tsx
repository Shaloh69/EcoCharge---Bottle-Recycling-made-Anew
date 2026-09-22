import type { Metadata } from "next";

export const metadata: Metadata = { title: "ML Review · EcoCharge Admin" };

export default function MLReviewLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
