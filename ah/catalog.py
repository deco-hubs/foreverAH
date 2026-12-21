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


GEAR_CLASSES = {"Armor", "Weapon"}
GEAR_QUALITIES = {"rare", "epic", "legendary"}
# Dire Maul books: one-off auctions that aren't armour or weapons, recorded like gear (user, 2026-12-14).
# Class books that start the Royal Seal of Eldre'Thalas quests, Foror's Compendium and the librams.
BOOK_IDS = {18356, 18357, 18358, 18359, 18360, 18361, 18362, 18363, 18364,   # class books
            18401,                                                            # Foror's Compendium
            11732, 11733, 11734, 11736, 11737, 18332, 18333, 18334}           # librams
BOOK_NAMES = {"Libram of Binding"}   # new in Forever, id not known yet


def is_book(iid, meta):
    return iid in BOOK_IDS or (meta or {}).get("n") in BOOK_NAMES


# Grey (poor-quality) items are vendor trash: left out of everything the catalog records or shows
# (user, 2026-12-18). Items not looked up yet are recorded until their quality is known, then purged.
def is_grey(meta):
    return (meta or {}).get("q") == "poor"


def drop_grey(ids, keep=()):
    """`ids` without the grey items (ids in `keep`, e.g. tracked ones, always stay)."""
    items = load_items()
    return {i for i in ids if i in keep or not is_grey(items.get(str(i)))}


def purge_grey(keep=()):
    """Delete recorded history of grey items (daily rows and hourly files). Returns a short log line."""
    items = load_items()
    grey = {int(k) for k, m in items.items() if is_grey(m)} - set(keep)
    rows = files = 0
    for path in sorted(CAT_DIR.glob("????-??.csv")) if CAT_DIR.exists() else []:
        with open(path, newline="") as f:
            all_rows = list(csv.DictReader(f))
        kept = [r for r in all_rows if int(r["id"]) not in grey]
        if len(kept) != len(all_rows):
            with open(path, "w", newline="") as f:
                w = csv.DictWriter(f, fieldnames=FIELDS)
                w.writeheader()
                w.writerows(kept)
            rows += len(all_rows) - len(kept)
    if HOURLY_DIR.exists():
        for month in (p for p in HOURLY_DIR.iterdir() if p.is_dir()):
            for iid in grey:
                f = month / f"{iid}.csv"
                if f.exists():
                    f.unlink()
                    files += 1
    return f"grey items purged: {rows} daily rows, {files} hourly files" if rows or files else ""
WORKERS = 8          # parallel look-ups (Blizzard allows 100 requests a second)


FAILED = object()    # the API didn't answer properly: try this item again next run


def _lookup_one(client, iid, region):
    """Name, quality, vendor price, class and icon for one item, None if no namespace knows it, or FAILED
    if the API had a problem (an outage must not mark items as unknown for RETRY_DAYS)."""
    for ns in NAMESPACES:
        ns = ns.format(r=region)
        try:
            data, _ = client.get_ns(f"/data/wow/item/{iid}", ns)
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                continue         # this namespace doesn't have it
            return FAILED
        except Exception:
            return FAILED
        entry = {"n": data.get("name"), "ns": ns,
                 "q": (data.get("quality") or {}).get("type", "").lower() or None,
                 "s": data.get("sell_price"),
                 "c": (data.get("item_class") or {}).get("name"),
                 "sc": (data.get("item_subclass") or {}).get("name")}
        # gear below rare is never shown, so skip its icon request
        if not (entry["c"] in GEAR_CLASSES and entry["q"] not in GEAR_QUALITIES):
            try:
                media, _ = client.get_ns(f"/data/wow/media/item/{iid}", ns)
                icon = next((a.get("value") for a in media.get("assets", []) if a.get("key") == "icon"), None)
                entry["i"] = _icon_name(icon)
                entry["u"] = icon          # Forever icons are numbered files: keep Blizzard's full URL
            except Exception:
                pass
        return {k: v for k, v in entry.items() if v not in (None, "")} if entry.get("n") else None
    return None


