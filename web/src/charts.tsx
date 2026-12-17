import { useId, useRef, useState } from "react";

type Num = number | null;

/** Single-series time chart with a crosshair tooltip. */
export function TimeChart(props: {
  values: Num[];
  labels: string[];
  format: (v: number) => string;
  label?: (iso: string) => string;
  height?: number;
  max?: number;
  cursor?: number;
  kind?: "area" | "bars";
}) {
  const { values, labels, format, height = 84, cursor, kind = "area", label = (s) => s } = props;
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const id = useId();
  const W = 340;
  const H = height;
  const n = values.length;
  const peak = Math.max(props.max ?? 0, ...values.map((v) => v ?? 0), 1e-9);
  const x = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * W);
  const y = (v: number) => H - (v / peak) * (H - 2);

  let line = "";
  let area = "";
  let start = -1;
  values.forEach((v, i) => {
    if (v == null) {
      if (start >= 0) area += `L${x(i - 1)},${H}L${x(start)},${H}Z`;
      start = -1;
      return;
    }
    const cmd = start < 0 ? "M" : "L";
    line += `${cmd}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    area += `${cmd}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    if (start < 0) start = i;
  });
  if (start >= 0) area += `L${x(n - 1)},${H}L${x(start)},${H}Z`;

  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
  };
  const years: { i: number; y: string }[] = [];
  labels.forEach((l, i) => {
    const yr = l.slice(0, 4);
    if (i > 0 && labels[i - 1].slice(0, 4) !== yr) years.push({ i, y: yr });
  });
  const hv = hover != null ? values[hover] : null;
  const bw = Math.max(0.7, W / n - 0.5);

  return (
    <div className="chart">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--heat)" stopOpacity="0.28" />
            <stop offset="1" stopColor="var(--heat)" stopOpacity="0.03" />
          </linearGradient>
        </defs>
        <line x1="0" x2={W} y1={y(peak)} y2={y(peak)} stroke="var(--line)" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
        {years.map((t) => (
          <line key={t.y} x1={x(t.i)} x2={x(t.i)} y1="0" y2={H} stroke="var(--line)" vectorEffect="non-scaling-stroke" />
        ))}
        {kind === "area" ? (
          <>
            <path d={area} fill={`url(#${id})`} />
            <path d={line} fill="none" stroke="var(--heat)" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </>
        ) : (
          values.map((v, i) => (v ? <rect key={i} x={x(i) - bw / 2} width={bw} y={y(v)} height={H - y(v)} fill="var(--heat)" /> : null))
        )}
        <line x1="0" x2={W} y1={H} y2={H} stroke="var(--axis)" vectorEffect="non-scaling-stroke" />
        {cursor != null && cursor >= 0 && cursor < n && <line x1={x(cursor)} x2={x(cursor)} y1="0" y2={H} stroke="var(--ink)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="var(--ink-2)" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="peak num">{format(peak)}</div>
      <div className="years">
        {years.map((t) => (
          <span key={t.y} className="num" style={{ left: `calc(${(x(t.i) / W) * 100}% + 3px)` }}>{t.y}</span>
        ))}
      </div>
      {hover != null && (
        <div className="tt" style={{ left: `${Math.min(82, Math.max(18, (x(hover) / W) * 100))}%` }}>
          <span>{label(labels[hover])}</span> <b className="num">{hv == null ? "нет данных" : format(hv)}</b>
        </div>
      )}
    </div>
  );
}

export function Spark({ values }: { values: Num[] }) {
  const W = 88;
  const H = 20;
  const peak = Math.max(...values.map((v) => v ?? 0), 1e-9);
  let d = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v == null) return void (pen = false);
    d += `${pen ? "L" : "M"}${((i / Math.max(1, values.length - 1)) * W).toFixed(1)},${(H - 2 - (v / peak) * (H - 4)).toFixed(1)}`;
    pen = true;
  });
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <path d={d} fill="none" stroke="var(--ink-2)" strokeWidth="1.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
