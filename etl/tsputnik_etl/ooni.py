"""OONI: what is blocked, by provider (ASN). Regions are inferred from regional ASNs."""
from __future__ import annotations

import time
from datetime import date, timedelta
from urllib.parse import urlencode

from .common import fetch_json, today, write

API = "https://api.ooni.io/api/v1/aggregation"
START_YEAR = 2021
TESTS = ["telegram", "whatsapp", "signal", "facebook_messenger", "tor", "torsf", "psiphon"]
# Services for the "now" view: (id, display name, group, OONI query).
SERVICES = [
    ("telegram", "Telegram", "Мессенджеры", {"test_name": "telegram"}),
    ("whatsapp", "WhatsApp", "Мессенджеры", {"test_name": "whatsapp"}),
    ("signal", "Signal", "Мессенджеры", {"test_name": "signal"}),
    ("facebook_messenger", "Facebook Messenger", "Мессенджеры", {"test_name": "facebook_messenger"}),
    ("discord", "Discord", "Мессенджеры", {"test_name": "web_connectivity", "domain": "discord.com"}),
    ("youtube", "YouTube", "Соцсети и видео", {"test_name": "web_connectivity", "domain": "www.youtube.com"}),
    ("instagram", "Instagram", "Соцсети и видео", {"test_name": "web_connectivity", "domain": "www.instagram.com"}),
    ("facebook", "Facebook", "Соцсети и видео", {"test_name": "web_connectivity", "domain": "www.facebook.com"}),
    ("x", "X (Twitter)", "Соцсети и видео", {"test_name": "web_connectivity", "domain": "twitter.com"}),
    ("linkedin", "LinkedIn", "Соцсети и видео", {"test_name": "web_connectivity", "domain": "www.linkedin.com"}),
    ("tor", "Tor", "Обход блокировок", {"test_name": "tor"}),
    ("psiphon", "Psiphon", "Обход блокировок", {"test_name": "psiphon"}),
    ("protonvpn", "Proton VPN (сайт)", "Обход блокировок", {"test_name": "web_connectivity", "domain": "protonvpn.com"}),
    ("meduza", "Meduza", "СМИ", {"test_name": "web_connectivity", "domain": "meduza.io"}),
    ("bbc", "Би-би-си", "СМИ", {"test_name": "web_connectivity", "domain": "www.bbc.com"}),
    ("wikipedia", "Википедия", "Контроль", {"test_name": "web_connectivity", "domain": "ru.wikipedia.org"}),
]
REGIONAL_MAX = 2  # an ASN seen in at most this many regions counts as regional
# Circumvention protocols OONI probes directly (reachability of the tool itself, not a website).
# kind groups them; note says what the tool is and why DPI can or cannot spot it.
CIRCUMVENTION = [
    ("tor", "Tor", "Сеть Tor", {"test_name": "tor"}, "Прямое подключение к сети Tor: directory authorities и реле. DPI давно знает их адреса и рукопожатие."),
    ("torsf", "Tor Snowflake", "Обфускация", {"test_name": "torsf"}, "Tor через одноразовые WebRTC-прокси волонтёров. Трафик похож на видеозвонок, адреса меняются."),
    ("psiphon", "Psiphon", "Прокси", {"test_name": "psiphon"}, "Обходной прокси с автоподбором транспорта (SSH, обфускация, домены-фронты)."),
    ("openvpn", "OpenVPN", "VPN", {"test_name": "openvpn"}, "Классический VPN. DPI опознаёт его по характерному рукопожатию и рвёт сессию."),
    ("riseupvpn", "Riseup VPN", "VPN", {"test_name": "riseupvpn"}, "Бесплатный VPN на базе OpenVPN от коллектива Riseup."),
]
CATEGORIES = {
    "NEWS": "Новости и СМИ", "POLR": "Политическая критика", "HUMR": "Права человека", "ANON": "Анонимайзеры и VPN",
    "COMT": "Мессенджеры и связь", "GRP": "Соцсети", "MMED": "Видео и медиа", "FILE": "Файлообмен", "LGBT": "ЛГБТ",
    "REL": "Религия", "PORN": "Порнография", "GMB": "Азартные игры", "DRUGS": "Наркотики", "CULTR": "Культура",
    "SRCH": "Поисковики", "HOST": "Хостинг и блоги", "ECON": "Экономика", "GOVT": "Госсайты", "HACK": "Хакерские ресурсы",
    "COMM": "Коммерция", "GAME": "Игры", "PUBH": "Здравоохранение", "XED": "Секс-просвещение", "ENV": "Экология",
    "MILX": "Военные и экстремизм", "HATE": "Язык вражды", "IGO": "Международные организации", "PROV": "Провокационное",
    "DATE": "Знакомства", "ALDR": "Алкоголь и табак", "CTRL": "Контрольные", "MISC": "Прочее",
}


