import { useEffect, useState } from "react";
import { Blocked } from "./Blocked";
import { fmtDate, loadData, type Data } from "./data";
import { MapView } from "./MapView";
import { Now } from "./Now";
import { Method } from "./Method";
import { TspuPage } from "./Tspu";

const TABS = [
  ["map", "Карта"],
  ["now", "Сейчас"],
  ["blocked", "Что блокируют"],
  ["tspu", "ТСПУ"],
  ["method", "Методика"],
] as const;
type Tab = (typeof TABS)[number][0];
const fromHash = (): Tab => TABS.find(([k]) => location.hash.startsWith(`#${k}`))?.[0] ?? "map";
type Theme = "light" | "dark";

export function App() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(fromHash);
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem("theme") as Theme) || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));

  useEffect(() => {
    loadData().then(setData, (e) => setError(String(e.message ?? e)));
    const on = () => setTab(fromHash());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const flip = () => {
    const next = theme === "dark" ? "light" : "dark";
    localStorage.setItem("theme", next);
    setTheme(next);
  };
  const updated = Object.values(data?.meta?.updated ?? {}).sort().pop();

  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="#map"><b>tspu</b>tnik</a>
        <nav className="tabs">
          {TABS.map(([k, label]) => (
            <a key={k} href={`#${k}`} className={`tab${tab === k ? " on" : ""}`}>{label}</a>
          ))}
        </nav>
        <div className="right">
          {updated && <span className="muted small">данные на {fmtDate(updated.slice(0, 10))}</span>}
          <button className="theme" onClick={flip} aria-label={theme === "dark" ? "Светлая тема" : "Тёмная тема"} title={theme === "dark" ? "Светлая тема" : "Тёмная тема"}>
            <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M8 1.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" /></svg>
          </button>
        </div>
      </header>
      {error ? <div className="load">{error}</div> : !data ? <div className="load">Загружаю данные…</div> : tab === "map" ? <MapView data={data} /> : tab === "now" ? <Now data={data} /> : tab === "blocked" ? <Blocked data={data} /> : tab === "tspu" ? <TspuPage data={data} /> : <Method data={data} />}
    </div>
  );
}
