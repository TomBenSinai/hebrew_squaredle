"""Makes app/places.bin, the table app/geo.py reads: which country (and in Israel,
which district) each IPv4 range is in. Run it every few months; ranges move.

    curl -o city.csv.gz https://download.db-ip.com/free/dbip-city-lite-YYYY-MM.csv.gz
    python backend/build_geo.py city.csv.gz

The data is DB-IP's City Lite (CC BY 4.0: the panel links to db-ip.com for it).
"""

import csv
import gzip
import ipaddress
import json
import sys
from array import array
from pathlib import Path

OUT = Path(__file__).parent / "app" / "places.bin"


def main(src: str) -> None:
    starts, ids, places = array("I"), array("H"), {}
    last = None
    with gzip.open(src, "rt", encoding="utf-8", newline="") as f:
        for start, _end, _continent, country, region, *_ in csv.reader(f):
            if ":" in start:                    # IPv6 comes after all of IPv4
                break
            place = "" if country == "ZZ" else f"IL/{region}" if country == "IL" and region else country
            if place != last:
                starts.append(int(ipaddress.IPv4Address(start)))
                ids.append(places.setdefault(place, len(places)))
                last = place
    if sys.byteorder != "little":
        starts.byteswap()
        ids.byteswap()
    head = json.dumps({"n": len(starts), "places": list(places)}).encode() + b"\n"
    OUT.write_bytes(gzip.compress(head + starts.tobytes() + ids.tobytes(), 9, mtime=0))
    print(f"{OUT}: {len(starts)} ranges, {len(places)} places, {OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main(sys.argv[1])