def lookup(client, ids, region="eu"):
    """Look up names, quality, icon and vendor price for ids not in the cache yet (parallel, time-boxed).

    `ids` in priority order (tracked items first). Returns (found, missed) for the log.
    """
    from concurrent.futures import ThreadPoolExecutor
    cache = load_items()
    today = datetime.now(timezone.utc).date()
    start = time.monotonic()

    def needed(iid):
        have = cache.get(str(iid))
        if not have:
            return True
        if "miss" in have:
            return (today - datetime.fromisoformat(have["miss"]).date()).days >= RETRY_DAYS
        if have.get("c") in GEAR_CLASSES and have.get("q") not in GEAR_QUALITIES:
            return False                     # known green/white gear: no icon needed
        return not have.get("u")

    todo = [i for i in dict.fromkeys(ids) if needed(i)]
    found = missed = 0
    with ThreadPoolExecutor(WORKERS) as pool:
        for k in range(0, len(todo), WORKERS * 4):
            if time.monotonic() - start > LOOKUP_SECONDS:
                break
            chunk = todo[k:k + WORKERS * 4]
            results = list(pool.map(lambda i: _lookup_one(client, i, region), chunk))
            if all(r is FAILED for r in results):
                break            # the API is down: don't use up the job's time limit waiting for it
            for iid, entry in zip(chunk, results):
                if entry is FAILED:
                    continue
                if entry:
                    cache[str(iid)] = entry
                    found += 1
                else:
                    cache[str(iid)] = {"miss": today.isoformat()}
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
        if is_grey(meta) and iid not in tracked:
            continue          # grey items are left out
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


# ---------- hourly history for every commodity -----------------------------------------------
# docs/h/YYYY-MM/<id>.csv, one line per snapshot: "YYYY-MM-DDTHH:MM,min,market,qty".
# Append-only (cheap for git), one small file per item per month, so an item page downloads only
# its own history. Tracked items are left out: they already have data/YYYY-MM.csv.
# Roll-up: once a month is more than HOURLY_KEEP_DAYS old, its files are rewritten as 4-hour
# averages (a ".4h" marker file says so); after FOURH_KEEP_DAYS the month is deleted, and the
# daily rows in data/catalog/ remain.
HOURLY_DIR = DOCS / "h"
HOURLY_KEEP_DAYS = 14
FOURH_KEEP_DAYS = 92


def append_hourly(listings, commodity_ids, snap_time, tracked):
    month = HOURLY_DIR / snap_time.strftime("%Y-%m")
    month.mkdir(parents=True, exist_ok=True)
    t = snap_time.strftime("%Y-%m-%dT%H:%M")
    n = 0
    for iid in commodity_ids:
        if iid in tracked or not listings.get(iid):
            continue
        s = stats.summarize(listings[iid])
        with open(month / f"{iid}.csv", "a") as f:
            f.write(f"{t},{s['min']},{s['market']},{s['qty']}\n")
        n += 1
    return n


def _month_end(ym):
    y, m = int(ym[:4]), int(ym[5:7])
    nxt = datetime(y + (m == 12), m % 12 + 1, 1, tzinfo=timezone.utc)
    return nxt


