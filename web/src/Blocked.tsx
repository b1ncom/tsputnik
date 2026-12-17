import { TimeChart } from "./charts";
import { fmtDate, fmtInt, fmtPct, fmtWeek, type Counts, type Data } from "./data";

const TEST_NAMES: Record<string, string> = {
  telegram: "Telegram",
  whatsapp: "WhatsApp",
  signal: "Signal",
  facebook_messenger: "Facebook Messenger",
  tor: "Tor",
  torsf: "Tor через Snowflake",
  psiphon: "Psiphon",
};

/** Four-week pooled anomaly rate, null where the sample is too small. */
const rate = (c: Counts, min = 40) =>
  c.n.map((_, w) => {
    let n = 0, bad = 0;
    for (let k = Math.max(0, w - 3); k <= w; k++) (n += c.n[k]), (bad += c.bad[k]);
    return n >= min ? (bad / n) * 100 : null;
  });

const Meter = ({ v }: { v: number }) => (
  <span className="meter"><b style={{ width: `${Math.min(100, v)}%` }} /></span>
);

export function Blocked({ data }: { data: Data }) {
  const o = data.ooni;
  if (!o) return <div className="load">Данные OONI ещё не загружены. Запустите ETL: uv run tsputnik-etl ooni</div>;
  const cp = data.cp;
  const month = cp?.months[cp.months.length - 1];
  const cpRows = cp && month
    ? cp.domains.map((d, i) => {
        let pts = 0, blocked = 0;
        for (const p of cp.points) {
          const c = p.m[month]?.[i];
          if (!c || c[0] < 2) continue;
          pts++;
          if (c[1] / c[0] >= 0.5) blocked++;
        }
        return { d, pts, blocked };
      }).filter((r) => r.pts > 0).sort((a, b) => b.blocked / b.pts - a.blocked / a.pts)
    : [];
  const tests = Object.entries(o.tests).filter(([, c]) => c.n.some(Boolean));
  const half = Math.ceil(o.domains.top.length / 2);

  return (
    <div className="page">
      <div className="inner">
        <h1>Что не открывается в России</h1>
        <p className="lead">
          Добровольцы запускают OONI Probe на своих телефонах и компьютерах. Аномалия — это когда сайт или сервис повёл себя не так, как в контрольной сети за пределами России: не открылся, оборвался, подсунул чужой сертификат. Чаще всего за аномалией стоит блокировка, но сбой у самого сайта тоже её даёт.
        </p>

        <section>
          <h2>Мессенджеры и средства обхода</h2>
          <div className="note">Доля замеров с аномалией с 2021 года, окно 4 недели. Крупное число — последнее значение.</div>
          <div className="multiples">
            {tests.map(([k, c]) => {
              const r = rate(c);
              const last = [...r].reverse().find((v) => v != null);
              return (
                <div className="multiple" key={k}>
                  <div>{TEST_NAMES[k] ?? k}</div>
                  <div className="v num">{last == null ? "—" : fmtPct(last)}</div>
                  <TimeChart values={r} labels={o.weeks} label={fmtWeek} format={(v) => `${Math.round(v)}%`} height={64} max={100} />
                </div>
              );
            })}
          </div>
        </section>

        <section>
          <h2>Категории сайтов</h2>
          <div className="note">Аномалии в проверках сайтов за 90 дней. Списки сайтов составляют исследователи цензуры, поэтому проценты относятся к этим спискам, а не ко всему интернету.</div>
          <div className="cols">
            {[o.categories.slice(0, 9), o.categories.slice(9, 18)].map((part, i) => (
              <div className="rows" key={i}>
                {part.map((c) => (
                  <div className="row" key={c.code}>
                    <span className="name">{c.name}<span className="meta num">{fmtInt(c.n)}</span></span>
                    <span className="num">{fmtPct((c.bad / c.n) * 100)}</span>
                    <Meter v={(c.bad / c.n) * 100} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>

        {cpRows.length > 0 && (
          <section>
            <h2>Проверка снаружи</h2>
            <div className="note">Censored Planet шлёт HTTPS-запрос с именем сайта на серверы в России и ждёт ответ. Данные за {fmtDate(month + "-01", false)}. Серверы стоят в дата-центрах, а ТСПУ ставят ближе к абонентам, поэтому снаружи видно меньше блокировок, чем изнутри.</div>
            <div className="tablewrap" style={{ maxWidth: 680 }}>
              <table>
                <thead><tr><th>Домен</th><th className="r">Серверов</th><th className="r">Ответ не дошёл</th></tr></thead>
                <tbody>
                  {cpRows.map((r) => (
                    <tr key={r.d}><td>{r.d}</td><td className="r num">{r.pts}</td><td className="r num">{fmtPct((r.blocked / r.pts) * 100)}<Meter v={(r.blocked / r.pts) * 100} /></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section>
          <h2>Домены</h2>
          <div className="note">
            За 30 дней OONI проверил {fmtInt(o.domains.tested)} доменов хотя бы по 150 раз. У {fmtInt(o.domains.blocked)} из них аномалия в половине замеров или чаще. Ниже первые {o.domains.top.length}: слева доля аномалий, справа доля замеров, где провайдер показал заглушку.
          </div>
          <div className="cols">
            {[o.domains.top.slice(0, half), o.domains.top.slice(half)].map((part, i) => (
              <div className="tablewrap" key={i}>
                <table>
                  <thead><tr><th>Домен</th><th className="r">Аномалии</th><th className="r">Заглушка</th></tr></thead>
                  <tbody>
                    {part.map((d) => (
                      <tr key={d.d}>
                        <td>{d.d}</td>
                        <td className="r num">{fmtPct((d.bad / d.n) * 100)}</td>
                        <td className="r num">{fmtPct((d.conf / d.n) * 100)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