def _agg(ttl, tries=3, **params) -> list[dict]:
    """One aggregation call, retrying OONI's transient server errors.

    OONI's aggregation endpoint sporadically answers 400 {"detail":"Database query
    error"} (and 429/5xx) on sparse queries. Those are server-side and usually pass
    on a retry, so one flaky request should not abort the whole pipeline.
    """
    url = f"{API}?{urlencode({'probe_cc': 'RU', **params})}"
    for attempt in range(tries):
        try:
            return fetch_json(url, ttl_days=ttl, pause=1.0).get("result") or []
        except RuntimeError as e:
            msg = str(e)
            transient = "Database query error" in msg or any(f" {c} " in f" {msg} " for c in ("429", "500", "502", "503", "504"))
            if attempt == tries - 1 or not transient:
                raise
            time.sleep(2 * (attempt + 1))
    return []


def _agg_opt(ttl, **params) -> list[dict]:
    """Like _agg, but for supplementary blocks: fewer retries, and on failure skip, don't abort."""
    try:
        return _agg(ttl, tries=2, **params)
    except RuntimeError as e:
        print(f"    ooni: skip {params} ({e})")
        return []


def _years():
    end = today()
    for y in range(START_YEAR, end.year + 1):
        a, b = date(y, 1, 1), min(date(y + 1, 1, 1), end)
        yield a.isoformat(), b.isoformat(), (None if b < end else 0.5)


def _monday(day: str) -> str:
    d = date.fromisoformat(day[:10])
    return (d - timedelta(days=d.weekday())).isoformat()


