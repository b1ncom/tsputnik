"""IODA (Georgia Tech): connectivity signals per region and per region x operator."""
from __future__ import annotations

import statistics
from datetime import date, timedelta

from .common import daterange_chunks, epoch, fetch_json, today, write

API = "https://api.ioda.inetintel.cc.gatech.edu/v2"
START = date(2022, 1, 1)
SOURCES = {"ping": "ping-slash24", "bgp": "bgp"}
BATCH = 20  # above 20 entities the API caps the time range at 7 days


def region_codes(region_ids: list[str]) -> dict[str, str]:
    """IODA region code -> our region id (Natural Earth adm1 number)."""
    ents = fetch_json(f"{API}/entities/query?entityType=region&relatedTo=country/RU", ttl_days=30)["data"]
    ids = set(region_ids)
    return {e["code"]: e["attrs"]["ne_region_id"] for e in ents if e["attrs"].get("ne_region_id") in ids}


def _daily(entity_type: str, codes: list[str], source: str, start: date, end: date) -> dict[str, list]:
    """Daily means per entity code, aligned to `start`."""
    n = (end - start).days
    out = {c: [None] * n for c in codes}
    sums: dict[str, list] = {c: [[0.0, 0] for _ in range(n)] for c in codes}
    for a, b, done in daterange_chunks(start, end, 90):
        for i in range(0, len(codes), BATCH):
            part = codes[i : i + BATCH]
            url = f"{API}/signals/raw/{entity_type}/{','.join(part)}?from={epoch(a)}&until={epoch(b)}&datasource={source}&maxPoints=100"
            data = fetch_json(url, ttl_days=None if done else 0.5).get("data") or []
            for group in data:
                for s in group:
                    acc = sums.get(str(s["entityCode"]))
                    if acc is None:
                        continue
                    for k, v in enumerate(s["values"]):
                        d = (s["from"] + k * s["step"] - epoch(start)) // 86400
                        if v is not None and 0 <= d < n:
                            acc[d][0] += v
                            acc[d][1] += 1
        print(f"    {entity_type} {source} {a}..{b}")
    for c in codes:
        out[c] = [round(s / k, 1) if k else None for s, k in sums[c]]
    return out


def drops(values: list, window: int = 28, min_base: float = 4) -> list:
    """Percent drop of each day against the median of the preceding window.

    A median over four weeks ignores an outage of a few days, and absorbs a permanent
    level shift (address blocks moved to another region) within two weeks.
    """
    res = []
    for i, v in enumerate(values):
        prev = [x for x in values[max(0, i - window) : i] if x is not None]
        if v is None or len(prev) < 14:
            res.append(None)
            continue
        base = statistics.median(prev)
        res.append(None if base < min_base else max(0, round((1 - v / base) * 100)))
    return res


def build(region_ids: list[str]) -> dict[str, str]:
    end = today()
    codes = region_codes(region_ids)
    out = {"start": START.isoformat(), "days": (end - START).days, "regions": {}}
    series = {k: _daily("region", list(codes), src, START, end) for k, src in SOURCES.items()}
    for code, rid in codes.items():
        ping, bgp = series["ping"][code], series["bgp"][code]
        out["regions"][rid] = {
            "ping": [None if v is None else round(v) for v in ping],
            "pingDrop": drops(ping),
            "bgpDrop": drops(bgp),
        }
    write("ioda.json", out)
    return codes


def build_operators(codes: dict[str, str], days: int = 120, top: int = 10) -> None:
    """Region x operator (IODA 'geoasn') active-probing series for the recent period."""
    end = today()
    start = end - timedelta(days=days)
    start = date.fromordinal(start.toordinal() - start.toordinal() % 30)  # stable cache keys within a month
    meta: dict[str, dict] = {}
    for code in codes:
        for e in fetch_json(f"{API}/entities/query?entityType=geoasn&relatedTo=region/{code}", ttl_days=30)["data"]:
            if e["code"].endswith("-" + code):
                meta[e["code"]] = {"asn": int(e["code"].split("-")[0]), "name": e["subnames"]["asn"], "org": e["attrs"].get("org") or ""}
    print(f"    {len(meta)} region x operator pairs")
    ping = _daily("geoasn", list(meta), "ping-slash24", start, end)
    out = {"start": start.isoformat(), "days": (end - start).days, "regions": {}}
    for code, rid in codes.items():
        rows = []
        for gc, m in meta.items():
            if not gc.endswith("-" + code):
                continue
            vals = [v for v in ping[gc] if v is not None]
            if len(vals) < 20 or statistics.median(vals) < 4:
                continue
            rows.append({**m, "size": round(statistics.median(vals)), "ping": [None if v is None else round(v) for v in ping[gc]], "drop": drops(ping[gc])})
        rows.sort(key=lambda r: -r["size"])
        out["regions"][rid] = rows[:top]
    write("operators.json", out)


def asn_regions(codes: dict[str, str]) -> tuple[dict[int, set], dict[int, str]]:
    """ASN -> set of region ids where IODA sees it, and ASN -> display name."""
    where: dict[int, set] = {}
    names: dict[int, str] = {}
    for code, rid in codes.items():
        for e in fetch_json(f"{API}/entities/query?entityType=asn&relatedTo=region/{code}", ttl_days=30)["data"]:
            asn = int(e["code"])
            where.setdefault(asn, set()).add(rid)
            names[asn] = e["attrs"].get("org") or e["attrs"].get("name") or f"AS{asn}"
    return where, names
