import { Spark } from "./charts";
import { fmtDate, fmtInt, fmtPct, type Data, type Fact, type Source } from "./data";

const rateColor = (r: number) => (r >= 0.65 ? "var(--heat-4)" : r >= 0.4 ? "var(--heat-3)" : r >= 0.2 ? "var(--heat-2)" : r >= 0.08 ? "var(--heat-1)" : "var(--good)");

const KIND: Record<string, string> = {
  measured: "измерили исследователи",
  official: "официальный документ",
  reported: "сообщили СМИ",
  vendor: "заявил производитель",
  "tool-doc": "документация инструмента",
  community: "форумы и сообщество",
};

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

const Sources = ({ list }: { list: Source[] }) => (
  <>
    {list.map((s) => (
      <a key={s.url} href={s.url} target="_blank" rel="noreferrer" title={s.title}>{host(s.url)}</a>
    ))}
  </>
);

function FactRow({ f }: { f: Fact }) {
  return (
    <div className="fact">
      <div>
        <div className="k">{f.title_ru}</div>
        {f.value && !f.title_ru.toLowerCase().includes(f.value.toLowerCase()) && <div className="v">{f.value}</div>}
      </div>
      <div className="body">
        <p>{f.text_ru}</p>
        <div className="tags">
          <span className={`kind ${f.kind}`}><i />{KIND[f.kind] ?? f.kind}{f.as_of ? `, ${f.as_of}` : ""}</span>
          {f.confidence === "low" && <span className="weak">слабо подтверждено</span>}
          <Sources list={f.sources} />
        </div>
      </div>
    </div>
  );
}

/** Where the box sits. Only the uncontested layout: in-path near subscribers, rules pushed centrally. */
function Scheme() {
  const boxes = [
    { x: 0, w: 150, t: "Абонент", s: "телефон, роутер" },
    { x: 200, w: 150, t: "Сеть оператора", s: "доступ и агрегация" },
    { x: 400, w: 150, t: "ТСПУ", s: "в разрыве канала", hot: true },
    { x: 600, w: 150, t: "Магистраль", s: "и точки обмена" },
    { x: 800, w: 150, t: "Интернет", s: "сайты и сервисы" },
  ];
  return (
    <div className="scheme">
      <svg viewBox="0 0 950 176" role="img" aria-label="Схема: ТСПУ стоит в сети оператора между абонентом и магистралью, правила приходят из центра управления Роскомнадзора">
        <rect className="box" x="400" y="0" width="150" height="50" rx="6" />
        <text x="475" y="22" textAnchor="middle">ЦМУ ССОП</text>
        <text className="s" x="475" y="39" textAnchor="middle">Роскомнадзор, ГРЧЦ</text>
        <path className="ctl" d="M475 50 V110" />
        <text className="s" x="486" y="84">правила и списки</text>
        {boxes.map((b, i) => (
          <g key={b.t}>
            <rect className={b.hot ? "hot" : "box"} x={b.x} y="112" width={b.w} height="60" rx="6" />
            <text className={b.hot ? "hot-t" : ""} x={b.x + b.w / 2} y="138" textAnchor="middle" fontWeight={b.hot ? 600 : 400}>{b.t}</text>
            <text className={b.hot ? "hot-t" : "s"} x={b.x + b.w / 2} y="156" textAnchor="middle" style={b.hot ? { fontSize: 12, opacity: 0.7 } : undefined}>{b.s}</text>
            {i < boxes.length - 1 && <path className="wire" d={`M${b.x + b.w + 6} 142 H${boxes[i + 1].x - 6}`} />}
          </g>
        ))}
      </svg>
    </div>
  );
}

const Nav = ({ id, children, n }: { id: string; children: React.ReactNode; n?: number }) => (
  <a href={`#${id}`} onClick={(e) => (e.preventDefault(), document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }))}>
    {children}
    {n != null && <span className="num">{n}</span>}
  </a>
);

