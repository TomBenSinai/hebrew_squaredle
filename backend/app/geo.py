"""Roughly where an address is: "US", or in Israel the district, "IL/Haifa".

Looked up here, in a table on this server (places.bin, see build_geo.py): the
address goes to no one else, and nothing keeps it. Israeli providers move
addresses around, so a district is a hint and not a fact.
"""

from __future__ import annotations

import gzip
import ipaddress
import json
import sys
from array import array
from bisect import bisect_right
from functools import lru_cache
from pathlib import Path

TABLE = Path(__file__).parent / "places.bin"


@lru_cache(maxsize=1)
def _table() -> tuple[array, array, list[str]]:
    starts, ids = array("I"), array("H")
    if not TABLE.exists():
        return starts, ids, []
    head, _, body = gzip.decompress(TABLE.read_bytes()).partition(b"\n")
    meta = json.loads(head)
    cut = meta["n"] * starts.itemsize
    starts.frombytes(body[:cut])
    ids.frombytes(body[cut:])
    if sys.byteorder != "little":
        starts.byteswap()
        ids.byteswap()
    return starts, ids, meta["places"]


def place(address: str | None) -> str:
    """"" when it can't be told (IPv6, a private address, no table)."""
    try:
        ip = int(ipaddress.IPv4Address(address or ""))
    except ValueError:
        return ""
    starts, ids, places = _table()
    i = bisect_right(starts, ip) - 1
    return places[ids[i]] if i >= 0 else ""
