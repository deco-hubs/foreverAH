"""The catalog: every tradeable material on the auction house, not just the tracked ones.

The tracked items in config.toml get hourly history and their own rows on the dashboard. Every
other commodity (stackable item: herbs, ores, cloth, potions, …, about 1 400 of them) is kept
lightly, so you can search for it without the dashboard filling up with rows:

  data/catalog/YYYY-MM.csv   one row per item per UTC day: day, id, market (average of that day's
                             snapshots), min (lowest seen that day), qty (latest), n (snapshots)
  data/catalog_items.json    name, quality, icon, vendor sell price and item class per id, looked
                             up once from Blizzard's game-data API (a few hundred per run, so the
                             first full pass takes a few runs). Items Blizzard doesn't know are
                             retried after RETRY_DAYS.

On every page build:
  docs/catalog.json          the search index: id -> [name, quality, icon, market, min, qty, 7-day change %]
  docs/cat/NN.json           daily history per item (last HISTORY_DAYS days), split into SHARDS files
                             by id % SHARDS, so an item page only downloads one small file

Icons are Blizzard's own, shown from Blizzard's render server (render.worldofwarcraft.com) by name.
"""
import csv
import json
import time
import urllib.error
from datetime import datetime, timedelta, timezone

from . import stats
from .config import DATA, DOCS

CAT_DIR = DATA / "catalog"
ITEMS = DATA / "catalog_items.json"
SHARDS = 32
HISTORY_DAYS = 120
RETRY_DAYS = 14
LOOKUP_SECONDS = 100     # time budget per run for API look-ups (the job has a 10-minute limit)
NAMESPACES = ("static-forever-{r}", "static-classic1x-{r}", "static-classic-{r}")
FIELDS = ["day", "id", "market", "min", "qty", "n"]


def _month_file(day):
    return CAT_DIR / f"{day[:7]}.csv"


def update_daily(listings, commodity_ids, snap_time):
    """Fold this snapshot into today's row for every commodity. Returns the number of items."""
    CAT_DIR.mkdir(parents=True, exist_ok=True)
    day = snap_time.strftime("%Y-%m-%d")
    path = _month_file(day)
    rows = {}
    if path.exists():
        with open(path, newline="") as f:
            for r in csv.DictReader(f):
                rows[(r["day"], int(r["id"]))] = r
    n = 0
    for iid in commodity_ids:
        lst = listings.get(iid)
        if not lst:
            continue
        s = stats.summarize(lst)
        old = rows.get((day, iid))
        if old:
            k = int(old["n"])
            rows[(day, iid)] = {"day": day, "id": iid, "market": round((float(old["market"]) * k + s["market"]) / (k + 1)),
                                "min": min(int(old["min"]), s["min"]), "qty": s["qty"], "n": k + 1}
        else:
            rows[(day, iid)] = {"day": day, "id": iid, "market": s["market"], "min": s["min"], "qty": s["qty"], "n": 1}
        n += 1
    with open(path, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        for key in sorted(rows):
            w.writerow(rows[key])
    return n


def load_items():
    try:
        return json.loads(ITEMS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _icon_name(url):
    return url.rsplit("/", 1)[-1].rsplit(".", 1)[0] if url else None


def lookup(client, ids, region="eu"):
    """Look up names, quality, icon and vendor price for ids not in the cache yet (time-boxed).

    `ids` in priority order (tracked items first). Returns (found, missed) for the log.
    """
    cache = load_items()
    today = datetime.now(timezone.utc).date()
    start = time.monotonic()
    found = missed = 0
    for iid in ids:
        key = str(iid)
        have = cache.get(key)
        if have and "n" in have and have.get("u"):
            continue
        if have and "miss" in have and (today - datetime.fromisoformat(have["miss"]).date()).days < RETRY_DAYS:
            continue
        if time.monotonic() - start > LOOKUP_SECONDS:
            break
        entry = None
        for ns in NAMESPACES:
            ns = ns.format(r=region)
            try:
                data, _ = client.get_ns(f"/data/wow/item/{iid}", ns)
            except urllib.error.HTTPError:
                continue
            except Exception:
                continue
            entry = {"n": data.get("name"), "ns": ns,
                     "q": (data.get("quality") or {}).get("type", "").lower() or None,
                     "s": data.get("sell_price"),
                     "c": (data.get("item_class") or {}).get("name"),
                     "sc": (data.get("item_subclass") or {}).get("name")}
            try:
                media, _ = client.get_ns(f"/data/wow/media/item/{iid}", ns)
                icon = next((a.get("value") for a in media.get("assets", []) if a.get("key") == "icon"), None)
                entry["i"] = _icon_name(icon)
                entry["u"] = icon          # Forever icons are numbered files: keep Blizzard's full URL
            except Exception:
                pass
            break
        if entry and entry.get("n"):
            cache[key] = {k: v for k, v in entry.items() if v not in (None, "")}
            found += 1
        else:
            cache[key] = {"miss": today.isoformat()}
            missed += 1
    ITEMS.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True, separators=(",", ":")), encoding="utf-8")
    return found, missed


