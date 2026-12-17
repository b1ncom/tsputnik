import { geoConicEqualArea, geoPath } from "d3-geo";
import { select } from "d3-selection";
import "d3-transition";
import { zoom, zoomIdentity, type ZoomBehavior } from "d3-zoom";
import { useEffect, useMemo, useRef, useState } from "react";
import { METRICS, PERIODS, bin, fmtDate, fmtInt, fmtPct, fmtWeek, periodHint, regionValue, type Data, type Metric } from "./data";
import { Panel } from "./Panel";

const W = 1000;
const H = 560;
const HEAT = [0, 1, 2, 3, 4].map((i) => `var(--heat-${i})`);

// city points: one sequential ramp (share down), reused from the heat scale
const PT_BINS = [8, 20, 40, 65];
const ptColor = (sevPct: number) => HEAT[bin(PT_BINS, sevPct)];

type Node = { name: string | null; count: number; down: number; xy: [number, number] };

export type PointsAt = { snap: number; month: string | null };

/** Which Atlas snapshot and Censored Planet month correspond to a week. */
export function pointsAt(data: Data, week: number): PointsAt {
  const day = data.weeks[week];
  let snap = -1;
  data.atlas?.snapshots.forEach((s, i) => {
    if (s <= day) snap = i;
  });
  const m = day.slice(0, 7);
  const months = data.cp?.months ?? [];
  const month = months.includes(m) ? m : months.length && m > months[months.length - 1] ? months[months.length - 1] : null;
  return { snap, month };
}

export const cpBlocked = (cells: [number, number][] | undefined, domains: string[]) =>
  (cells ?? []).flatMap(([n, bad], i) => (n >= 2 && bad / n >= 0.5 ? [domains[i]] : []));

type Tip = { x: number; y: number; title: string; lines: string[] };