export function TspuPage({ data }: { data: Data }) {
  const t = data.tspu;
  const b = data.bypass;
  const cc = data.ooni?.circumvention;
  const circ = cc?.list ?? [];
  const sections = t?.sections.filter((s) => s.facts.length) ?? [];
  const usedKinds = [...new Set(sections.flatMap((s) => s.facts.map((f) => f.kind)))];
  const events = t ? [...t.timeline].sort((a, b) => a.date.localeCompare(b.date)) : [];
  return (
    <div className="page">
      <div className="inner">
        <h1>Как устроены ТСПУ</h1>
        <p className="lead">
          ТСПУ — это коробки глубокой инспекции трафика. По закону о «суверенном интернете» операторы ставят их у себя, но настраивает и включает их Роскомнадзор, а оператор к ним не имеет доступа. Весь трафик абонента идёт через такую коробку, и она на каждом пакете решает: пропустить, выбросить или придержать. Ниже — то, что про них удалось собрать из опубликованного, с источником у каждого факта.
        </p>
        <Scheme />
        {!t ? (
          <section><div className="empty">Файла data/tspu_facts.json нет. Справочник появится после сборки данных.</div></section>
        ) : (
          <div className="withnav">
            <nav className="sidenav small">
              {sections.map((s) => <Nav key={s.id} id={`tspu-${s.id}`} n={s.facts.length}>{s.title_ru}</Nav>)}
              {b && b.load.length > 0 && <Nav id="tspu-load" n={b.load.length}>Что их ломает</Nav>}
              {b && b.techniques.length > 0 && <Nav id="tspu-bypass" n={b.techniques.length}>Обход</Nav>}
              {circ.length > 0 && <Nav id="tspu-circ" n={circ.length}>Доступ к обходу</Nav>}
              {events.length > 0 && <Nav id="tspu-timeline" n={events.length}>Хронология</Nav>}
            </nav>
            <div>
              {sections.map((s, i) => (
                <section key={s.id} id={`tspu-${s.id}`}>
                  <h2>{s.title_ru}</h2>
                  {i === 0 && (
                    <div className="keyrow">
                      У каждого факта помечено, откуда он:
                      {usedKinds.map((k) => <span key={k} className={`kind ${k}`}><i />{KIND[k] ?? k}</span>)}
                    </div>
                  )}
                  <div className="facts">{s.facts.map((f, k) => <FactRow key={k} f={f} />)}</div>
                </section>
              ))}

              {b && b.load.length > 0 && (
                <section id="tspu-load">
                  <h2>Что их нагружает и ломает</h2>
                  <p className="note">Коробка держит состояние каждого соединения и разбирает пакеты на лету. На чём она спотыкается — из измерений и из сообщений о сбоях.</p>
                  <div className="facts">{b.load.map((f, k) => <FactRow key={k} f={f} />)}</div>
                </section>
              )}

              {b && b.techniques.length > 0 && (
                <section id="tspu-bypass">
                  <h2>Как обходят</h2>
                  <p className="note">
                    Открытые инструменты обхода и приёмы, на которых они держатся. Обход и фильтр гоняются друг за другом: приём, рабочий в 2022-м, к 2026-му мог умереть, и у разных операторов всё по-разному. Это справочник опубликованного, а не инструкция.
                  </p>
                  <div className="facts">
                    {b.techniques.map((tech, k) => (
                      <div className="fact" key={k}>
                        <div>
                          <div className="k">{tech.name_ru}</div>
                          {tech.tools.length > 0 && <div className="tool-tags">{tech.tools.map((x) => <span key={x} className="tool-tag num">{x}</span>)}</div>}
                        </div>
                        <div className="body">
                          <p>{tech.what_ru}</p>
                          <p className="muted" style={{ marginTop: 6 }}>{tech.status_ru}</p>
                          <div className="tags">
                            <span className={`kind ${tech.kind}`}><i />{KIND[tech.kind] ?? tech.kind}{tech.as_of ? `, ${tech.as_of}` : ""}</span>
                            {tech.confidence === "low" && <span className="weak">слабо подтверждено</span>}
                            <Sources list={tech.sources} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  {b.tools.length > 0 && (
                    <>
                      <h3 style={{ marginTop: 32 }}>Инструменты</h3>
                      <div className="tool-grid">
                        {b.tools.map((tool) => (
                          <a className="tool-card" key={tool.name} href={tool.url} target="_blank" rel="noreferrer">
                            <div className="tool-name">{tool.name} <span aria-hidden>↗</span></div>
                            <div className="muted small">{tool.what_ru}</div>
                            {tool.platform && <div className="tool-plat num">{tool.platform}</div>}
                          </a>
                        ))}
                      </div>
                    </>
                  )}
                </section>
              )}

              {circ.length > 0 && cc && (
                <section id="tspu-circ">
                  <h2>Доступно ли это сейчас</h2>
                  <p className="note">
                    Советы выше — это одно, а что реально работает — другое. OONI постоянно проверяет из России, удаётся ли вообще подключиться к самому инструменту обхода. Ниже — доля неудачных попыток за последние три месяца; чем она выше, тем надёжнее DPI научился узнавать протокол. Рядом — история с 2021 года.
                  </p>
                  <div className="circ">
                    {circ.map((x) => {
                      const series = x.series.n.map((n, i) => (n >= 20 ? (x.series.bad[i] / n) * 100 : null));
                      return (
                        <div className="circ-row" key={x.id}>
                          <div className="circ-head">
                            <span className="circ-name">{x.name}</span>
                            <span className="chip">{x.kind}</span>
                          </div>
                          <p className="muted small circ-note">{x.note}</p>
                          <div className="circ-metric">
                            <div className="meter"><span style={{ width: `${Math.round(x.rate * 100)}%`, background: rateColor(x.rate) }} /></div>
                            <span className="circ-pct num" style={{ color: x.rate < 0.08 ? "var(--good)" : undefined }}>{fmtPct(x.rate * 100)}</span>
                          </div>
                          <div className="circ-foot">
                            <Spark values={series} />
                            <span className="muted small">{fmtInt(x.latest[0])} замеров</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="muted small" style={{ marginTop: 16 }}>
                    Источник: агрегатор OONI, тесты доступности инструментов обхода. Период {fmtDate(cc.since, false)} — {fmtDate(cc.until, false)}. Подробнее — <a href="https://explorer.ooni.org/" target="_blank" rel="noreferrer">OONI Explorer</a>.
                  </p>
                </section>
              )}

              {events.length > 0 && (
                <section id="tspu-timeline">
                  <h2>Хронология</h2>
                  <div className="events">
                    {events.map((e, i) => (
                      <div className={`event${i > 0 && events[i - 1].date.slice(0, 4) !== e.date.slice(0, 4) ? " newyear" : ""}`} key={i}>
                        <div className="when num">{fmtDate(e.date, e.date.length > 7)}</div>
                        <div className="body">
                          <div className="what">{e.title_ru}</div>
                          <div className="muted">{e.text_ru}</div>
                          <div className="tags"><Sources list={e.sources} /></div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
