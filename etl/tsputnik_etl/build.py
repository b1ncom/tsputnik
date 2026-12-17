"""Run the pipeline: `tsputnik-etl [step ...]`. Steps: geo ioda operators ooni cp atlas."""
from __future__ import annotations

import shutil
import sys
from datetime import datetime, timezone

from . import geo, ioda, ooni, points
from .common import OUT, ROOT, read, write

ALL = ["geo", "ioda", "operators", "ooni", "cp", "atlas"]


def main() -> None:
    steps = sys.argv[1:] or ALL
    print("geo")
    region_ids = geo.build()
    codes = ioda.region_codes(region_ids)
    failed = []
    for step in [s for s in ALL if s in steps and s != "geo"]:
        print(step)
        try:
            if step == "ioda":
                ioda.build(region_ids)
            elif step == "operators":
                ioda.build_operators(codes)
            elif step == "ooni":
                ooni.build(*ioda.asn_regions(codes), region_ids)
            elif step == "cp":
                points.build_cp()
            elif step == "atlas":
                points.build_atlas()
        except Exception as e:  # one broken source must not block the others
            failed.append(step)
            print(f"  FAILED {step}: {type(e).__name__}: {e}")
    for name in ("tspu_facts.json", "tspu_bypass.json"):  # hand-curated, sourced; shipped as is
        src = ROOT / "data" / name
        if src.exists():
            shutil.copyfile(src, OUT / name)
    meta = read("meta.json") if (OUT / "meta.json").exists() else {"updated": {}}
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    for s in steps:
        if s not in failed:
            meta["updated"][s] = now
    write("meta.json", meta)
    if failed:
        sys.exit(f"failed steps: {', '.join(failed)}")


if __name__ == "__main__":
    main()
