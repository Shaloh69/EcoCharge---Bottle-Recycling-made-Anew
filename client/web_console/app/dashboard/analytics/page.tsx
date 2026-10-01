"use client";
import { useEffect, useRef, useState } from "react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Button, Card, SimpleGrid, Skeleton } from "@mantine/core";
import { ChartColumnBig } from "lucide-react";

import s from "./analytics.module.css";

import { addToast } from "@/lib/toast";
import { admin, type Analytics } from "@/lib/api";
import { useRefocusGuard } from "@/lib/useRefocusGuard";
import { PageBody, PageHeader } from "@/components/admin/PageHeader";
import { EmptyScene } from "@/components/admin/primitives";

/**
 * A chart card that degrades to a real, labelled empty state.
 *
 * Real gap found 2026-08-11 on a live screenshot: with no rows in the window,
 * every chart on this page rendered as a blank card with a faint grid line and
 * nothing else — indistinguishable from a chart that failed to load.
 * docs/planning/02-design-mandate.md SS0 draws this line explicitly ("an
 * empty-state table row is fine; a missing chart entirely is not"), so an empty
 * range now says so in words instead of showing an empty box.
 */
function ChartCard({
  title,
  subtitle,
  isEmpty,
  children,
}: {
  title: string;
  subtitle?: string;
  isEmpty: boolean;
  children: React.ReactNode;
}) {
  return (
    <Card withBorder p="lg" radius="sm">
      <p className={s.cardLabel}>{title}</p>
      {subtitle && (
        <p className={s.muted} style={{ marginTop: 2 }}>
          {subtitle}
        </p>
      )}
      <div style={{ marginTop: 16 }}>
        {isEmpty ? (
          <div className={s.emptyChart}>
            <ChartColumnBig className={s.emptyChartIcon} size={22} />
            <p className={s.cardLabel}>No activity recorded in this period</p>
            <p className={s.muted}>
              Charts populate once kiosks report real telemetry.
            </p>
          </div>
        ) : (
          children
        )}
      </div>
    </Card>
  );
}

// Mono axis numerals per docs/planning/02-design-mandate.md SS3 - was the
// browser default sans-serif before 2026-08-11, not the theme's IBM Plex
// Mono family used everywhere else numbers appear on this surface.
const monoTick = {
  fontSize: 11,
  fill: "var(--mantine-color-dimmed)",
  fontFamily: "var(--mantine-font-family-monospace)",
};

const tooltipStyle = {
  background: "var(--mantine-color-body)",
  border: "1px solid var(--mantine-color-default-border)",
  borderRadius: 12,
  fontSize: 12,
} as const;

