"""Investment watchlist: items you might buy now and sell later.

What you write in config.toml (by hand, on GitHub's web editor):
  [[catalyst]]    a dated event that should change demand, e.g. raids opening.
  [[investment]]  an item to watch, why (thesis), what it's used for later, which
                  catalyst it waits for, and optionally how many you bought and at what price.

What this module works out on every run, from the price history:
  - where today's price sits in the range seen since tracking began (0% = cheapest, 100% = dearest)
  - today's price vs. the 7-day average
  - the 7-day trend and the supply trend (from ah/trends.py)
  - days until the catalyst
  - the going rate: the median of the daily averages over the last 14 days (since the hotfix, if newer),
    so a price level that has moved for good becomes the new normal instead of looking dear forever
  - a signal: Buy / Buy slowly / Falling, wait / Pricey, wait / Sell window / Fair price / Not listed yet
  - optional `rebase = "2026-12-12T01:07:00Z"` + `hotfix = "what changed"`: after a hotfix changes a recipe,
    the range and the sell comparison only use prices since that date (the median since then is the new normal)
  - your profit or loss, if you filled in bought_qty and bought_at

It only reads prices. It never buys or sells anything.
"""
import re
import statistics as st
from datetime import datetime, timedelta, timezone

from . import trends

AH_CUT = 0.05

# signal rules (see _signal() below). Chosen 2026-12-18 by a backtest over every tracked item. Re-tested
# 2026-12-27 (18 Nov - 27 Dec, every 6th snapshot, before the 5% cut): buys were a median +4% three days later
# (up 56% of the time), not the +23% first reported. After the Dec 17 hotfix: herbs and raid prep -12%, the rest +7%.
FAIR_DAYS = 14           # the going rate: median of the daily averages over this many days
BUY_DISCOUNT = -10       # buy: at least 10% under the going rate ...
BUY_PERCENTILE = 20      # ... and among the cheapest 20% of the last 14 days' prices ...
FALL_WEEK = -10          # ... and not falling steadily: 7-day trend <= -10% with steadiness >= 0.5,
FALL_WEEK_R2 = 0.5
FALL_MONTH = -15         # or 30-day trend <= -15% with steadiness >= 0.6
FALL_MONTH_R2 = 0.6
PRICEY_PREMIUM = 10      # pricey: at least 10% over the going rate and among the dearest 20%
PRICEY_PERCENTILE = 80
BACKTEST_BUY = 4         # backtest results shown in the page's explanation (median 3-day change)
BACKTEST_BUY_UP = 56     # % of buys that were higher three days later
BACKTEST_HERBS = -12     # buys on herbs and raid prep since the Dec 17 hotfix
BACKTEST_OTHER = 7       # buys on everything else since then
SELL_DAYS_AFTER = 21     # a sell window lasts this long after the catalyst ...
SELL_GAIN = 15           # ... if the price is at least 15% over its pre-catalyst average


def parse_money(v):
    """'12s 50c', '8g', '1g 2s 3c', or a whole number of copper -> copper (int). None if empty."""
    if v is None or v == "":
        return None
    if isinstance(v, (int, float)):
        return int(v)
    total, found = 0, False
    for amount, unit in re.findall(r"(\d+(?:\.\d+)?)\s*([gsc])", str(v).lower()):
        total += float(amount) * {"g": 10000, "s": 100, "c": 1}[unit]
        found = True
    if not found:
        raise SystemExit(f"config.toml: can't read the price {v!r}. Write it like \"12s 50c\" or \"8g 20s\".")
    return int(round(total))


def _when(d):
    """TOML date / datetime / ISO string -> aware UTC datetime."""
    if isinstance(d, str):
        d = datetime.fromisoformat(d.replace("Z", "+00:00"))
    if not isinstance(d, datetime):
        return datetime(d.year, d.month, d.day, tzinfo=timezone.utc)
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def catalysts(cfg, now):
    """[{name, date (datetime UTC), note, days}] sorted by date. days < 0 = already happened."""
    out = []
    for c in cfg.get("catalyst", []):
        when = _when(c["date"])
        out.append({"name": c["name"], "date": when, "note": c.get("note", ""),
                    "days": (when - now).total_seconds() / 86400})
    return sorted(out, key=lambda c: c["date"])


def strategy(cfg, evals, hist, tr, now):
    """The [strategy] block, with the current phase marked and each price limit checked. None if there's no plan."""
    plan = cfg.get("strategy")
    if not plan:
        return None
    phases = sorted(({**p, "start": _when(p["start"])} for p in plan.get("phase", [])), key=lambda p: p["start"])
    current = max((i for i, p in enumerate(phases) if p["start"] <= now), default=-1)
    for i, p in enumerate(phases):
        p["state"] = "now" if i == current else "past" if i < current else "next"
    names = {i["id"]: i["name"] for i in cfg["items"]}
    falling = {e["id"]: e["falling"] for e in evals}
    limits = []
    for x in plan.get("limit", []):
        rows, cap = hist.get(x["id"], []), parse_money(x["max"])
        price = rows[-1][2] if rows and rows[-1][0] == now else None
        if price is None:
            state, text = "unlisted", "Not listed"
        elif price > cap:
            state, text = "pricey", f"{(price / cap - 1) * 100:.0f}% over" if price >= cap * 1.01 else "Just over"
        elif falling.get(x["id"], _falling(tr.get(x["id"]))):
            state, text = "falling", "Under, still falling"
        else:
            state, text = "buy", "Under the limit"
        limits.append({"id": x["id"], "name": names.get(x["id"], f"item {x['id']}"), "max": cap, "now": price,
                       "state": state, "text": text, "why": x.get("why", "")})
    return {"title": plan.get("title", "The plan"), "updated": plan.get("updated"), "points": plan.get("points", []),
            "phases": phases, "limits": limits}


