"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { money } from "@/lib/format";

export interface Series { key: string; label: string; values: number[] }
type Fmt = "money" | "count";

const H = 240, PAD = { t: 12, r: 16, b: 28, l: 64 };
const SLOT = ["var(--series-1)", "var(--series-2)"];

function niceMax(v: number, fmt: Fmt = "money") {
  if (fmt === "count" && v <= 4) return 4; // whole-number ticks for small counts
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v)!;
}
const compact = (minor: number, currency: string, fmt: Fmt) =>
  fmt === "count" ? new Intl.NumberFormat("en-KE", { notation: "compact" }).format(minor)
    : `${currency} ${new Intl.NumberFormat("en-KE", { notation: "compact", maximumFractionDigits: 1 }).format(minor / 100)}`;
const full = (v: number, currency: string, fmt: Fmt) => (fmt === "count" ? v.toLocaleString("en-KE") : money(v, currency));

function bucketLabel(start: string, grain: string, long = false) {
  const d = new Date(`${start}T00:00:00Z`);
  if (grain === "month") return d.toLocaleDateString("en-KE", { month: long ? "long" : "short", year: long || d.getUTCMonth() === 0 ? "numeric" : undefined, timeZone: "UTC" });
  const s = d.toLocaleDateString("en-KE", { day: "numeric", month: "short", timeZone: "UTC" });
  return grain === "week" && long ? `Week of ${s}` : s;
}

