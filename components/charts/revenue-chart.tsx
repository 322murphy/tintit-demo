"use client";

import { Area, AreaChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatValue } from "./format";

type Point = { key: string; label: string; netCents: number; prevCents: number };

export function RevenueChart({ points, bucket, height = 260 }: { points: Point[]; bucket: "day" | "week"; height?: number }) {
  const hasData = points.some((p) => p.netCents !== 0 || p.prevCents !== 0);
  if (!hasData) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-dashed border-border-strong text-sm text-muted" style={{ height }}>
        No payments recorded in this period.
      </div>
    );
  }
  return (
    <div style={{ height }} role="img" aria-label={`Net revenue by ${bucket}, with the previous period for comparison`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: "var(--text-muted)", fontSize: 11 }} tickLine={false} axisLine={{ stroke: "var(--border)" }} minTickGap={16} />
          <YAxis tick={{ fill: "var(--text-muted)", fontSize: 11 }} tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => formatValue(v, "money", true)} />
          <Tooltip
            cursor={{ stroke: "var(--border-strong)" }}
            contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--text)", fontSize: 12, boxShadow: "0 8px 24px rgba(0,0,0,0.12)" }}
            labelStyle={{ color: "var(--text-muted)", marginBottom: 4 }}
            formatter={(value, name) => [formatValue(Number(value), "money"), name === "netCents" ? "This period" : "Previous period"]}
          />
          <Line type="monotone" dataKey="prevCents" stroke="var(--text-faint)" strokeDasharray="4 4" dot={false} strokeWidth={1.5} isAnimationActive={false} />
          <Area type="monotone" dataKey="netCents" stroke="var(--brand)" strokeWidth={2} fill="url(#revFill)" isAnimationActive={false} activeDot={{ r: 4, fill: "var(--brand)", stroke: "var(--surface)" }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
