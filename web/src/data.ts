import type { FeatureCollection, MultiPolygon } from "geojson";

export type RegionProps = { id: string; iso: string; name: string; name_ru: string; c: [number, number] };
export type Regions = FeatureCollection<MultiPolygon, RegionProps>;

type Num = number | null;
export type Ioda = { start: string; days: number; regions: Record<string, { ping: Num[]; pingDrop: Num[]; bgpDrop: Num[] }> };
export type Counts = { n: number[]; bad: number[]; conf: number[] };
export type Provider = { asn: number; name: string; n: number; bad: number; conf: number };
export type Service = { id: string; name: string; group: string; national: [number, number]; regions: Record<string, [number, number]> };
export type Circ = { id: string; name: string; kind: string; note: string; latest: [number, number]; rate: number; series: { n: number[]; bad: number[] }; regions: Record<string, [number, number]> };
export type Ooni = {
  weeks: string[];
  services: { since: string; until: string; list: Service[] };
  circumvention: { since: string; until: string; list: Circ[] };
  national: Counts;
  regions: Record<string, Counts>;
  providers: Record<string, Provider[]>;
  federal: (Provider & { series: { n: number[]; bad: number[] } })[];
  tests: Record<string, Counts>;
  categories: { code: string; name: string; n: number; bad: number; conf: number }[];
  domains: { tested: number; blocked: number; top: { d: string; n: number; bad: number; conf: number }[] };
};
export type Operators = {
  start: string;
  days: number;
  regions: Record<string, { asn: number; name: string; org: string; size: number; ping: Num[]; drop: Num[] }[]>;
};
export type CpPoint = { lon: number; lat: number; city: string | null; region: string; asn: number; asName: string; m: Record<string, [number, number][]> };
export type Cp = { domains: string[]; months: string[]; points: CpPoint[] };
export type AtlasProbe = { lon: number; lat: number; asn: number | null; city: string | null; region: string; s: string };
export type Atlas = { snapshots: string[]; probes: AtlasProbe[] };
export type Source = { title: string; url: string };
export type Fact = { title_ru: string; text_ru: string; value?: string; kind: string; as_of?: string; confidence: string; sources: Source[] };
export type LoadFact = { title_ru: string; text_ru: string; value?: string; kind: string; as_of?: string; confidence: string; sources: Source[] };
export type Technique = { name_ru: string; what_ru: string; tools: string[]; status_ru: string; kind: string; as_of?: string; confidence: string; sources: Source[] };
export type Tool = { name: string; url: string; what_ru: string; platform?: string; kind?: string; sources?: Source[] };
export type Bypass = { generated: string; load: LoadFact[]; techniques: Technique[]; tools: Tool[]; notes_ru: string[] };
export type Tspu = {
  generated: string;
  sections: { id: string; title_ru: string; facts: Fact[] }[];
  timeline: { date: string; title_ru: string; text_ru: string; sources: Source[] }[];
  notes_ru: string[];
};
export type Data = {
  regions: Regions;
  ioda: Ioda | null;
  ooni: Ooni | null;
  operators: Operators | null;
  cp: Cp | null;
  atlas: Atlas | null;
  tspu: Tspu | null;
  bypass: Bypass | null;
  meta: { updated: Record<string, string> } | null;
  /** Monday of every week on the shared time axis. */
  weeks: string[];
  /** Worst daily drop of IODA active probing per region per week. */
  iodaWeekly: Record<string, Num[]>;
};

