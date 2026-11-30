"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatValue, type ValueFormat } from "./format";

export function SimpleBarChart({ data, format = "number", height = 240, label = "Value" }: { data: { label: string; value: number }[]; format?: ValueFormat; height?: number; label?: string }) {
  if (!data.length || data.every((d) => !d.value)) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-dashed border-border-strong text-sm text-muted" style={{ height }}>
        No data for this period.
      </div>
    );
  }
  return (
    <div style={{ height }} role="img" aria-label={`${label} bar chart`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: "var(--text-muted)", fontSize: 11 }} tickLine={false} axisLine={{ stroke: "var(--border)" }} interval="preserveStartEnd" minTickGap={8} />
          <YAxis tick={{ fill: "var(--text-muted)", fontSize: 11 }} tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => formatValue(v, format, true)} />
          <Tooltip
            cursor={{ fill: "var(--surface-2)" }}
            contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--text)", fontSize: 12 }}
            labelStyle={{ color: "var(--text-muted)" }}
            formatter={(value) => [formatValue(Number(value), format), label]}
          />
          <Bar dataKey="value" fill="var(--brand)" radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