/** Draw at the container's real pixel width so axis text keeps its size on phones. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function useHover(n: number, W: number) {
  const [i, setI] = useState<number | null>(null);
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * (W - PAD.l - PAD.r);
    setI(Math.max(0, Math.min(n - 1, Math.round((x / (W - PAD.l - PAD.r)) * (n - 1 || 1)))));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "ArrowRight") setI((v) => Math.min(n - 1, (v ?? -1) + 1));
    else if (e.key === "ArrowLeft") setI((v) => Math.max(0, (v ?? n) - 1));
    else if (e.key === "Escape") setI(null);
    else return;
    e.preventDefault();
  };
  return { i, setI, onMove, onKey };
}

function Axis({ W, max, currency, fmt, x }: { W: number; max: number; currency: string; fmt: Fmt; x: (string | null)[] }) {
  const ih = H - PAD.t - PAD.b;
  const step = (W - PAD.l - PAD.r) / Math.max(1, x.length - (x.length > 1 ? 1 : 0));
  return (
    <g aria-hidden="true" fontSize="12" fill="var(--ink-muted)">
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <g key={f}>
          <line x1={PAD.l} x2={W - PAD.r} y1={PAD.t + ih * (1 - f)} y2={PAD.t + ih * (1 - f)} stroke={f === 0 ? "var(--viz-axis)" : "var(--viz-grid)"} />
          <text x={PAD.l - 8} y={PAD.t + ih * (1 - f) + 4} textAnchor="end">{compact(max * f, currency, fmt)}</text>
        </g>
      ))}
      {x.map((l, k) => l && <text key={k} x={PAD.l + step * k} y={H - 8} textAnchor={k === 0 ? "start" : k === x.length - 1 ? "end" : "middle"}>{l}</text>)}
    </g>
  );
}

function Tooltip({ title, rows, left }: { title: string; rows: { color: string; label: string; value: string }[]; left: number }) {
  return (
    <div role="status" className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-[var(--radius-s)] border border-rule bg-surface-raised px-3 py-2 text-[0.82rem] shadow-lg"
      style={{ left: `${left}%`, transform: `translateX(${left > 60 ? "-105%" : "5%"})` }}>
      <p className="font-semibold">{title}</p>
      {rows.map((r) => <p key={r.label} className="mt-1 flex items-center gap-2"><span className="inline-block size-2.5 rounded-full" style={{ background: r.color }} />{r.label}<span className="ml-auto pl-3 tabular-nums">{r.value}</span></p>)}
    </div>
  );
}

const xLabels = (buckets: string[], grain: string, W: number) => {
  const every = Math.ceil(buckets.length / Math.max(3, Math.floor(W / 110)));
  return buckets.map((b, k) => (k % every === 0 || k === buckets.length - 1) && (k === buckets.length - 1 || buckets.length - 1 - k >= every / 2) ? bucketLabel(b, grain) : null);
};

function Legend({ series }: { series: { label: string }[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="mb-2 flex flex-wrap gap-4 text-[0.85rem]">
      {series.map((s, k) => <li key={s.label} className="flex items-center gap-2"><span className="inline-block h-0.5 w-4 rounded" style={{ background: SLOT[k] }} />{s.label}</li>)}
    </ul>
  );
}

function DataTable({ buckets, grain, series, currency, fmt }: { buckets: string[]; grain: string; series: Series[]; currency: string; fmt: Fmt }) {
  return (
    <details className="mt-2 text-[0.85rem]">
      <summary className="cursor-pointer text-ink-muted">Show as table</summary>
      <div className="mt-2 max-h-72 overflow-auto">
        <table className="w-full text-left tabular-nums">
          <thead><tr><th className="py-1 pr-4 font-medium">Period</th>{series.map((s) => <th key={s.key} className="py-1 pr-4 text-right font-medium">{s.label}</th>)}</tr></thead>
          <tbody>{buckets.map((b, k) => <tr key={b} className="border-t border-rule"><td className="py-1 pr-4">{bucketLabel(b, grain, true)}</td>{series.map((s) => <td key={s.key} className="py-1 pr-4 text-right">{full(s.values[k], currency, fmt)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}

/** One or two lines sharing one axis and one unit. Crosshair and tooltip on hover or arrow keys. */
export function TrendChart({ title, buckets, grain, series, currency, fmt = "money" }: { title: string; buckets: string[]; grain: string; series: Series[]; currency: string; fmt?: Fmt }) {
  const id = useId();
  const [box, W] = useWidth();
  const n = buckets.length;
  const { i, setI, onMove, onKey } = useHover(n, W);
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)), fmt);
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
  const x = (k: number) => PAD.l + (n > 1 ? (iw * k) / (n - 1) : iw / 2);
  const y = (v: number) => PAD.t + ih * (1 - v / max);
  const empty = series.every((s) => s.values.every((v) => v === 0));
  return (
    <figure className="viz-root">
      <figcaption id={id} className="mb-1 font-semibold">{title}</figcaption>
      <Legend series={series} />
      <div ref={box} className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full touch-pan-y" role="img" aria-labelledby={id} tabIndex={0} onKeyDown={onKey} onBlur={() => setI(null)}>
          <Axis W={W} max={max} currency={currency} fmt={fmt} x={xLabels(buckets, grain, W)} />
          {!empty && series.map((s, si) => (
            <g key={s.key}>
              <polyline fill="none" stroke={SLOT[si]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" points={s.values.map((v, k) => `${x(k)},${y(v)}`).join(" ")} />
              {n <= 1 && <circle cx={x(0)} cy={y(s.values[0])} r="4" fill={SLOT[si]} />}
            </g>
          ))}
          {i !== null && !empty && (
            <g aria-hidden="true">
              <line x1={x(i)} x2={x(i)} y1={PAD.t} y2={PAD.t + ih} stroke="var(--viz-axis)" />
              {series.map((s, si) => <circle key={s.key} cx={x(i)} cy={y(s.values[i])} r="4" fill={SLOT[si]} stroke="var(--surface)" strokeWidth="2" />)}
            </g>
          )}
          <rect x={PAD.l} y={PAD.t} width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setI(null)} />
        </svg>
        {empty && <p className="absolute inset-0 grid place-items-center text-[0.9rem] text-ink-muted">Nothing recorded in this period.</p>}
        {i !== null && !empty && <Tooltip title={bucketLabel(buckets[i], grain, true)} left={(x(i) / W) * 100}
          rows={series.map((s, si) => ({ color: SLOT[si], label: s.label, value: full(s.values[i], currency, fmt) }))} />}
      </div>
      <DataTable buckets={buckets} grain={grain} series={series} currency={currency} fmt={fmt} />
    </figure>
  );
}