export function MapView({ data }: { data: Data }) {
  const [metric, setMetric] = useState<Metric>(data.ooni ? "ooni" : "ioda");
  const [week, setWeek] = useState(Math.max(0, data.weeks.length - 2)); // the current week is still filling up
  const [sel, setSel] = useState<string | null>(null);
  const [layers, setLayers] = useState({ atlas: false, cp: false });
  const [tip, setTip] = useState<Tip | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [t, setT] = useState({ x: 0, y: 0, k: 1 });
  const [playing, setPlaying] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown>>(null);

  const { paths, project } = useMemo(() => {
    const projection = geoConicEqualArea().rotate([-100, 0]).parallels([52, 68]).fitExtent([[12, 12], [W - 12, H - 12]], data.regions);
    const path = geoPath(projection);
    return { paths: data.regions.features.map((f) => ({ id: f.properties.id, name: f.properties.name_ru, d: path(f) ?? "" })), project: projection };
  }, [data.regions]);

  useEffect(() => {
    const z = zoom<SVGSVGElement, unknown>().scaleExtent([1, 40]).translateExtent([[0, 0], [W, H]]).on("zoom", (e) => setT({ x: e.transform.x, y: e.transform.y, k: e.transform.k }));
    zoomRef.current = z;
    select(svgRef.current!).call(z).on("dblclick.zoom", null);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setWeek((w) => (w >= data.weeks.length - 1 ? (setPlaying(false), w) : w + 1)), 110);
    return () => clearInterval(id);
  }, [playing, data.weeks.length]);

  const m = METRICS[metric];
  const at = useMemo(() => pointsAt(data, week), [data, week]);
  const [periodW, setPeriodW] = useState(4);
  const values = useMemo(() => Object.fromEntries(paths.map((p) => [p.id, regionValue(data, metric, p.id, week, periodW)])), [data, metric, week, periodW, paths]);

  const strip = useMemo(() => {
    if (metric === "ioda")
      return data.weeks.map((_, w) => {
        let c = 0;
        let any = false;
        for (const id in data.iodaWeekly) {
          const v = data.iodaWeekly[id][w];
          if (v != null) any = true;
          if (v != null && v >= 30) c++;
        }
        return any ? c : null;
      });
    const n = data.ooni?.national;
    return data.weeks.map((_, w) => (n && n.n[w] >= 200 ? (n.bad[w] / n.n[w]) * 100 : null));
  }, [data, metric]);

  const zoomBy = (f: number) => select(svgRef.current!).transition().duration(200).call(zoomRef.current!.scaleBy, f);
  const reset = () => select(svgRef.current!).transition().duration(250).call(zoomRef.current!.transform, zoomIdentity);
  const move = (e: React.PointerEvent, title: string, lines: string[]) => setTip({ x: e.clientX, y: e.clientY, title, lines });

  const pointsOn = (layers.atlas && !!data.atlas && at.snap >= 0) || (layers.cp && !!data.cp && at.month != null);

  // One glowing node per city, Valve-telemetry style: size by sample count, glow by share down.
  const nodes = useMemo(() => {
    const build = (items: { lon: number; lat: number; city: string | null; present: boolean; down: boolean }[]) => {
      const m = new Map<string, { lon: number; lat: number; count: number; down: number; name: string | null }>();
      for (const it of items) {
        if (!it.present) continue;
        const key = it.city ?? `~${it.lon.toFixed(1)},${it.lat.toFixed(1)}`;
        const a = m.get(key) ?? { lon: 0, lat: 0, count: 0, down: 0, name: it.city };
        a.lon += it.lon;
        a.lat += it.lat;
        a.count++;
        if (it.down) a.down++;
        m.set(key, a);
      }
      return [...m.values()].map((a) => ({ name: a.name, count: a.count, down: a.down, xy: project([a.lon / a.count, a.lat / a.count]) as [number, number] }));
    };
    const atlas = layers.atlas && data.atlas && at.snap >= 0
      ? build(data.atlas.probes.map((p) => ({ lon: p.lon, lat: p.lat, city: p.city, present: "CD".includes(p.s[at.snap]), down: p.s[at.snap] === "D" })))
      : [];
    const cp = layers.cp && data.cp && at.month
      ? build(data.cp.points.map((p) => ({ lon: p.lon, lat: p.lat, city: p.city, present: !!p.m[at.month!], down: !!p.m[at.month!] && cpBlocked(p.m[at.month!], data.cp!.domains).length > 0 })))
      : [];
    return { atlas: atlas.sort((a, b) => a.down / a.count - b.down / b.count), cp: cp.sort((a, b) => a.down / a.count - b.down / b.count) };
  }, [data, layers.atlas, layers.cp, at.snap, at.month, project]);

  // screen-stable radius: >=4px (8px mark) at any zoom, growing with sample count
  const nodeR = (c: number) => Math.min(20, 4 + Math.sqrt(c) * 1.4) / t.k;

  const renderNode = (nd: Node, i: number, layer: "atlas" | "cp") => {
    const [x, y] = nd.xy;
    const sev = (nd.down / nd.count) * 100;
    const R = nodeR(nd.count);
    const name = nd.name ?? "Вне крупных городов";
    const lines =
      layer === "atlas"
        ? [`${nd.count - nd.down} зонд. на связи из ${nd.count}`, `RIPE Atlas, снимок ${fmtDate(data.atlas!.snapshots[at.snap])}`]
        : [nd.down ? `${nd.down} серв. с блокировками из ${nd.count}` : `${nd.count} серв., блокировок нет`, `Censored Planet, ${fmtDate(at.month + "-01", false)}`];
    // 2px surface ring separates overlapping marks; shape tells the two layers apart
    const common = { fill: ptColor(sev), stroke: "var(--surface)", strokeWidth: 2, style: { vectorEffect: "non-scaling-stroke" as const } };
    return layer === "atlas" ? (
      <circle key={`a${i}`} className="pt" cx={x} cy={y} r={R} {...common} onPointerMove={(e) => move(e, name, lines)} />
    ) : (
      <rect key={`c${i}`} className="pt" x={x - R} y={y - R} width={R * 2} height={R * 2} transform={`rotate(45 ${x} ${y})`} {...common} onPointerMove={(e) => move(e, name, lines)} />
    );
  };

  const stripMax = Math.max(1, ...strip.map((v) => v ?? 0));
  const onStrip = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.type === "pointermove" && !(e.buttons & 1)) return;
    const b = e.currentTarget.getBoundingClientRect();
    setPlaying(false);
    setWeek(Math.max(0, Math.min(data.weeks.length - 1, Math.round(((e.clientX - b.left) / b.width) * (data.weeks.length - 1)))));
  };
  const years = data.weeks.flatMap((w, i) => (i > 0 && data.weeks[i - 1].slice(0, 4) !== w.slice(0, 4) ? [{ i, y: w.slice(0, 4) }] : []));
  const events = (data.tspu?.timeline ?? []).flatMap((ev) => {
    const d = ev.date.length === 7 ? `${ev.date}-15` : ev.date;
    const i = data.weeks.findIndex((w, k) => w <= d && (data.weeks[k + 1] ?? "9999") > d);
    return i >= 0 ? [{ i, ev }] : [];
  });
  const nW = data.weeks.length - 1;

  return (
    <div className="mapview">
      <div className="mapcol">
        <div className="mapwrap">
          <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" onPointerLeave={() => setTip(null)}>
            <defs>
              <pattern id="nodata" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="4" height="4" fill="var(--nodata-a)" />
                <rect width="2" height="4" fill="var(--nodata-b)" />
              </pattern>
            </defs>
            <g transform={`translate(${t.x},${t.y}) scale(${t.k})`}>
              {paths.map((p) => {
                const { v, n } = values[p.id];
                return (
                  <path
                    key={p.id}
                    d={p.d}
                    className="region"
                    onPointerEnter={() => setHot(p.id)}
                    onPointerLeave={() => setHot((h) => (h === p.id ? null : h))}
                    fill={pointsOn ? "var(--land)" : v == null ? "url(#nodata)" : HEAT[bin(m.bins, v)]}
                    onClick={() => setSel(sel === p.id ? null : p.id)}
                    onPointerMove={(e) => move(e, p.name, [v == null ? (metric === "ooni" ? `мало данных ${periodHint(periodW)}` : "мало данных за эту неделю") : `${m.unit} ${fmtPct(v)}`, ...(n != null && n > 0 ? [`замеров ${periodHint(periodW)}: ${fmtInt(n)}`] : [])])}
                  />
                );
              })}
              {hot && hot !== sel && <path d={paths.find((p) => p.id === hot)?.d} className="outline hot" />}
              {sel && <path d={paths.find((p) => p.id === sel)?.d} className="outline sel" />}
              {nodes.atlas.map((nd, i) => renderNode(nd, i, "atlas"))}
              {nodes.cp.map((nd, i) => renderNode(nd, i, "cp"))}
              {t.k >= 4 &&
                [...nodes.atlas, ...nodes.cp]
                  .filter((nd) => nd.name && nd.count >= 2)
                  .map((nd) => (
                    <text key={`l${nd.name}${nd.xy[0]}`} className="citylabel" x={nd.xy[0] + nodeR(nd.count) + 2 / t.k} y={nd.xy[1] + 3 / t.k} style={{ fontSize: 11 / t.k, strokeWidth: 3 / t.k }}>
                      {nd.name}
                    </text>
                  ))}
            </g>
          </svg>

          <div className="float controls">
            <div className="seg">
              {(Object.keys(METRICS) as Metric[]).map((k) => (
                <button key={k} className={metric === k ? "on" : ""} onClick={() => setMetric(k)} disabled={k === "ioda" ? !data.ioda : !data.ooni}>
                  {METRICS[k].label}
                </button>
              ))}
            </div>
            {(data.atlas || data.cp) && <span className="sep" />}
            {data.atlas && (
              <button className={`toggle${layers.atlas ? " on" : ""}`} aria-pressed={layers.atlas} onClick={() => setLayers({ ...layers, atlas: !layers.atlas })}>
                <svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill={layers.atlas ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" /></svg>
                Зонды RIPE Atlas
              </button>
            )}
            {data.cp && (
              <button className={`toggle${layers.cp ? " on" : ""}`} aria-pressed={layers.cp} onClick={() => setLayers({ ...layers, cp: !layers.cp })}>
                <svg viewBox="0 0 10 10"><rect x="1.5" y="1.5" width="7" height="7" transform="rotate(45 5 5)" fill={layers.cp ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" /></svg>
                Серверы Censored Planet
              </button>
            )}
            {metric === "ooni" && (
              <>
                <span className="sep" />
                <span className="ctl-label small muted">Усреднение</span>
                <div className="seg mini">
                  {PERIODS.map((p) => (
                    <button key={p.weeks} className={periodW === p.weeks ? "on" : ""} onClick={() => setPeriodW(p.weeks)}>{p.label}</button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="float zoom">
            <button onClick={() => zoomBy(1.8)} aria-label="Приблизить">+</button>
            <button onClick={() => zoomBy(1 / 1.8)} aria-label="Отдалить">−</button>
            <button onClick={reset} aria-label="Показать всю карту" title="Показать всю карту">
              <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M1 5V1h4M9 1h4v4M13 9v4H9M5 13H1V9" /></svg>
            </button>
          </div>

          <div className="float legend">
            {pointsOn ? (
              <>
                <div className="t">{layers.atlas ? "Города с зондами RIPE Atlas" : "Города с серверами Censored Planet"}</div>
                <div className="d small muted">{layers.atlas ? "Доля зондов не на связи" : "Доля серверов с блокировками"}</div>
                <div className="scale">
                  {HEAT.map((c) => <b key={c} style={{ background: c }} />)}
                </div>
                <div className="ticks num" style={{ gridTemplateColumns: "repeat(5, 1fr)" }}>
                  {PT_BINS.map((b) => <span key={b}>{b}%</span>)}
                  <span className="e" />
                </div>
                <div className="legend-size">
                  {[2, 12, 40].map((c) => <span key={c} className="sizedot" style={{ width: Math.min(20, 4 + Math.sqrt(c) * 1.4) * 2, height: Math.min(20, 4 + Math.sqrt(c) * 1.4) * 2 }} />)}
                  <span className="small muted">размер — число {layers.atlas ? "зондов" : "серверов"} в городе</span>
                </div>
              </>
            ) : (
              <>
                <div className="t">{m.title}</div>
                <div className="d small muted">{m.hint}{metric === "ooni" ? ` Усреднено ${periodHint(periodW)}.` : ""}</div>
                <div className="scale">
                  {HEAT.map((c) => <b key={c} style={{ background: c }} />)}
                  <span />
                  <b className="nd" />
                </div>
                <div className="ticks num">
                  {m.bins.map((b) => <span key={b}>{b}%</span>)}
                  <span className="e" />
                  <span />
                  <span className="nd">нет данных</span>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="timeline">
          <button className="play" onClick={() => (week >= nW && !playing ? (setWeek(0), setPlaying(true)) : setPlaying(!playing))} aria-label={playing ? "Пауза" : "Проиграть историю"}>
            {playing ? <svg viewBox="0 0 12 12"><rect x="1.5" y="1" width="3.2" height="10" rx="1" /><rect x="7.3" y="1" width="3.2" height="10" rx="1" /></svg> : <svg viewBox="0 0 12 12"><path d="M2.5 1.2v9.6a.6.6 0 0 0 .9.5l8-4.8a.6.6 0 0 0 0-1l-8-4.8a.6.6 0 0 0-.9.5z" /></svg>}
          </button>
          <div className="head">
            <span className="date">{fmtWeek(data.weeks[week])}</span>
            <span className="cap muted small">
              {metric === "ioda" ? "регионов с падением связности от 30%" : "аномалий в замерах OONI по стране"}
              {strip[week] != null && <>: <b className="num" style={{ color: "var(--ink)" }}>{metric === "ioda" ? strip[week] : fmtPct(strip[week]!)}</b></>}
            </span>
          </div>
          <div className="strip" onPointerDown={onStrip} onPointerMove={onStrip}>
            <svg viewBox={`0 0 ${nW + 1} 42`} preserveAspectRatio="none">
              {strip.map((v, i) => (v ? <rect key={i} x={i + 0.12} width={0.76} y={42 - (v / stripMax) * 30} height={(v / stripMax) * 30} fill={i === week ? "var(--ink)" : "var(--heat)"} opacity={i === week ? 1 : 0.75} /> : null))}
              <line x1="0" x2={nW + 1} y1="42" y2="42" stroke="var(--axis)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </svg>
            {events.map(({ i, ev }, k) => (
              <span key={k} className="evt" style={{ left: `${((i + 0.5) / (nW + 1)) * 100}%` }} onPointerMove={(e) => move(e, ev.title_ru, [fmtDate(ev.date, ev.date.length > 7), ev.text_ru])} onPointerLeave={() => setTip(null)} onPointerDown={(e) => (e.stopPropagation(), setWeek(i))} />
            ))}
            <span className="knob" style={{ left: `${((week + 0.5) / (nW + 1)) * 100}%` }} />
            {years.map((yv) => (
              <span key={yv.y} className="yr num" style={{ left: `${(yv.i / (nW + 1)) * 100}%` }}>{yv.y}</span>
            ))}
          </div>
        </div>
      </div>

      <Panel data={data} metric={metric} week={week} sel={sel} setSel={setSel} at={at} values={values} />

      {tip && (
        <div className="tip" style={{ left: Math.min(tip.x + 14, window.innerWidth - 290), top: tip.y + 14 }}>
          <b>{tip.title}</b>
          {tip.lines.map((l) => (
            <div key={l}>{l}</div>
          ))}
        </div>
      )}
    </div>
  );
}
