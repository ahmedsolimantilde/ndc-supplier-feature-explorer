"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import type { Model } from "@/lib/client/data";
import { NDC_LABEL, NDC_ORDER, SUPPORT_LABEL, SUPPORT_ORDER, isSupportPositive } from "@/lib/domain/status";
import { summarize } from "@/lib/domain/metrics";
import type { NdcKind, SupportKind } from "@/lib/domain/schema";
import { NDC_COLOR, SUPPORT_COLOR, Legend } from "@/components/status/status";
import { Segmented, Tip } from "@/components/ui/primitives";
import { supplierHref } from "@/lib/runtime";

const axisTick = { fill: "var(--muted)", fontSize: 11 };

interface TipPayload {
  name?: string;
  value?: number;
  color?: string;
  fill?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

export function ChartTooltip({ active, payload, label, title }: { active?: boolean; payload?: TipPayload[]; label?: string | number; title?: (p: TipPayload[]) => string }) {
  if (!active || !payload?.length) return null;
  const heading = title ? title(payload) : label;
  return (
    <div className="min-w-40 rounded-xl border border-border bg-surface px-3 py-2 text-xs shadow-float">
      {heading !== undefined && heading !== "" && <div className="mb-1 font-semibold text-text">{heading}</div>}
      <div className="space-y-0.5">
        {payload.map((p, i) => (
          <div key={i} className="flex items-center gap-2 text-muted">
            <span className="size-2 rounded-sm" style={{ background: p.color ?? p.fill }} aria-hidden />
            <span className="flex-1">{p.name}</span>
            <span className="font-medium tabular-nums text-text">{p.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const ndcKinds = (m: Model) => NDC_ORDER.filter((k) => m.summary.ndc[k] > 0 || (k !== "other" && k !== "unspecified"));
const supKinds = (m: Model) => SUPPORT_ORDER.filter((k) => m.summary.support[k] > 0 || (k !== "other" && k !== "unspecified"));

/* -------------------------------------------------- implementation donut */

export function NdcDonut({ model }: { model: Model }) {
  const router = useRouter();
  const data = ndcKinds(model).map((k) => ({ key: k, name: NDC_LABEL[k], value: model.summary.ndc[k], fill: NDC_COLOR[k] }));
  const total = model.summary.checks;
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center">
      <div className="relative h-52 w-52 shrink-0">
        <ResponsiveContainer>
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius="64%"
              outerRadius="100%"
              paddingAngle={1.5}
              stroke="var(--surface)"
              strokeWidth={2}
              onClick={(d: { payload?: { key?: string } }) => {
                const key = d?.payload?.key;
                if (key) router.push(`/explorer?ndc=${key}`);
              }}
              className="cursor-pointer"
              isAnimationActive={false}
            >
              {data.map((d) => (
                <Cell key={d.key} fill={d.fill} />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold tabular-nums text-text">{Math.round(model.summary.coverage * 100)}%</span>
          <span className="text-[11px] text-muted">implemented</span>
        </div>
      </div>
      <ul className="w-full space-y-1.5">
        {data.map((d) => (
          <li key={d.key}>
            <button onClick={() => router.push(`/explorer?ndc=${d.key}`)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-surface-2">
              <span className="size-2.5 rounded-sm" style={{ background: d.fill }} aria-hidden />
              <span className="flex-1 text-left text-muted">{d.name}</span>
              <span className="font-semibold tabular-nums text-text">{d.value}</span>
              <span className="w-10 text-right text-xs tabular-nums text-subtle">{total ? Math.round((d.value / total) * 100) : 0}%</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------- per-supplier stacked bars */

type Sort = "coverage" | "name" | "gaps";

export function SupplierStackedBars({ model }: { model: Model }) {
  const router = useRouter();
  const [dim, setDim] = useState<"ndc" | "support">("ndc");
  const [sort, setSort] = useState<Sort>("coverage");
  const data = useMemo(() => {
    const rows = model.suppliers.map((s) => {
      const sum = model.summaryBySupplier.get(s.id)!;
      const row: Record<string, string | number> = { id: s.id, name: s.name, coverage: sum.coverage, gaps: sum.supportedNotFull };
      for (const k of NDC_ORDER) row[`n_${k}`] = sum.ndc[k];
      for (const k of SUPPORT_ORDER) row[`s_${k}`] = sum.support[k];
      return row;
    });
    rows.sort((a, b) =>
      sort === "name" ? String(a.name).localeCompare(String(b.name)) : sort === "gaps" ? Number(b.gaps) - Number(a.gaps) : Number(b.coverage) - Number(a.coverage),
    );
    return rows;
  }, [model, sort]);
  const keys = dim === "ndc" ? ndcKinds(model) : supKinds(model);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label="Dimension"
          value={dim}
          onChange={setDim}
          options={[
            { value: "ndc", label: "NDC implementation" },
            { value: "support", label: "Supplier capability" },
          ]}
        />
        <Segmented
          label="Sort"
          value={sort}
          onChange={setSort}
          options={[
            { value: "coverage", label: "Coverage" },
            { value: "gaps", label: "Gaps" },
            { value: "name", label: "A–Z" },
          ]}
        />
      </div>
      <Legend
        items={keys.map((k) =>
          dim === "ndc" ? { label: NDC_LABEL[k as NdcKind], color: NDC_COLOR[k as NdcKind] } : { label: SUPPORT_LABEL[k as SupportKind], color: SUPPORT_COLOR[k as SupportKind] },
        )}
      />
      <div className="mt-3 max-h-[560px] overflow-y-auto pr-1">
        <div style={{ height: Math.max(240, data.length * 24 + 40) }}>
          <ResponsiveContainer>
            <BarChart data={data} layout="vertical" margin={{ left: 4, right: 12, top: 0, bottom: 0 }} barCategoryGap={4}>
              <CartesianGrid horizontal={false} stroke="var(--border)" />
              <XAxis type="number" tick={axisTick} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" width={112} tick={axisTick} axisLine={false} tickLine={false} interval={0} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--surface-2)" }} />
              {keys.map((k, i) => (
                <Bar
                  key={k}
                  dataKey={`${dim === "ndc" ? "n" : "s"}_${k}`}
                  name={dim === "ndc" ? NDC_LABEL[k as NdcKind] : SUPPORT_LABEL[k as SupportKind]}
                  stackId="a"
                  fill={dim === "ndc" ? NDC_COLOR[k as NdcKind] : SUPPORT_COLOR[k as SupportKind]}
                  radius={i === keys.length - 1 ? [0, 4, 4, 0] : 0}
                  className="cursor-pointer"
                  isAnimationActive={false}
                  onClick={(d: { payload?: { id?: string } }) => d?.payload?.id && router.push(supplierHref(d.payload.id))}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------- coverage by area */

export function AreaCoverage({ model }: { model: Model }) {
  const router = useRouter();
  const rows = model.areas.map((area) => {
    const s = summarize(model.ds.features.filter((f) => f.area === area));
    return { area, s };
  });
  const keys = ndcKinds(model);
  return (
    <ul className="space-y-3">
      {rows.map(({ area, s }) => (
        <li key={area}>
          <button onClick={() => router.push(`/explorer?area=${encodeURIComponent(area)}`)} className="group w-full text-left">
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium text-text group-hover:text-primary">{area}</span>
              <span className="text-xs tabular-nums text-muted">
                {Math.round(s.coverage * 100)}% implemented · {s.checks} checks
              </span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-3" role="img" aria-label={`${area}: ${keys.map((k) => `${NDC_LABEL[k]} ${s.ndc[k]}`).join(", ")}`}>
              {keys.map((k) =>
                s.ndc[k] ? (
                  <Tip key={k} content={`${NDC_LABEL[k]}: ${s.ndc[k]}`}>
                    <span style={{ width: `${(s.ndc[k] / s.checks) * 100}%`, background: NDC_COLOR[k] }} className="h-full" />
                  </Tip>
                ) : null,
              )}
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

/* --------------------------------------------------- gaps by supplier */

export function GapsBySupplier({ model }: { model: Model }) {
  const router = useRouter();
  const data = model.suppliers
    .map((s) => {
      const fs = model.featuresBySupplier.get(s.id) ?? [];
      return {
        id: s.id,
        name: s.name,
        notImpl: fs.filter((f) => isSupportPositive(f.support.kind) && f.ndc.kind === "not_implemented").length,
        partial: fs.filter((f) => isSupportPositive(f.support.kind) && f.ndc.kind === "partial").length,
        verify: fs.filter((f) => f.review.kind === "needs_verification").length,
      };
    })
    .filter((d) => d.notImpl + d.partial + d.verify > 0)
    .sort((a, b) => b.notImpl + b.partial + b.verify - (a.notImpl + a.partial + a.verify))
    .slice(0, 15);
  return (
    <div>
      <Legend
        items={[
          { label: "Supported/inferred · not implemented", color: "var(--c-not-implemented)" },
          { label: "Supported/inferred · partial", color: "var(--c-partial)" },
          { label: "Needs verification", color: "var(--c-verify)" },
        ]}
      />
      <div className="mt-3 h-80">
        <ResponsiveContainer>
          <BarChart data={data} margin={{ left: -16, right: 8, top: 8, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="name" tick={{ ...axisTick, fontSize: 10 }} interval={0} angle={-40} textAnchor="end" height={70} axisLine={false} tickLine={false} />
            <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
            <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--surface-2)" }} />
            {(
              [
                ["notImpl", "Supported · not implemented", "var(--c-not-implemented)"],
                ["partial", "Supported · partial", "var(--c-partial)"],
                ["verify", "Needs verification", "var(--c-verify)"],
              ] as const
            ).map(([key, name, color], i) => (
              <Bar
                key={key}
                dataKey={key}
                name={name}
                stackId="g"
                fill={color}
                radius={i === 2 ? [4, 4, 0, 0] : 0}
                className="cursor-pointer"
                isAnimationActive={false}
                onClick={(d: { payload?: { id?: string } }) => d?.payload?.id && router.push(`/gaps?supplier=${d.payload.id}`)}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* --------------------------------------------- supported vs implemented */

export function SupportedVsImplemented({ model }: { model: Model }) {
  const router = useRouter();
  const data = model.suppliers.map((s) => {
    const sum = model.summaryBySupplier.get(s.id)!;
    return { id: s.id, name: s.name, x: sum.supportPositive, y: sum.ndc.implemented, z: sum.supportedNotFull + 1 };
  });
  return (
    <div className="h-80">
      <ResponsiveContainer>
        <ScatterChart margin={{ left: -8, right: 16, top: 8, bottom: 16 }}>
          <CartesianGrid stroke="var(--border)" />
          <XAxis
            type="number"
            dataKey="x"
            name="Supported or inferred"
            tick={axisTick}
            axisLine={false}
            tickLine={false}
            label={{ value: "Supplier supported / inferred", position: "insideBottom", offset: -8, fill: "var(--muted)", fontSize: 11 }}
          />
          <YAxis
            type="number"
            dataKey="y"
            name="Implemented"
            tick={axisTick}
            axisLine={false}
            tickLine={false}
            label={{ value: "NDC implemented", angle: -90, position: "insideLeft", offset: 20, fill: "var(--muted)", fontSize: 11 }}
          />
          <ZAxis type="number" dataKey="z" range={[40, 320]} name="Gaps + 1" />
          <Tooltip
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as { name: string; x: number; y: number; z: number } | undefined;
              if (!active || !p) return null;
              return (
                <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs shadow-float">
                  <div className="mb-1 font-semibold text-text">{p.name}</div>
                  <div className="text-muted">Supported / inferred: <b className="text-text">{p.x}</b></div>
                  <div className="text-muted">Implemented: <b className="text-text">{p.y}</b></div>
                  <div className="text-muted">Supported but not fully implemented: <b className="text-text">{p.z - 1}</b></div>
                </div>
              );
            }}
          />
          <Scatter
            data={data}
            fill="var(--primary)"
            fillOpacity={0.7}
            stroke="var(--primary)"
            className="cursor-pointer"
            isAnimationActive={false}
            onClick={(d: { payload?: { id?: string }; id?: string }) => {
              const id = d?.payload?.id ?? d?.id;
              if (id) router.push(supplierHref(id));
            }}
          />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

/* --------------------------------------------------------- heatmap */

export function CoverageHeatmap({ model }: { model: Model }) {
  const router = useRouter();
  const [metric, setMetric] = useState<"implemented" | "supported">("implemented");
  const cells = useMemo(() => {
    const m = new Map<string, { impl: number; sup: number; total: number }>();
    for (const f of model.ds.features) {
      const k = `${f.supplierId}|${f.area}`;
      const c = m.get(k) ?? { impl: 0, sup: 0, total: 0 };
      c.total++;
      if (f.ndc.kind === "implemented") c.impl++;
      if (isSupportPositive(f.support.kind)) c.sup++;
      m.set(k, c);
    }
    return m;
  }, [model]);
  // Heat fills are chosen per theme so var(--text) stays readable at every intensity.
  const color = metric === "implemented" ? "var(--heat-implemented)" : "var(--heat-supported)";
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label="Heatmap metric"
          value={metric}
          onChange={setMetric}
          options={[
            { value: "implemented", label: "% NDC implemented" },
            { value: "supported", label: "% supplier supported/inferred" },
          ]}
        />
        <div className="flex items-center gap-2 text-[11px] text-muted">
          0%
          <span className="h-2 w-24 rounded-full" style={{ background: `linear-gradient(90deg, var(--surface-3), ${color})` }} aria-hidden />
          100%
        </div>
      </div>
      <div className="relative overflow-x-auto">
        <table className="w-full border-separate border-spacing-[3px] text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-surface text-left font-medium text-muted" scope="col">
                Supplier
              </th>
              {model.areas.map((a) => (
                <th key={a} scope="col" className="min-w-16 px-1 pb-1 text-center align-bottom font-medium text-muted">
                  {a}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {model.suppliers.map((s) => (
              <tr key={s.id}>
                <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-surface pr-2 text-left font-normal text-text">
                  {s.name}
                </th>
                {model.areas.map((a) => {
                  const c = cells.get(`${s.id}|${a}`);
                  if (!c) return <td key={a} className="h-7 rounded bg-surface-2 text-center text-subtle">—</td>;
                  const v = (metric === "implemented" ? c.impl : c.sup) / c.total;
                  return (
                    <td key={a} className="p-0">
                      <Tip content={`${s.name} · ${a}: ${metric === "implemented" ? c.impl : c.sup}/${c.total} (${Math.round(v * 100)}%)`}>
                        <button
                          onClick={() => router.push(supplierHref(s.id, `area=${encodeURIComponent(a)}`))}
                          className="h-7 w-full rounded text-[10px] font-medium tabular-nums text-text transition-transform hover:scale-105"
                          style={{ background: `color-mix(in srgb, ${color} ${Math.round(v * 100)}%, var(--surface-3))` }}
                          aria-label={`${s.name}, ${a}: ${Math.round(v * 100)}%`}
                        >
                          {Math.round(v * 100)}
                        </button>
                      </Tip>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
