"""Region boundaries, point-in-region lookup and nearest-city lookup (Natural Earth)."""
from __future__ import annotations

import json
import math

from shapely import STRtree
from shapely.geometry import MultiPolygon, Point, mapping, shape
from shapely.geometry.polygon import orient
from shapely.ops import transform, unary_union

from .common import fetch, write

NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
# Natural Earth mislabels a few Russian names.
NAME_FIX = {
    "RU-ALT": "Алтайский край",
    "RU-AL": "Республика Алтай",
    "RU-KC": "Карачаево-Черкесия",
    "RU-SE": "Северная Осетия",
    "RU-BA": "Башкортостан",
    "RU-KO": "Коми",
    "RU-KHM": "Ханты-Мансийский АО",
    "RU-YAN": "Ямало-Ненецкий АО",
    "RU-NEN": "Ненецкий АО",
    "RU-CHU": "Чукотский АО",
    "RU-YEV": "Еврейская АО",
    "UA-43": "Крым",
}

_regions: list[dict] | None = None
_tree: STRtree | None = None
_cities: list[tuple] | None = None


def _load_regions() -> list[dict]:
    global _regions, _tree
    if _regions is None:
        raw = json.loads(fetch(NE + "ne_10m_admin_1_states_provinces.geojson"))
        _regions = []
        for f in raw["features"]:
            p = f["properties"]
            if p.get("adm0_a3") != "RUS" or not p.get("name"):
                continue
            iso = p["iso_3166_2"]
            _regions.append(
                {
                    "id": p["adm1_code"].split("-")[1],
                    "iso": iso,
                    "name": p["name"],
                    "name_ru": NAME_FIX.get(iso) or p.get("name_ru") or p["name"],
                    "geom": shape(f["geometry"]),
                }
            )
        _tree = STRtree([r["geom"] for r in _regions])
    return _regions


def region_of(lon: float, lat: float) -> str | None:
    regs = _load_regions()
    pt = Point(lon, lat)
    for i in _tree.query(pt):
        if regs[i]["geom"].covers(pt):
            return regs[i]["id"]
    i = _tree.nearest(pt)  # coastal points fall just outside simplified coastlines
    return regs[i]["id"] if regs[i]["geom"].distance(pt) < 0.3 else None


def nearest_city(lon: float, lat: float, max_km: float = 60) -> str | None:
    global _cities
    if _cities is None:
        raw = json.loads(fetch(NE + "ne_10m_populated_places.geojson"))
        _cities = [
            (f["properties"]["LONGITUDE"], f["properties"]["LATITUDE"], f["properties"].get("NAME_RU") or f["properties"]["NAME"])
            for f in raw["features"]
            if f["properties"].get("ADM0_A3") in ("RUS", "UKR")
        ]
    best, best_d = None, max_km
    k = math.cos(math.radians(lat))
    for clon, clat, name in _cities:
        d = 111.2 * math.hypot((clon - lon) * k, clat - lat)
        if d < best_d:
            best, best_d = name, d
    return best


def _round(geom, nd=4):
    return transform(lambda x, y, z=None: (round(x, nd), round(y, nd)), geom)


def build() -> list[str]:
    """Write regions.geojson, simplified topology-aware so shared borders stay shared.

    Per-polygon simplify() drops different vertices on each side of a shared border and
    leaves slivers and gaps between neighbours. Topojson simplifies the shared arcs once,
    so adjacent regions keep identical boundaries and enclaves (Moscow in Moskovskaya)
    render cleanly.
    """
    import topojson as tp

    src = []
    for r in _load_regions():
        g = r["geom"]
        if g.bounds[0] < -150:  # Chukotka crosses the antimeridian: stitch it back together
            g = unary_union([transform(lambda x, y, z=None: (x + 360 if x < 0 else x, y), p) for p in g.geoms])
        polys = [p for p in (g.geoms if g.geom_type == "MultiPolygon" else [g]) if p.area > 0.002]
        geom = polys[0] if len(polys) == 1 else MultiPolygon(polys)
        c = max(polys, key=lambda p: p.area).representative_point()
        src.append(
            {
                "type": "Feature",
                "properties": {"id": r["id"], "iso": r["iso"], "name": r["name"], "name_ru": r["name_ru"], "c": [round(c.x, 2), round(c.y, 2)]},
                "geometry": mapping(geom),
            }
        )

    fc = {"type": "FeatureCollection", "features": src}
    topo = tp.Topology(fc, prequantize=1e6, shared_coords=False, toposimplify=0.006)
    out = json.loads(topo.to_geojson())
    for f in out["features"]:  # d3-geo wants clockwise exteriors; also round coordinates down
        g = shape(f["geometry"])
        g = orient(g, sign=-1.0) if g.geom_type == "Polygon" else MultiPolygon([orient(p, sign=-1.0) for p in g.geoms])
        f["geometry"] = mapping(_round(g))
    write("regions.geojson", out)
    return [f["properties"]["id"] for f in out["features"]]