def _signal(e):
    if e["now"] is None:
        return "unlisted", "Not listed yet"
    cat = e["catalyst"]
    after = cat is not None and cat["days"] < 0
    if after and -cat["days"] <= SELL_DAYS_AFTER and e["vs_before"] is not None and e["vs_before"] >= SELL_GAIN:
        return "sell", "Sell window"
    disc, pct = e["vs_fair"], e["percentile"]
    if e["falling"]:
        return "falling", "Falling, wait for it to settle"
    if disc is not None and pct is not None and disc <= BUY_DISCOUNT and pct <= BUY_PERCENTILE:
        return "buy", "Buy zone"
    if disc is not None and pct is not None and disc >= PRICEY_PREMIUM and pct >= PRICEY_PERCENTILE:
        return "pricey", "Pricey, wait for a dip"
    if cat and not after:
        return "accumulate", "Accumulate slowly"
    return "hold", "Fair price"


def _falling(t):
    """A steady fall (7 or 30 days): cheap prices on these kept getting cheaper in the backtest."""
    if not t:
        return False
    return ((t.get("week") is not None and t["week"] <= FALL_WEEK and (t.get("week_r2") or 0) >= FALL_WEEK_R2) or
            (t.get("month") is not None and t["month"] <= FALL_MONTH and (t.get("month_r2") or 0) >= FALL_MONTH_R2))


def evaluate(cfg, hist, tr, now):
    """One dict per [[investment]], in config order."""
    items = {i["id"]: i for i in cfg["items"]}
    cats = {c["name"]: c for c in catalysts(cfg, now)}
    out = []
    for inv in cfg.get("investment", []):
        iid = inv["id"]
        it = items.get(iid)
        e = {"id": iid, "name": it["name"] if it else f"item {iid}", "inv": inv, "missing": it is None,
             "catalyst": cats.get(inv.get("catalyst")), "now": None, "position": None, "low": None, "high": None,
             "vs_week": None, "vs_before": None, "trend": None, "supply": None, "daily": [], "qty_now": None,
             "bought_qty": inv.get("bought_qty"), "bought_at": parse_money(inv.get("bought_at")),
             "value": None, "pnl": None, "pnl_pct": None,
             "rebase": _when(inv["rebase"]) if inv.get("rebase") else None, "hotfix": inv.get("hotfix", ""), "vs_since": None,
             "computed_at": now, "fair": None, "vs_fair": None, "percentile": None, "falling": False}
        rows = hist.get(iid, [])
        if rows:
            last = rows[-1]
            if last[0] == now:
                e["now"], e["qty_now"] = last[2], last[3]
            daily = trends.daily_means(rows, now, 400)
            # range: daily averages once there are a few days, otherwise individual snapshots.
            # `rebase` (e.g. a hotfix that changed the recipe) restarts the range at that date: older prices no longer apply.
            since = [r for r in rows if e["rebase"] and r[0] >= e["rebase"]]
            if e["rebase"] and len(since) >= 6:
                pool = [r[2] for r in since]
                e["vs_since"] = (last[2] / st.median(pool) - 1) * 100 if e["now"] is not None else None
            else:
                pool = [m for _, m, _ in daily] if len(daily) >= 3 else [r[2] for r in rows]
            e["low"], e["high"] = min(pool), max(pool)
            if e["now"] is not None and e["high"] > e["low"]:
                e["position"] = max(0, min(100, (e["now"] - e["low"]) / (e["high"] - e["low"]) * 100))
            week = [r[2] for r in rows if r[0] > now - timedelta(days=7)]
            if e["now"] is not None and len(week) >= 12:
                e["vs_week"] = (e["now"] / st.mean(week) - 1) * 100
            cat = e["catalyst"]
            if cat and cat["days"] < 0 and e["now"] is not None:
                if e["vs_since"] is not None:    # rebased: measure the spike against the new, post-change level
                    e["vs_before"] = e["vs_since"]
                else:
                    before = [r[2] for r in rows if cat["date"] - timedelta(days=7) <= r[0] < cat["date"]]
                    if before:
                        e["vs_before"] = (e["now"] / st.mean(before) - 1) * 100
            t = tr.get(iid)
            if t:
                e["trend"], e["supply"], e["daily"] = t["week"], t["supply_week"], t["daily"]
            e["falling"] = _falling(t)
            # going rate and where today's price sits among the last two weeks (since the hotfix, if newer)
            start = now - timedelta(days=FAIR_DAYS)
            if e["rebase"] and e["rebase"] > start:
                start = e["rebase"]
            fair_days = [m for k, m, _ in trends.daily_means(rows, now, FAIR_DAYS) if now - timedelta(days=k) > start]
            recent = sorted(r[2] for r in rows if r[0] > start)
            if e["now"] is not None and len(fair_days) >= 4 and len(recent) >= 30:
                price = st.median(r[2] for r in rows[-3:])     # last 3 snapshots, so one odd snapshot can't decide
                e["fair"] = st.median(fair_days)
                e["vs_fair"] = (price / e["fair"] - 1) * 100
                e["percentile"] = sum(1 for p in recent if p < price) / len(recent) * 100
        if e["bought_qty"] and e["bought_at"] and e["now"] is not None:
            cost = e["bought_qty"] * e["bought_at"]
            e["value"] = e["bought_qty"] * e["now"] * (1 - AH_CUT)
            e["pnl"] = e["value"] - cost
            e["pnl_pct"] = e["pnl"] / cost * 100
        e["signal"], e["signal_text"] = _signal(e)
        out.append(e)
    return out