/** Two-part stacked columns (e.g. commission + subscriptions). 2px surface gap between segments and columns. */
export function StackedColumns({ title, buckets, grain, series, currency }: { title: string; buckets: string[]; grain: string; series: [Series, Series]; currency: string }) {
  const id = useId();
  const [box, W] = useWidth();
  const n = buckets.length;
  const { i, setI, onKey } = useHover(n, W);
  const totals = buckets.map((_, k) => series[0].values[k] + series[1].values[k]);
  const max = niceMax(Math.max(0, ...totals));
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
  const slot = iw / Math.max(1, n);
  const bw = Math.max(2, Math.min(28, slot - 2));
  const h = (v: number) => (ih * Math.max(0, v)) / max;
  const empty = totals.every((t) => t === 0);
  return (
    <figure className="viz-root">
      <figcaption id={id} className="mb-1 font-semibold">{title}</figcaption>
      <Legend series={series} />
      <div ref={box} className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-labelledby={id} tabIndex={0} onKeyDown={onKey} onBlur={() => setI(null)}>
          <g aria-hidden="true" fontSize="12" fill="var(--ink-muted)">
            {[0, 0.5, 1].map((f) => (
              <g key={f}>
                <line x1={PAD.l} x2={W - PAD.r} y1={PAD.t + ih * (1 - f)} y2={PAD.t + ih * (1 - f)} stroke={f === 0 ? "var(--viz-axis)" : "var(--viz-grid)"} />
                <text x={PAD.l - 8} y={PAD.t + ih * (1 - f) + 4} textAnchor="end">{compact(max * f, currency, "money")}</text>
              </g>
            ))}
            {xLabels(buckets, grain, W).map((l, k) => l && <text key={k} x={PAD.l + slot * k + slot / 2} y={H - 8} textAnchor="middle">{l}</text>)}
          </g>
          {!empty && buckets.map((b, k) => {
            const cx = PAD.l + slot * k + (slot - bw) / 2;
            const h0 = h(series[0].values[k]), h1 = h(series[1].values[k]);
            const base = PAD.t + ih;
            return (
              <g key={b} opacity={i === null || i === k ? 1 : 0.55} onPointerEnter={() => setI(k)} onPointerLeave={() => setI(null)}>
                <rect x={PAD.l + slot * k} y={PAD.t} width={slot} height={ih} fill="transparent" />
                {h0 > 0 && <rect x={cx} y={base - h0} width={bw} height={h0} fill={SLOT[0]} rx={h1 > 0 ? 0 : Math.min(4, bw / 2)} />}
                {h0 > 0 && h1 > 0 && <rect x={cx} y={base - h0 - 2} width={bw} height={2} fill="var(--surface)" />}
                {h1 > 0 && <rect x={cx} y={base - h0 - h1 - (h0 > 0 ? 2 : 0)} width={bw} height={h1} fill={SLOT[1]} rx={Math.min(4, bw / 2)} />}
              </g>
            );
          })}
        </svg>
        {empty && <p className="absolute inset-0 grid place-items-center text-[0.9rem] text-ink-muted">No platform income recorded in this period.</p>}
        {i !== null && !empty && <Tooltip title={bucketLabel(buckets[i], grain, true)} left={((PAD.l + slot * i + slot / 2) / W) * 100}
          rows={[...series.map((s, si) => ({ color: SLOT[si], label: s.label, value: money(s.values[i], currency) })), { color: "transparent", label: "Total", value: money(totals[i], currency) }]} />}
      </div>
      <DataTable buckets={buckets} grain={grain} series={series} currency={currency} fmt="money" />
    </figure>
  );
}

/** Ranked horizontal bars, one series; values printed in text ink beside each bar. */
export function RankedBars({ title, rows, currency, countLabel, empty }: { title: string; rows: { label: string; amount: number; count: number }[]; currency: string; countLabel: string; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => Number(r.amount)));
  return (
    <figure className="viz-root">
      <figcaption className="mb-3 font-semibold">{title}</figcaption>
      {rows.length === 0 ? <p className="text-[0.9rem] text-ink-muted">{empty}</p> : (
        <ol className="grid gap-2.5">
          {rows.map((r) => (
            <li key={r.label} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto] items-center gap-3 text-[0.88rem]" title={`${r.label}: ${money(r.amount, currency)}, ${r.count} ${countLabel}`}>
              <span className="truncate">{r.label}</span>
              <span className="h-2.5 rounded-r-[4px] bg-[var(--series-1)]" style={{ width: `${Math.max(1, (Number(r.amount) / max) * 100)}%` }} aria-hidden="true" />
              <span className="tabular-nums">{money(r.amount, currency)}<span className="ml-2 text-ink-muted">{r.count} {countLabel}</span></span>
            </li>
          ))}
        </ol>
      )}
    </figure>
  );
}