def _load_days(now, days):
    since = (now - timedelta(days=days)).strftime("%Y-%m-%d")
    out = {}
    for path in sorted(CAT_DIR.glob("????-??.csv")) if CAT_DIR.exists() else []:
        if path.stem < since[:7]:
            continue
        with open(path, newline="") as f:
            for r in csv.DictReader(f):
                if r["day"] < since:
                    continue
                out.setdefault(int(r["id"]), []).append((r["day"], int(float(r["market"])), int(r["min"]), int(r["qty"])))
    for v in out.values():
        v.sort()
    return out


def build_public(cfg, now, extra_info=None):
    """Write docs/catalog.json and docs/cat/NN.json. Returns the number of searchable items."""
    items = load_items()
    extra_info = extra_info or {}
    tracked = {i["id"] for i in cfg["items"]}
    hist = _load_days(now, HISTORY_DAYS)
    index = {}
    shards = {}
    for iid, rows in hist.items():
        meta = items.get(str(iid), {})
        name = meta.get("n")
        if not name:
            continue          # can't search for what has no name yet
        last = rows[-1]
        week = [r for r in rows if r[0] >= (now - timedelta(days=8)).strftime("%Y-%m-%d")]
        c7 = round((last[1] / week[0][1] - 1) * 100, 1) if len(week) >= 4 and week[0][1] else None
        index[iid] = [name, meta.get("q"), meta.get("u") or meta.get("i"), last[1], last[2], last[3], c7, 1 if iid in tracked else 0,
                      meta.get("s"), meta.get("sc") or meta.get("c"), last[0]]
        shards.setdefault(iid % SHARDS, {})[iid] = [[r[0], r[1], r[2], r[3]] for r in rows]
    # icons and names for tracked items even if they aren't commodities
    for iid in tracked:
        meta = items.get(str(iid), {})
        if iid not in index and meta.get("n"):
            index[iid] = [meta["n"], meta.get("q"), meta.get("u") or meta.get("i"), None, None, None, None, 1, meta.get("s"), meta.get("sc") or meta.get("c"), None]
    (DOCS / "cat").mkdir(exist_ok=True)
    for k in range(SHARDS):
        (DOCS / "cat" / f"{k:02d}.json").write_text(json.dumps(shards.get(k, {}), separators=(",", ":")), encoding="utf-8")
    (DOCS / "catalog.json").write_text(json.dumps({"updated": now.isoformat(), "shards": SHARDS, "items": index},
                                                  ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return len(index)


def icons(cfg, extra_info=None):
    """{id: [Blizzard icon URL or None, Wowhead icon name or None]} for tracked items."""
    items = load_items()
    extra_info = extra_info or {}
    out = {}
    for it in cfg["items"]:
        k = str(it["id"])
        url = (items.get(k) or {}).get("u")
        name = (extra_info.get(k) or {}).get("icon")
        if url or name:
            out[it["id"]] = [url, name]
    return out
