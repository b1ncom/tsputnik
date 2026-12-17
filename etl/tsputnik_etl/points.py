"""City-level points: Censored Planet vantage points and RIPE Atlas probes."""
from __future__ import annotations

import bz2
import gzip
import json
from datetime import date, timedelta

import maxminddb

from .common import CACHE, daterange_chunks, fetch, fetch_json, today, write
from .geo import nearest_city, region_of

CP_API = "https://data.censoredplanet.org/query"
CP_DOMAINS = [
    "www.youtube.com", "www.facebook.com", "www.instagram.com", "twitter.com", "discord.com", "signal.org",
    "www.torproject.org", "www.linkedin.com", "meduza.io", "www.bbc.com", "protonvpn.com", "www.whatsapp.com",
    "telegram.org", "www.viber.com",
]
ATLAS_ARCHIVE = "https://ftp.ripe.net/ripe/atlas/probes/archive/{y}/{m:02d}/{y}{m:02d}{d:02d}.json.bz2"


def _geo_reader() -> maxminddb.Reader:
    t = today()
    for back in range(3):  # this month's file may not be published yet
        y, m = t.year, t.month - back
        if m < 1:
            y, m = y - 1, m + 12
        path = CACHE / f"dbip-city-lite-{y}-{m:02d}.mmdb"
        if path.exists():
            return maxminddb.open_database(str(path))
        try:
            raw = fetch(f"https://download.db-ip.com/free/dbip-city-lite-{y}-{m:02d}.mmdb.gz")
        except RuntimeError:
            continue
        path.write_bytes(gzip.decompress(raw))
        return maxminddb.open_database(str(path))
    raise RuntimeError("no DB-IP city database available")


def build_cp(months_back: int = 12) -> None:
    end = today()
    start = date(end.year - 1, end.month, 1) if months_back == 12 else end - timedelta(days=30 * months_back)
    known = set(fetch_json(CP_API, post={"query": '{domains(range:{startDate:"%s",endDate:"%s"},protocol:"https")}' % (end - timedelta(days=60), end)}, ttl_days=7)["data"]["domains"])
    domains = [d for d in CP_DOMAINS if d in known]
    print(f"    censored planet domains: {len(domains)}/{len(CP_DOMAINS)}")
    months: list[str] = []
    servers: dict[str, dict] = {}
    for a, b, done in daterange_chunks(start, end, 80):  # API caps a query at 3 months
        for di, dom in enumerate(domains):
            q = '{hyperquack(filter:{protocol:"https",domain:"%s",country:"RU",startDate:"%s",endDate:"%s"}){date serverIp serverAsn serverAsName outcome controlsFailed}}' % (dom, a, b - timedelta(days=1))
            rows = (fetch_json(CP_API, post={"query": q}, ttl_days=None if done else 1).get("data") or {}).get("hyperquack") or []
            for r in rows:
                if r["controlsFailed"] or not r["date"]:
                    continue
                ym = r["date"][:7]
                if ym not in months:
                    months.append(ym)
                s = servers.setdefault(r["serverIp"], {"asn": r["serverAsn"], "asName": r["serverAsName"], "m": {}})
                cell = s["m"].setdefault(ym, [[0, 0] for _ in domains])[di]
                cell[0] += 1
                cell[1] += not (r["outcome"] or "").startswith("expected")
        print(f"    censored planet {a}..{b}: {len(servers)} servers")
    months.sort()
    reader = _geo_reader()
    points = []
    for ip, s in servers.items():
        g = reader.get(ip) or {}
        loc = g.get("location") or {}
        if "latitude" not in loc:
            continue
        lon, lat = loc["longitude"], loc["latitude"]
        rid = region_of(lon, lat)
        if rid is None:
            continue
        city = ((g.get("city") or {}).get("names") or {}).get("ru") or nearest_city(lon, lat) or ((g.get("city") or {}).get("names") or {}).get("en")
        points.append({"lon": round(lon, 2), "lat": round(lat, 2), "city": city, "region": rid, "asn": s["asn"], "asName": s["asName"], "m": s["m"]})
    write("cp.json", {"domains": domains, "months": months, "points": points})


def build_atlas(months_back: int = 36) -> None:
    end = today()
    snaps = []
    y, m = end.year, end.month
    for _ in range(months_back):
        snaps.append((y, m, 1))
        y, m = (y, m - 1) if m > 1 else (y - 1, 12)
    snaps.reverse()
    if end.day > 2:
        last = end - timedelta(days=2)
        snaps.append((last.year, last.month, last.day))
    probes: dict[int, dict] = {}
    labels = []
    for i, (y, m, d) in enumerate(snaps):
        try:
            raw = fetch(ATLAS_ARCHIVE.format(y=y, m=m, d=d), pause=0.5)
        except RuntimeError as e:
            print(f"    atlas {y}-{m:02d}-{d:02d} skipped: {e}")
            continue
        labels.append(f"{y}-{m:02d}-{d:02d}")
        k = len(labels) - 1
        for o in json.loads(bz2.decompress(raw))["objects"]:
            if o.get("country_code") != "RU" or o.get("latitude") is None:
                continue
            p = probes.setdefault(o["id"], {"lon": o["longitude"], "lat": o["latitude"], "asn": o.get("asn_v4") or o.get("asn_v6"), "s": {}})
            p["lon"], p["lat"] = o["longitude"], o["latitude"]
            p["s"][k] = {"Connected": "C", "Disconnected": "D"}.get(o.get("status_name"), "A")
        print(f"    atlas {labels[-1]}: {len(probes)} probes")
    out = []
    for pid, p in probes.items():
        s = "".join(p["s"].get(k, "-") for k in range(len(labels)))
        if "C" not in s and "D" not in s:
            continue
        rid = region_of(p["lon"], p["lat"])
        if rid is None:
            continue
        out.append({"lon": round(p["lon"], 2), "lat": round(p["lat"], 2), "asn": p["asn"], "city": nearest_city(p["lon"], p["lat"]), "region": rid, "s": s})
    write("atlas.json", {"snapshots": labels, "probes": out})