def build(asn_where: dict[int, set], asn_names: dict[int, str], region_ids: list[str]) -> None:
    end = today()
    first = date(START_YEAR, 1, 4)
    first -= timedelta(days=first.weekday())
    weeks = [(first + timedelta(days=7 * i)).isoformat() for i in range(((end - first).days // 7) + 1)]
    widx = {w: i for i, w in enumerate(weeks)}
    W = len(weeks)

    def blank():
        return {"n": [0] * W, "bad": [0] * W, "conf": [0] * W}

    def add(acc, row):
        i = widx.get(_monday(row["measurement_start_day"]))
        if i is None:
            return
        acc["n"][i] += row["measurement_count"]
        acc["bad"][i] += row["anomaly_count"] + row["confirmed_count"]
        acc["conf"][i] += row["confirmed_count"]

    national, by_region, by_asn = blank(), {r: blank() for r in region_ids}, {}
    for a, b, ttl in _years():
        rows = _agg(ttl, test_name="web_connectivity", since=a, until=b, axis_x="measurement_start_day", axis_y="probe_asn", time_grain="week")
        print(f"    ooni web_connectivity {a}..{b}: {len(rows)} rows")
        for row in rows:
            asn = row["probe_asn"]
            add(national, row)
            add(by_asn.setdefault(asn, blank()), row)
            regs = asn_where.get(asn, set())
            if 0 < len(regs) <= REGIONAL_MAX:
                for r in regs:
                    add(by_region[r], row)

    recent = slice(max(0, W - 13), W)

    def summary(asn):
        s = by_asn[asn]
        return {"asn": asn, "name": asn_names.get(asn, f"AS{asn}"), "n": sum(s["n"][recent]), "bad": sum(s["bad"][recent]), "conf": sum(s["conf"][recent])}

    federal = [a for a in by_asn if len(asn_where.get(a, ())) > REGIONAL_MAX]
    federal.sort(key=lambda a: -sum(by_asn[a]["n"]))
    providers = {}
    for r in region_ids:
        rows = [summary(a) for a in by_asn if r in asn_where.get(a, ()) and len(asn_where[a]) <= REGIONAL_MAX]
        providers[r] = sorted([x for x in rows if x["n"] >= 30], key=lambda x: -x["n"])[:8]

    tests = {t: blank() for t in TESTS}
    for a, b, ttl in _years():
        for row in _agg_opt(ttl, since=a, until=b, axis_x="measurement_start_day", axis_y="test_name", time_grain="week"):
            if row["test_name"] in tests:
                add(tests[row["test_name"]], row)

    since = (end - timedelta(days=90)).isoformat()
    cats = []
    for row in _agg(1, test_name="web_connectivity", since=since, until=end.isoformat(), axis_x="category_code"):
        code = row["category_code"]
        if row["measurement_count"] >= 200 and code not in ("CTRL", "MISC"):
            cats.append({"code": code, "name": CATEGORIES.get(code, code), "n": row["measurement_count"], "bad": row["anomaly_count"] + row["confirmed_count"], "conf": row["confirmed_count"]})
    cats.sort(key=lambda c: -c["bad"] / c["n"])

    since = (end - timedelta(days=30)).isoformat()
    doms = []
    for row in _agg(1, test_name="web_connectivity", since=since, until=end.isoformat(), axis_x="domain"):
        if row["measurement_count"] >= 150:
            doms.append({"d": row["domain"], "n": row["measurement_count"], "bad": row["anomaly_count"] + row["confirmed_count"], "conf": row["confirmed_count"]})
    tested = len(doms)
    blocked = [d for d in doms if d["bad"] / d["n"] >= 0.5]
    blocked.sort(key=lambda d: (-d["conf"] / d["n"], -d["bad"] / d["n"]))

    services = []
    for sid, name, group, query in SERVICES:
        rows = _agg_opt(1, since=since, until=end.isoformat(), axis_x="probe_asn", **query)
        nat = [0, 0]
        regs: dict[str, list] = {}
        for row in rows:
            bad = row["anomaly_count"] + row["confirmed_count"]
            nat[0] += row["measurement_count"]
            nat[1] += bad
            where = asn_where.get(row["probe_asn"], set())
            if 0 < len(where) <= REGIONAL_MAX:
                for r in where:
                    cell = regs.setdefault(r, [0, 0])
                    cell[0] += row["measurement_count"]
                    cell[1] += bad
        if nat[0] >= 100:
            services.append({"id": sid, "name": name, "group": group, "national": nat, "regions": regs})
    print(f"    ooni services: {len(services)}/{len(SERVICES)}")

    # circumvention: per-protocol weekly national series + 90-day regional snapshot
    circ = []
    for cid, name, kind, query, note in CIRCUMVENTION:
        nat = blank()
        for a, b, ttl in _years():
            for row in _agg_opt(ttl, since=a, until=b, axis_x="measurement_start_day", time_grain="week", **query):
                add(nat, row)
        if sum(nat["n"]) < 200:  # too little data in RU to be worth a line
            continue
        regs: dict[str, list] = {}
        for row in _agg_opt(1, since=since, until=end.isoformat(), axis_x="probe_asn", **query):
            where = asn_where.get(row["probe_asn"], set())
            if 0 < len(where) <= REGIONAL_MAX:
                for r in where:
                    cell = regs.setdefault(r, [0, 0])
                    cell[0] += row["measurement_count"]
                    cell[1] += row["anomaly_count"] + row["confirmed_count"]
        rn = sum(nat["n"][recent]) or 1
        circ.append({"id": cid, "name": name, "kind": kind, "note": note, "latest": [sum(nat["n"][recent]), sum(nat["bad"][recent])], "rate": round(sum(nat["bad"][recent]) / rn, 3), "series": {"n": nat["n"], "bad": nat["bad"]}, "regions": regs})
    circ.sort(key=lambda c: -c["rate"])
    print(f"    ooni circumvention: {len(circ)}/{len(CIRCUMVENTION)}")

    write(
        "ooni.json",
        {
            "weeks": weeks,
            "national": national,
            "regions": {r: v for r, v in by_region.items() if sum(v["n"])},
            "providers": providers,
            "federal": [{**summary(a), "series": {"n": by_asn[a]["n"], "bad": by_asn[a]["bad"]}} for a in federal[:10]],
            "services": {"since": since, "until": end.isoformat(), "list": services},
            "circumvention": {"since": since, "until": end.isoformat(), "list": circ},
            "tests": tests,
            "categories": cats,
            "domains": {"tested": tested, "blocked": len(blocked), "top": blocked[:80]},
        },
    )