def rollup(now):
    """4-hour averages for old months, delete very old ones. Returns a short log line."""
    if not HOURLY_DIR.exists():
        return ""
    done = []
    for month in sorted(p for p in HOURLY_DIR.iterdir() if p.is_dir()):
        end = _month_end(month.name)
        age = (now - end).total_seconds() / 86400
        if age > FOURH_KEEP_DAYS:
            for f in month.iterdir():
                f.unlink()
            month.rmdir()
            done.append(f"{month.name} deleted")
        elif age > HOURLY_KEEP_DAYS and not (month / ".4h").exists():
            for f in month.glob("*.csv"):
                buckets = {}
                for line in f.read_text().splitlines():
                    t, mn, mk, q = line.split(",")
                    key = t[:11] + f"{int(t[11:13]) // 4 * 4:02d}:00"
                    b = buckets.setdefault(key, [10 ** 12, 0, 0, 0])
                    b[0] = min(b[0], int(mn)); b[1] += int(mk); b[2] = int(q); b[3] += 1
                f.write_text("".join(f"{k},{b[0]},{round(b[1] / b[3])},{b[2]}\n" for k, b in sorted(buckets.items())))
            (month / ".4h").write_text("4-hour averages\n")
            done.append(f"{month.name} rolled up to 4-hour")
    return ", ".join(done)


def load_hourly(now, days=33):
    """{id: [(datetime, min, market, qty), ...]} for untracked commodities over the last `days` days."""
    since = now - timedelta(days=days)
    out = {}
    if not HOURLY_DIR.exists():
        return out
    for month in sorted(p for p in HOURLY_DIR.iterdir() if p.is_dir()):
        if _month_end(month.name) < since:
            continue
        for f in month.glob("*.csv"):
            iid = int(f.stem)
            rows = out.setdefault(iid, [])
            for line in f.read_text().splitlines():
                t, mn, mk, q = line.split(",")
                when = datetime.fromisoformat(t).replace(tzinfo=timezone.utc)
                if when >= since:
                    rows.append((when, int(mn), int(mk), int(q)))
    for v in out.values():
        v.sort()
    return out


def extra_items(cfg, ids):
    """[{id, name, category}] for untracked ids that have a name in the catalog (category = item type)."""
    items = load_items()
    tracked = {i["id"] for i in cfg["items"]}
    out = []
    for iid in ids:
        meta = items.get(str(iid), {})
        if iid not in tracked and meta.get("n") and meta.get("c") not in GEAR_CLASSES and not is_book(iid, meta) \
                and not is_grey(meta):
            out.append({"id": iid, "name": meta["n"], "category": meta.get("sc") or meta.get("c") or "Other", "untracked": True})
    return out



# ---------- BoE gear (rare and better) -------------------------------------------------------
def gear_ids(auctions):
    """Item ids among the one-off (non-commodity) auctions, most listed first."""
    from collections import Counter
    return [i for i, _ in Counter(a["item"]["id"] for a in auctions if a.get("buyout")).most_common()]


def tracked_gear(auction_ids):
    """The ids among `auction_ids` the catalog knows as rare/epic/legendary armour or weapons, or Dire Maul books."""
    items = load_items()
    out = set()
    for iid in auction_ids:
        m = items.get(str(iid)) or {}
        if (m.get("c") in GEAR_CLASSES and m.get("q") in GEAR_QUALITIES) or is_book(iid, m):
            out.add(iid)
    return out


def gear_variants(auctions, ids):
    """{id: [[variant, cheapest buyout, listings], ...]} (variant = its bonus-list codes, e.g. a random suffix)."""
    out = {}
    for a in auctions:
        it = a.get("item", {})
        iid, buy = it.get("id"), a.get("buyout")
        if iid not in ids or not buy:
            continue
        key = "-".join(str(b) for b in sorted(it.get("bonus_lists") or [])) or "plain"
        unit = buy / max(1, a.get("quantity", 1))
        v = out.setdefault(iid, {}).setdefault(key, [unit, 0])
        v[0] = min(v[0], unit); v[1] += 1
    return {iid: sorted(([k, round(p), n] for k, (p, n) in vs.items()), key=lambda x: x[1]) for iid, vs in out.items()}


def write_variants(variants):
    """docs/gv.json: latest variants per gear item (small; rewritten each new snapshot)."""
    (DOCS / "gv.json").write_text(json.dumps({str(k): v[:12] for k, v in variants.items()}, separators=(",", ":")),
                                  encoding="utf-8")