const DAY = 86400000;
const get = async <T,>(name: string): Promise<T | null> => {
  try {
    const r = await fetch(`./data/${name}`);
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
};

export async function loadData(): Promise<Data> {
  const [regions, ioda, ooni, operators, cp, atlas, tspu, bypass, meta] = await Promise.all([
    get<Regions>("regions.geojson"),
    get<Ioda>("ioda.json"),
    get<Ooni>("ooni.json"),
    get<Operators>("operators.json"),
    get<Cp>("cp.json"),
    get<Atlas>("atlas.json"),
    get<Tspu>("tspu_facts.json"),
    get<Bypass>("tspu_bypass.json"),
    get<Data["meta"] & object>("meta.json"),
  ]);
  if (!regions) throw new Error("Нет файла data/regions.geojson — сначала запустите ETL.");

  let weeks = ooni?.weeks ?? [];
  if (!weeks.length) {
    const first = Date.UTC(2022, 0, 3);
    for (let t = first; t < Date.now(); t += 7 * DAY) weeks.push(new Date(t).toISOString().slice(0, 10));
  }
  const iodaWeekly: Record<string, Num[]> = {};
  if (ioda) {
    const t0 = Date.parse(ioda.start);
    for (const [id, r] of Object.entries(ioda.regions)) {
      iodaWeekly[id] = weeks.map((w) => {
        const d0 = Math.round((Date.parse(w) - t0) / DAY);
        let worst: Num = null;
        for (let d = Math.max(0, d0); d < Math.min(ioda.days, d0 + 7); d++) {
          const v = r.pingDrop[d];
          if (v != null && (worst == null || v > worst)) worst = v;
        }
        return d0 + 7 <= 0 ? null : worst;
      });
    }
  }
  return { regions, ioda, ooni, operators, cp, atlas, tspu, bypass, meta, weeks, iodaWeekly };
}

export type Metric = "ioda" | "ooni";
export const MIN_OONI = 30;
// Averaging window for the OONI choropleth. 0 = all weeks up to the cursor.
export const PERIODS: { label: string; weeks: number }[] = [
  { label: "4 нед", weeks: 4 },
  { label: "13 нед", weeks: 13 },
  { label: "52 нед", weeks: 52 },
  { label: "всё", weeks: 0 },
];
export const periodHint = (weeks: number) => (weeks === 0 ? "за всё время" : `за ${weeks} нед`);

export const METRICS: Record<Metric, { label: string; title: string; unit: string; bins: number[]; hint: string }> = {
  ooni: {
    label: "Блокировки",
    title: "Доля аномалий",
    unit: "аномалий",
    bins: [20, 28, 35, 42],
    hint: "Какая часть проверок сайтов у местных провайдеров закончилась сбоем. OONI.",
  },
  ioda: {
    label: "Связность",
    title: "Падение связности",
    unit: "падение",
    bins: [5, 15, 30, 50],
    hint: "На сколько меньше сетей отвечало на пинг в худший день недели, чем обычно. IODA.",
  },
};

export function regionValue(data: Data, metric: Metric, id: string, week: number, windowWeeks = 4): { v: Num; n?: number } {
  if (metric === "ioda") return { v: data.iodaWeekly[id]?.[week] ?? null };
  const r = data.ooni?.regions[id];
  if (!r) return { v: null, n: 0 };
  // OONI coverage per region is thin; pool `windowWeeks` weeks ending at `week` (0 = all weeks so far).
  let n = 0;
  let bad = 0;
  for (let w = windowWeeks > 0 ? Math.max(0, week - (windowWeeks - 1)) : 0; w <= week; w++) {
    n += r.n[w] ?? 0;
    bad += r.bad[w] ?? 0;
  }
  return { v: n >= MIN_OONI ? (bad / n) * 100 : null, n };
}

export const bin = (bins: number[], v: number) => bins.filter((b) => v >= b).length;

const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
export const fmtDate = (iso: string, withDay = true) => {
  const [y, m, d] = iso.split("-").map(Number);
  return withDay && d ? `${d} ${MONTHS[m - 1]} ${y}` : `${MONTHS[m - 1]} ${y}`;
};
export const fmtInt = (n: number) => n.toLocaleString("ru-RU").replace(/\s/g, "\u202f"); // narrow space: a full one looks like a gap in mono digits
export const fmtPct = (v: number) => `${v < 10 && !Number.isInteger(v) ? v.toFixed(1).replace(".", ",") : Math.round(v)}%`;
export const fmtWeek = (monday: string) => {
  const a = new Date(monday + "T00:00:00Z");
  const b = new Date(a.getTime() + 6 * DAY);
  const same = a.getUTCMonth() === b.getUTCMonth();
  return `${a.getUTCDate()}${same ? "" : " " + MONTHS[a.getUTCMonth()]}–${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
};
