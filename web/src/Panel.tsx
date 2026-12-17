import { Spark, TimeChart } from "./charts";
import { METRICS, MIN_OONI, fmtInt, fmtPct, fmtWeek, type Data, type Metric } from "./data";
import { cpBlocked, type PointsAt } from "./MapView";

type Props = {
  data: Data;
  metric: Metric;
  week: number;
  sel: string | null;
  setSel: (id: string | null) => void;
  at: PointsAt;
  values: Record<string, { v: number | null; n?: number }>;
};

const Stat = ({ v, l }: { v: string; l: string }) => (
  <div className="stat">
    <div className="v num">{v}</div>
    <div className="l">{l}</div>
  </div>
);

const short = (s: string) => s.replace(/^(PJSC|JSC|LLC|OJSC|CJSC|OOO|Ltd\.?|Joint Stock Company|Public Joint Stock Company)\s+/i, "").replace(/"/g, "");
const Meter = ({ v }: { v: number }) => (
  <span className="meter"><b style={{ width: `${Math.min(100, v)}%` }} /></span>
);

export function Panel(p: Props) {
  return <aside className="panel">{p.sel ? <Region {...p} id={p.sel} /> : <Country {...p} />}</aside>;
}

function Country({ data, metric, week, setSel, at, values }: Props) {
  const names = Object.fromEntries(data.regions.features.map((f) => [f.properties.id, f.properties.name_ru]));
  const ranked = Object.entries(values)
    .filter(([, x]) => x.v != null && x.v > 0)
    .sort((a, b) => b[1].v! - a[1].v!)
    .slice(0, 10);
  const nat = data.ooni?.national;
  const down = Object.values(data.iodaWeekly).filter((s) => (s[week] ?? 0) >= 30).length;
  const probes = data.atlas && at.snap >= 0 ? data.atlas.probes.filter((x) => "CD".includes(x.s[at.snap])) : [];
  const federal = (data.ooni?.federal ?? []).filter((f) => f.n >= MIN_OONI);
  return (
    <>
      <h2>Россия</h2>
      <div className="sub muted">{fmtWeek(data.weeks[week])}. Нажмите на регион, чтобы открыть его.</div>
      <div className="stats">
        {data.ioda && <Stat v={String(down)} l="регионов, где связность упала на 30% и больше" />}
        {nat && nat.n[week] > 0 && <Stat v={fmtPct((nat.bad[week] / nat.n[week]) * 100)} l={`аномалий в ${fmtInt(nat.n[week])} замерах OONI`} />}
        {probes.length > 0 && <Stat v={`${probes.filter((x) => x.s[at.snap] === "C").length}/${probes.length}`} l="зондов RIPE Atlas на связи" />}
        {data.ooni && <Stat v={fmtInt(data.ooni.domains.blocked)} l={`доменов не открываются из ${fmtInt(data.ooni.domains.tested)} проверенных за месяц`} />}
      </div>

      <section>
        <h3>{metric === "ioda" ? "Где связность упала сильнее" : "Где аномалий больше"}</h3>
        <div className="note small muted">{METRICS[metric].hint}</div>
        {ranked.length === 0 ? (
          <div className="empty">{metric === "ioda" ? "На этой неделе заметных падений нет." : "За эту неделю замеров не хватает."}</div>
        ) : (
          <div className="rows">
            {ranked.map(([id, x]) => (
              <button className="row" key={id} onClick={() => setSel(id)}>
                <span className="name">{names[id]}</span>
                <span className="num">{fmtPct(x.v!)}</span>
                <Meter v={x.v!} />
              </button>
            ))}
          </div>
        )}
      </section>

      {federal.length > 0 && (
        <section>
          <h3>Федеральные операторы</h3>
          <div className="note small muted">Аномалии в замерах OONI за 13 недель. Эти сети работают по всей стране, и замер не сообщает, из какого он региона, поэтому на карте их нет.</div>
          <div className="rows">
            {federal.map((f) => (
              <div className="row" key={f.asn}>
                <span className="name">{short(f.name)}<span className="meta num">AS{f.asn}</span></span>
                <span className="num">{fmtPct((f.bad / f.n) * 100)}</span>
                <Meter v={(f.bad / f.n) * 100} />
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function Region({ data, week, setSel, at, id }: Props & { id: string }) {
  const f = data.regions.features.find((x) => x.properties.id === id)!;
  const iodaW = data.iodaWeekly[id];
  const oo = data.ooni?.regions[id];
  const pooled = oo
    ? data.weeks.map((_, w) => {
        let n = 0, bad = 0;
        for (let k = Math.max(0, w - 3); k <= w; k++) (n += oo.n[k] ?? 0), (bad += oo.bad[k] ?? 0);
        return n >= MIN_OONI ? (bad / n) * 100 : null;
      })
    : null;
  const ops = data.operators?.regions[id] ?? [];
  const provs = data.ooni?.providers[id] ?? [];
  const io = data.ioda?.regions[id];
  const lastPing = io ? [...io.ping].reverse().find((v) => v != null) : null;

  const cities = new Map<string, { on: number; total: number; cp: number; blocked: Set<string> }>();
  const city = (name: string | null) => {
    const k = name ?? "Вне крупных городов";
    if (!cities.has(k)) cities.set(k, { on: 0, total: 0, cp: 0, blocked: new Set() });
    return cities.get(k)!;
  };
  if (data.atlas && at.snap >= 0)
    for (const pr of data.atlas.probes)
      if (pr.region === id && "CD".includes(pr.s[at.snap])) {
        const c = city(pr.city);
        c.total++;
        if (pr.s[at.snap] === "C") c.on++;
      }
  if (data.cp && at.month)
    for (const pt of data.cp.points)
      if (pt.region === id && pt.m[at.month]) {
        const c = city(pt.city);
        c.cp++;
        cpBlocked(pt.m[at.month], data.cp.domains).forEach((d) => c.blocked.add(d));
      }
  const cityRows = [...cities].sort((a, b) => b[1].total + b[1].cp - (a[1].total + a[1].cp));
  const iv = iodaW?.[week];
  const ov = pooled?.[week];

  return (
    <>
      <button className="back small" onClick={() => setSel(null)}><span aria-hidden>←</span> Вся Россия</button>
      <h2>{f.properties.name_ru}</h2>
      <div className="sub muted">{fmtWeek(data.weeks[week])}</div>
      <div className="stats">
        <Stat v={iv == null ? "—" : fmtPct(iv)} l="падение связности в худший день недели" />
        <Stat v={ov == null ? "—" : fmtPct(ov)} l="аномалий в замерах OONI за 4 недели" />
        {lastPing != null && <Stat v={fmtInt(lastPing)} l="сетей /24 сейчас отвечают на пинг" />}
        {cityRows.length > 0 && <Stat v={String(cityRows.length)} l="городов с точками наблюдения" />}
      </div>

      <section>
        <h3>Связность по неделям</h3>
        <div className="note small muted">Падение числа отвечающих сетей /24 в худший день недели. IODA.</div>
        {iodaW?.some((v) => v != null) ? <TimeChart values={iodaW} labels={data.weeks} label={fmtWeek} format={(v) => `${Math.round(v)}%`} cursor={week} kind="bars" max={50} /> : <div className="empty">IODA не публикует ряд для этого региона.</div>}
      </section>

      <section>
        <h3>Блокировки по неделям</h3>
        <div className="note small muted">Доля замеров OONI с аномалией у местных провайдеров, окно 4 недели.</div>
        {pooled?.some((v) => v != null) ? <TimeChart values={pooled} labels={data.weeks} label={fmtWeek} format={(v) => `${Math.round(v)}%`} cursor={week} /> : <div className="empty">Меньше {MIN_OONI} замеров за 4 недели. У местных провайдеров здесь почти нет зондов OONI.</div>}
      </section>

      <section>
        <h3>Операторы</h3>
        <div className="note small muted">Сколько сетей /24 каждого оператора отвечает на пинг, последние {data.operators?.days ?? 0} дней. Справа — худшее падение за неделю.</div>
        {ops.length === 0 ? <div className="empty">У IODA нет операторов с достаточным числом сетей в этом регионе.</div> : (
          <div className="rows">
            {ops.map((o) => {
              const worst = Math.max(0, ...o.drop.slice(-7).map((v) => v ?? 0));
              return (
                <div className="row" key={o.asn} style={{ gridTemplateColumns: "minmax(0,1fr) auto 44px", alignItems: "center" }}>
                  <span className="name" title={o.org}>{short(o.org || o.name)}<span className="meta num">AS{o.asn}</span></span>
                  <Spark values={o.ping} />
                  <span className="num" style={{ textAlign: "right" }}>{worst ? `−${worst}%` : "0%"}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {provs.length > 0 && (
        <section>
          <h3>Местные провайдеры в замерах OONI</h3>
          <div className="note small muted">Доля аномалий за 13 недель.</div>
          <div className="rows">
            {provs.map((x) => (
              <div className="row" key={x.asn}>
                <span className="name">{short(x.name)}<span className="meta num">{fmtInt(x.n)} замеров</span></span>
                <span className="num">{fmtPct((x.bad / x.n) * 100)}</span>
                <Meter v={(x.bad / x.n) * 100} />
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h3>Города</h3>
        <div className="note small muted">Зонды RIPE Atlas и серверы, которые проверяет Censored Planet. Мельче города открытые данные не делятся.</div>
        {cityRows.length === 0 ? <div className="empty">На эту дату в регионе нет ни зондов, ни серверов.</div> : (
          <div className="rows">
            {cityRows.map(([name, c]) => (
              <div className="row" key={name}>
                <span className="name">{name}</span>
                <span className="num small muted">{[c.total > 0 && `зонды ${c.on}/${c.total}`, c.cp > 0 && `серверов ${c.cp}`].filter(Boolean).join(" · ")}</span>
                {c.blocked.size > 0 && <span className="wide small muted">не открываются: {[...c.blocked].join(", ")}</span>}
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
