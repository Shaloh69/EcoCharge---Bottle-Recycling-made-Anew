import type { Metadata } from "next";

export const metadata: Metadata = { title: "Users · EcoCharge Admin" };

export default function UsersLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
