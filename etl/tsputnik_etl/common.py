"""Shared HTTP cache, paths and date helpers."""
from __future__ import annotations

import hashlib
import json
import pathlib
import time
from datetime import date, datetime, timedelta, timezone

import httpx

ROOT = pathlib.Path(__file__).resolve().parents[2]
CACHE = ROOT / "etl" / ".cache"
OUT = ROOT / "web" / "public" / "data"
UA = "tsputnik-etl/0.1 (open-source censorship visualization)"

_client = httpx.Client(headers={"user-agent": UA}, timeout=240, follow_redirects=True)


def today() -> date:
    return datetime.now(timezone.utc).date()


def epoch(d: date) -> int:
    return int(datetime(d.year, d.month, d.day, tzinfo=timezone.utc).timestamp())


def fetch(url: str, *, post: dict | None = None, ttl_days: float | None = None, pause: float = 0.25) -> bytes:
    """GET (or POST json) with an on-disk cache. ttl_days=None caches forever."""
    key = hashlib.sha1((url + json.dumps(post, sort_keys=True)).encode()).hexdigest()
    path = CACHE / key[:2] / key
    if path.exists() and (ttl_days is None or time.time() - path.stat().st_mtime < ttl_days * 86400):
        return path.read_bytes()
    last: Exception | None = None
    for attempt in range(5):
        try:
            r = _client.post(url, json=post) if post is not None else _client.get(url)
            if r.status_code in (429, 500, 502, 503, 504):
                raise httpx.HTTPStatusError(f"{r.status_code}", request=r.request, response=r)
            if r.status_code >= 400:  # a client error will not fix itself: fail now, with the server's reason
                raise RuntimeError(f"{r.status_code} for {url}: {r.text[:200]}")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(r.content)
            time.sleep(pause)
            return r.content
        except (httpx.HTTPError, httpx.TimeoutException) as e:
            last = e
            time.sleep(2 * (attempt + 1) ** 2)
    raise RuntimeError(f"failed to fetch {url}: {last}")


def fetch_json(url: str, **kw):
    return json.loads(fetch(url, **kw))


def write(name: str, obj) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / name
    p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")))
    print(f"  wrote {p.relative_to(ROOT)} ({p.stat().st_size / 1024:.0f} KB)")


def read(name: str):
    return json.loads((OUT / name).read_text())


def daterange_chunks(start: date, end: date, days: int):
    """Fixed-origin chunks so that finished chunks keep the same cache key."""
    a = start
    while a < end:
        b = min(a + timedelta(days=days), end)
        yield a, b, b < end
        a = b
