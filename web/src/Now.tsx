import { useMemo, useState } from "react";
import { fmtDate, fmtInt, fmtPct, type Data, type Service } from "./data";

/** Status thresholds on the 30-day anomaly rate. Below `ok` a service mostly works;
    above `blocked` it mostly fails; between, it is unstable or partly blocked. */
const OK = 20;
const BLOCKED = 65;
type State = "ok" | "part" | "blocked";
const stateOf = (rate: number): State => (rate >= BLOCKED ? "blocked" : rate >= OK ? "part" : "ok");
const LABEL: Record<State, string> = { ok: "работает", part: "с перебоями", blocked: "в основном не работает" };
const DOT: Record<State, string> = { ok: "var(--good)", part: "var(--warn)", blocked: "var(--heat-3)" };

const rate = (c: [number, number]) => (c[0] ? (c[1] / c[0]) * 100 : null);
const MIN = 100;
const MIN_REG = 40;

export function Now({ data }: { data: Data }) {
  const o = data.ooni;
  const [open, setOpen] = useState<string | null>(null);
  const names = useMemo(() => Object.fromEntries(data.regions.features.map((f) => [f.properties.id, f.properties.name_ru])), [data.regions]);
  if (!o?.services) return <div className="load">Данные OONI ещё не загружены.</div>;

  const list = o.services.list;
  const groups = [...new Set(list.map((s) => s.group))];
  const tally = { ok: 0, part: 0, blocked: 0, unknown: 0 };
  for (const s of list) {
    const r = s.national[0] >= MIN ? rate(s.national)! : null;
    if (r == null) tally.unknown++;
    else tally[stateOf(r)]++;
  }

  const regionBreak = (s: Service) =>
    Object.entries(s.regions)
      .map(([id, c]) => ({ id, name: names[id], n: c[0], r: rate(c) }))
      .filter((x) => x.n >= MIN_REG && x.r != null)
      .sort((a, b) => b.r! - a.r!);

  return (
    <div className="page">
      <div className="inner">
        <h1>Что сейчас работает, а что нет</h1>
        <p className="lead">
          Срез по замерам OONI за последние 30 дней ({fmtDate(o.services.since)} — {fmtDate(o.services.until)}). Доля замеров с аномалией: до {OK}% сервис в основном открывается, выше {BLOCKED}% — в основном нет. Это взгляд добровольцев изнутри страны, у разных операторов и регионов картина разная.
        </p>

        <div className="board-sum">
          {([["blocked", tally.blocked], ["part", tally.part], ["ok", tally.ok]] as const).map(([k, v]) => (
            <div className="bs" key={k}>
              <span className="bs-dot" style={{ background: DOT[k] }} />
              <span className="num bs-n">{v}</span>
              <span className="muted">{LABEL[k]}</span>
            </div>
          ))}
        </div>

        {groups.map((g) => (
          <section key={g}>
            <h2>{g}</h2>
            <div className="board">
              {list.filter((s) => s.group === g).map((s) => {
                const r = s.national[0] >= MIN ? rate(s.national)! : null;
                const st = r == null ? null : stateOf(r);
                const regs = regionBreak(s);
                const isOpen = open === s.id;
                return (
                  <div className={`service${isOpen ? " open" : ""}`} key={s.id}>
                    <button className="service-head" onClick={() => setOpen(isOpen ? null : s.id)} disabled={!regs.length}>
                      <span className="dot" style={{ background: st ? DOT[st] : "var(--axis)" }} />
                      <span className="service-name">{s.name}</span>
                      <span className="service-rate num">{r == null ? "мало данных" : fmtPct(r)}</span>
                      <span className="service-state muted">{st ? LABEL[st] : ""}</span>
                      {regs.length > 0 && <span className="chev" aria-hidden>{isOpen ? "–" : "+"}</span>}
                    </button>
                    {st && <div className="service-track"><b style={{ width: `${r}%`, background: DOT[st] }} /></div>}
                    {isOpen && regs.length > 0 && (
                      <div className="service-regs">
                        <div className="muted small" style={{ marginBottom: 6 }}>По регионам, где хватает замеров ({fmtInt(regs.reduce((a, b) => a + b.n, 0))} за месяц):</div>
                        <div className="reg-grid">
                          {regs.map((x) => (
                            <div className="reg" key={x.id}>
                              <span className="dot sm" style={{ background: DOT[stateOf(x.r!)] }} />
                              <span className="reg-name">{x.name}</span>
                              <span className="num muted">{fmtPct(x.r!)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}

        <p className="muted small" style={{ marginTop: 48 }}>
          «Википедия» стоит здесь как контроль: её не блокируют, и её низкая доля аномалий показывает, что метод не выдаёт блокировку там, где её нет. Сайт сервиса (например Proton VPN) и сам сервис — разные вещи: заблокированный сайт не всегда значит, что протокол не проходит.
        </p>
      </div>
    </div>
  );
}