export default function AnalyticsPage() {
  const [data, setData] = useState<Analytics | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const retryRef = useRef<HTMLButtonElement>(null);
  const { armIfFocused, landIfStranded } = useRefocusGuard();

  const load = () => {
    setLoading(true);
    setFailed(false);
    admin
      .analytics()
      .then(setData)
      .catch(() => {
        setFailed(true);
        addToast({ title: "Failed to load analytics", color: "danger" });
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => load(), []);

  useEffect(() => {
    if (!loading) landIfStranded();
  }, [loading]);

  const retry = () => {
    armIfFocused(retryRef.current);
    load();
  };

  const days = data?.days ?? [];
  const totalKwh = days.reduce((sum, d) => sum + d.kwh_consumed, 0);
  const totalCredits = days.reduce((sum, d) => sum + d.credits_issued, 0);
  const totalGainLoss = days.reduce((sum, d) => sum + d.gain_loss_php, 0);
  const totalRevenue = days.reduce((sum, d) => sum + (d.revenue_php ?? 0), 0);
  const totalCost = days.reduce((sum, d) => sum + (d.cost_php ?? 0), 0);
  const totalKg = days.reduce((sum, d) => sum + (d.pet_kg ?? 0), 0);
  const totalBottles = days.reduce((sum, d) => sum + (d.bottles ?? 0), 0);
  // "No rows at all" and "rows that are all zero" both read as an empty chart
  // to a viewer, so treat them the same way.
  const isEmpty =
    days.length === 0 ||
    days.every(
      (d) =>
        d.kwh_consumed === 0 && d.credits_issued === 0 && d.gain_loss_php === 0,
    );

  return (
    <>
      <PageHeader description="Last 30 days · system-wide." title="Analytics" />
      <PageBody>
        {failed && data === null ? (
          <EmptyScene
            action={
              <Button ref={retryRef} onClick={retry}>
                Try again
              </Button>
            }
            title="We couldn't reach the analytics."
          >
            The server didn&apos;t answer. Try again in a moment.
          </EmptyScene>
        ) : data === null ? (
          <Skeleton height={520} radius="lg" />
        ) : (
          <>
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} mb="lg" spacing="md">
              {/* Totals wear the primary text token. Only Net Gain/Loss carries a
                  hue, because there the sign genuinely is the meaning — the other
                  two were green purely for decoration, which SS2 forbids (a 0.00
                  kWh total is not a "healthy" reading). */}
              {[
                {
                  label: "Total kWh Consumed",
                  value: totalKwh.toFixed(2),
                  sub: "kWh over 30 days",
                  tone: undefined,
                },
                {
                  label: "Credits Issued",
                  value: String(totalCredits),
                  sub: "total credits awarded",
                  tone: undefined,
                },
                {
                  label: "PET Collected",
                  value: `${totalKg.toFixed(2)} kg`,
                  sub: `${totalBottles} bottles, est. ₱${totalRevenue.toFixed(2)} at the PET price`,
                  tone: undefined,
                },
                {
                  label: "Electricity Cost",
                  value: `₱${totalCost.toFixed(2)}`,
                  sub: "charging ports only, at your kWh rate",
                  tone: undefined,
                },
                {
                  label: "Net Gain / Loss",
                  value: `${totalGainLoss >= 0 ? "+" : ""}₱${totalGainLoss.toFixed(2)}`,
                  sub: "PHP over 30 days",
                  tone:
                    totalGainLoss > 0
                      ? ("ok" as const)
                      : totalGainLoss < 0
                        ? ("bad" as const)
                        : undefined,
                },
              ].map(({ label, value, sub, tone }) => (
                <Card key={label} withBorder p="lg" radius="sm">
                  <p className={s.totalLabel}>{label}</p>
                  <p className={`${s.totalValue} ec-num`} data-tone={tone}>
                    {value}
                  </p>
                  <p className={s.muted} style={{ marginTop: 2 }}>
                    {sub}
                  </p>
                </Card>
              ))}
            </SimpleGrid>

            <div style={{ display: "grid", gap: "var(--mantine-spacing-lg)" }}>
              <ChartCard
                isEmpty={isEmpty}
                title="Daily Energy Consumption (kWh)"
              >
                <ResponsiveContainer height={240} width="100%">
                  <BarChart
                    data={days}
                    margin={{ top: 0, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="var(--mantine-color-default-border)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tick={monoTick}
                      tickFormatter={(v) => v.slice(5)}
                    />
                    <YAxis tick={monoTick} width={40} />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(v: number) => [
                        `${v.toFixed(3)} kWh`,
                        "Energy",
                      ]}
                    />
                    <Bar
                      dataKey="kwh_consumed"
                      fill="var(--mantine-color-ecoGreen-6)"
                      name="kWh"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>

              <ChartCard isEmpty={isEmpty} title="Daily Credits Issued">
                <ResponsiveContainer height={240} width="100%">
                  <BarChart
                    data={days}
                    margin={{ top: 0, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="var(--mantine-color-default-border)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tick={monoTick}
                      tickFormatter={(v) => v.slice(5)}
                    />
                    <YAxis tick={monoTick} width={40} />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(v: number) => [v, "Credits"]}
                    />
                    <Bar
                      dataKey="credits_issued"
                      fill="var(--mantine-color-successLime-6)"
                      name="Credits"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>

              <ChartCard
                isEmpty={isEmpty}
                subtitle="Recycling value of the PET collected minus the electricity the charging ports used. Not counted: the kiosk's own draw (PC, screen, boards), which runs all day."
                title="Daily Gain / Loss (PHP)"
              >
                <ResponsiveContainer height={240} width="100%">
                  <LineChart
                    data={days}
                    margin={{ top: 0, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="var(--mantine-color-default-border)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tick={monoTick}
                      tickFormatter={(v) => v.slice(5)}
                    />
                    <YAxis tick={monoTick} width={40} />
                    {/* A signed metric needs its zero baseline drawn, not just
                        implied by the axis ticks - dataviz skill's diverging-data
                        rule, applied here as the smallest change that respects it
                        without turning this into a full chart-type redesign. */}
                    <ReferenceLine
                      stroke="var(--mantine-color-default-border)"
                      y={0}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(v: number) => [
                        `₱${v.toFixed(2)}`,
                        "Gain/Loss",
                      ]}
                    />
                    <Legend
                      wrapperStyle={{
                        color: "var(--mantine-color-dimmed)",
                        fontSize: 12,
                      }}
                    />
                    <Line
                      dataKey="gain_loss_php"
                      dot={false}
                      name="₱ Gain/Loss"
                      stroke="var(--mantine-color-warningAmber-5)"
                      strokeWidth={2}
                      type="monotone"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </ChartCard>
            </div>
          </>
        )}
      </PageBody>
    </>
  );
}
