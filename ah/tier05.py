"""Tier 0.5 tab: the dungeon set 2 quest chain, priced live.

config.toml holds the chain as [[tier05.quest]] blocks, in order:

  [[tier05.quest]]
  stage = 3
  name  = "Anthion's Strange Request"
  done  = false
  gold  = 0                         # raw gold handed in or paid to a vendor for this quest
  gold_for = ""                     # what the gold is for
  items = [ { id = 14342, name = "Mooncloth", qty = 3, have = 0 }, ... ]   # bought on the auction house
  farm  = ["25 Ogre Warbeads (Gordok ogres)"]                                # drops, keys, your T0 pieces

Items can be tracked or untracked: untracked ones are priced from the hourly files every commodity
and rare BoE gear get (docs/h). A quest marked done costs nothing more; `have` lowers what's left.
"""
import html
import statistics as st
from datetime import timedelta

from .stats import coins

GOOD = 0.97      # same flags as the shopping lists
DEAR = 1.10
FRESH = timedelta(hours=3)   # a price older than this counts as "not listed now"


def _n(x):
    return f"{x:,}".replace(",", " ")


def _price(rows, now):
    """(price now or None, 7-day median or None, last seen price, listed now?)"""
    if not rows:
        return None, None, None, False
    week = [r[2] for r in rows if r[0] > now - timedelta(days=7)]
    median = st.median(week) if len(week) >= 12 else None
    fresh = now - rows[-1][0] <= FRESH
    return (rows[-1][2] if fresh else None), median, rows[-1][2], fresh


def _day_value(rows, day_end):
    """Average market value in the 24 h ending at day_end, or the last value before it."""
    vals = [r[2] for r in rows if day_end - timedelta(hours=24) < r[0] <= day_end]
    if vals:
        return st.mean(vals)
    before = [r[2] for r in rows if r[0] <= day_end]
    return before[-1] if before else None


def _wowhead(iid, name):
    return f'<a href="https://www.wowhead.com/forever/item={iid}" target="_blank" rel="noopener">{html.escape(name)}</a>'


def build(cfg, hist, extra_hist, now, names_extra=None):
    """Everything the tab and its totals need: [(quest, [item rows]), ...] plus sums."""
    t = cfg.get("tier05") or {}
    quests = t.get("quest", [])
    names = {i["id"]: i["name"] for i in cfg["items"]}
    names_extra = names_extra or {}
    out = {"quests": [], "left_mats": 0, "left_gold": 0, "all_mats": 0, "all_gold": 0,
           "left_med": 0, "missing": [], "done": 0, "n": len(quests), "next": None, "need": {}}
    for q in quests:
        done = bool(q.get("done"))
        gold = float(q.get("gold", 0) or 0) * 10000
        out["all_gold"] += gold
        if not done:
            out["left_gold"] += gold
            if out["next"] is None:
                out["next"] = q
        else:
            out["done"] += 1
        rows = []
        for it in q.get("items", []):
            iid, qty = it["id"], int(it["qty"])
            have = qty if done else min(qty, int(it.get("have", 0)))
            left = qty - have
            prows = hist.get(iid) or extra_hist.get(iid) or []
            price, median, last, fresh = _price(prows, now)
            use = price if price is not None else (median if median is not None else last)
            name = it.get("name") or names.get(iid) or names_extra.get(iid) or f"item {iid}"
            cost = left * use if use is not None else None
            if use is not None:
                out["all_mats"] += qty * use
            if left:
                if cost is None:
                    out["missing"].append(name)
                else:
                    out["left_mats"] += cost
                    out["left_med"] += left * (median if median is not None else use)
                out["need"][iid] = out["need"].get(iid, 0) + left
            rows.append({"id": iid, "name": name, "qty": qty, "have": have, "left": left, "price": price,
                         "full": qty * use if use is not None else None,
                         "median": median, "last": last, "fresh": fresh, "cost": cost, "rows": prows})
        out["quests"].append((q, rows, done))
    out["left"] = out["left_mats"] + out["left_gold"]
    out["all"] = out["all_mats"] + out["all_gold"]
    # what's left, day by day over the last 14 days (today's shopping list at each day's prices)
    series = []
    for k in range(13, -1, -1):
        day_end = now - timedelta(days=k)
        total, ok = out["all_gold"], True
        for q, rows, done in out["quests"]:
            for r in rows:
                v = _day_value(r["rows"], day_end)
                if v is None:
                    ok = False
                    break
                total += r["qty"] * v
            if not ok:
                break
        if ok:
            series.append((k, total))
    out["series"] = series
    return out


def _flag(r):
    if r["left"] == 0:
        return '<span class="sflag done">done</span>'
    if r["price"] is None:
        seen = f', last {coins(r["last"])}' if r["last"] is not None else ""
        return f'<span class="sflag none">not listed now{seen}</span>'
    m = r["median"]
    if m and r["price"] <= GOOD * m:
        return f'<span class="sflag good">buy now, {(1 - r["price"] / m) * 100:.0f}% under usual</span>'
    if m and r["price"] >= DEAR * m:
        return f'<span class="sflag dear">wait, {(r["price"] / m - 1) * 100:.0f}% over usual</span>'
    return '<span class="sflag ok">normal price</span>'


def tab_html(cfg, data, heading, tile, line_chart, now):
    t = cfg.get("tier05") or {}
    if not t.get("quest"):
        return ""
    stages = t.get("stages", [])
    d = data
    nxt = d["next"]
    left_items = sum(1 for _, rows, _ in d["quests"] for r in rows if r["left"])
    diff = d["left_mats"] - d["left_med"]
    tiles = [
        tile("Total from scratch", coins(d["all"]), "the whole chain at today's prices"),
        tile("Materials, whole chain", coins(d["all_mats"]), "everything bought on the auction house"),
        tile("Raw gold, whole chain", coins(d["all_gold"]), "quest hand-ins and vendor buys"),
        tile("Left to pay", coins(d["left"]),
             f'{coins(d["left_mats"])} materials + {coins(d["left_gold"])} gold' + (" (some not listed)" if d["missing"] else "")),
        tile("Quests done", f'{d["done"]} / {d["n"]}',
             f'next: {html.escape(nxt["name"])}' if nxt else "the set is complete"),
        tile("Left vs. usual prices", (f'<span class="{"up" if diff <= 0 else "down"}">{coins(abs(diff))} '
                                  f'{"cheaper" if diff <= 0 else "dearer"}</span>') if d["left_med"] else "–",
             "what's left, vs. its 7-day median"),
    ]
    out = [heading(html.escape(t.get("title", "Tier 0.5")), "chest",
                   extra=' <span class="muted small">the dungeon set 2 quest chain, priced live</span>')]
    if t.get("note"):
        out.append(f'<p class="small muted">{html.escape(t["note"])}</p>')
    out.append(f'<div class="tiles">{"".join(tiles)}</div>')
    out.append('<div class="t05-chart"><h3>Total from scratch, last 14 days</h3><p class="small muted">Every material in the chain '
               'at each day\'s average price, plus the raw gold.</p>'
               + line_chart(d["series"], now, lambda v: f"{v / 10000:.0f}g",
                            "Tier 0.5 total cost from scratch") + '</div>')
    out.append('<details class="explain"><summary>How to read this</summary><p class="small muted">Price now = market value '
               '(average of the cheapest 15% of units listed). <b>Buy now</b> = at least 3% under the 7-day median; '
               '<b>wait</b> = 10%+ over it. Raw gold is what you hand to a quest giver or pay a vendor. Items you farm '
               '(drops, keys, your Tier 0 pieces) are listed but not priced. <b>Full cost</b> is what each line costs from scratch; <b>Left</b> is what you still need to buy or pay. Finished quests are ticked.</p></details>')
    for si in sorted({int(q.get("stage", 0)) for q, _, _ in d["quests"]}):
        qs = [(q, rows, done) for q, rows, done in d["quests"] if int(q.get("stage", 0)) == si]
        reward = stages[si - 1] if 0 < si <= len(stages) else ""
        s_left = sum((r["cost"] or 0) for _, rows, _ in qs for r in rows if r["left"]) \
            + sum(float(q.get("gold", 0) or 0) * 10000 for q, _, done in qs if not done)
        s_full = sum((r["full"] or 0) for _, rows, _ in qs for r in rows) \
            + sum(float(q.get("gold", 0) or 0) * 10000 for q, _, _ in qs)
        s_done = all(done for _, _, done in qs)
        body = []
        for q, rows, done in qs:
            gold = float(q.get("gold", 0) or 0) * 10000
            mark = '<span class="t05-mark done" title="Done">✓</span>' if done else '<span class="t05-mark" title="To do">○</span>'
            gtxt = ("Raw gold" + (f': {html.escape(q["gold_for"])}' if q.get("gold_for") else "")) if gold else ""
            here = ' <span class="sflag good">you are here</span>' if q is nxt else ""
            qnote = f'<div class="small muted">{html.escape(q["note"])}</div>' if q.get("note") else ""
            gcell = (f'<td class="num">{coins(gold)}</td><td class="num">'
                     + (coins(gold) if not done else '<span class="muted">paid</span>') + '</td>')
            body.append(f'<tr class="t05-q{" is-done" if done else ""}"><td colspan="5">{mark} <b>{html.escape(q["name"])}</b>{here}'
                        f'{qnote}</td><td></td><td></td></tr>')
            if gtxt:
                body.append(f'<tr class="t05-i t05-gold{" is-done" if done else ""}"><td colspan="5"><span class="t05-tag gold">gold</span> {gtxt}</td>{gcell}</tr>')
            for r in rows:
                need = f'{_n(r["have"])} / {_n(r["qty"])}' if r["have"] and r["left"] else _n(r["qty"])
                body.append(f'<tr class="t05-i{" is-done" if not r["left"] else ""}"><td>{_wowhead(r["id"], r["name"])}</td>'
                            f'<td class="num">{need}</td><td class="num">{coins(r["price"]) if r["price"] is not None else "–"}</td>'
                            f'<td class="num">{coins(r["median"]) if r["median"] is not None else "–"}</td><td>{_flag(r)}</td>'
                            f'<td class="num">{coins(r["full"]) if r["full"] is not None else "–"}</td>'
                            f'<td class="num">{coins(r["cost"]) if r["left"] and r["cost"] is not None else ("" if r["left"] else "<span class=muted>bought</span>")}</td></tr>')
            for f in q.get("farm", []):
                body.append(f'<tr class="t05-i t05-farm{" is-done" if done else ""}"><td colspan="5">'
                            f'<span class="t05-tag">farm</span> {html.escape(f)}</td><td></td><td></td></tr>')
        title = f'Stage {si}' + (f': {html.escape(reward)}' if reward else "")
        status = '<span class="sflag done">done</span>' if s_done else f'<span class="small muted">{coins(s_left)} left</span>'
        left_cell = '<span class="sflag done">done</span>' if s_done else f'<b>{coins(s_left)}</b>'
        out.append(f"""<div class="shop t05-stage{' is-done' if s_done else ''}"><h3>{title} <span class="t05-st">{coins(s_full)}</span> {status}</h3>
<div class="t05-wrap"><table class="trend shopping t05"><colgroup><col><col class="c-n"><col class="c-p"><col class="c-p"><col class="c-f"><col class="c-p"><col class="c-p"></colgroup>
<thead><tr><th>Quest / item</th><th class="num">Needed</th><th class="num">Price now</th>
<th class="num">7-day median</th><th>Now?</th><th class="num">Full cost</th><th class="num">Left</th></tr></thead><tbody>{''.join(body)}</tbody>
<tfoot><tr><td colspan="5"><b>Stage {si}</b></td><td class="num"><b>{coins(s_full)}</b></td><td class="num">{left_cell}</td></tr></tfoot></table></div></div>""")
    out.append(f"""<div class="t05-total"><span>Total from scratch</span><b>{coins(d['all'])}</b>
<span class="small muted">{coins(d['all_mats'])} materials + {coins(d['all_gold'])} raw gold · {coins(d['left'])} still to pay</span></div>""")
    return "\n".join(out)


CSS = """
.t05 tr.t05-q td { padding-top:14px; border-top:1px solid var(--line); }
.t05 tbody tr.t05-q:first-child td { border-top:0; padding-top:6px; }
.t05 tr.t05-i td:first-child { padding-left:28px; }
.t05 tr.is-done, .t05 tr.is-done a { color:var(--muted); }
.t05 tr.t05-i.is-done td:first-child a { text-decoration:line-through; text-decoration-color:rgba(255,255,255,.25); }
.t05-mark { display:inline-block; width:18px; color:var(--muted); } .t05-mark.done { color:var(--up); font-weight:700; }
.t05-tag { font-size:11px; border:1px solid var(--line); border-radius:999px; padding:0 7px; color:var(--muted); margin-right:4px; }
.t05-tag.gold { color:var(--accent); border-color:var(--accent); }
.t05-chart { max-width:620px; margin:8px 0 6px; }
.t05-stage.is-done h3 { color:var(--muted); }
.t05-st { font-family:var(--sans, inherit); font-size:15px; margin-left:6px; color:var(--fg); }
.t05 { table-layout:fixed; width:100%; } .t05 col.c-n { width:80px; } .t05 col.c-p { width:108px; } .t05 col.c-f { width:180px; }
.t05-wrap { overflow-x:auto; -webkit-overflow-scrolling:touch; }
@media (max-width:900px) { .t05 { min-width:900px; }
  .t05 th:nth-child(3), .t05 td:nth-child(3), .t05 th:nth-child(4), .t05 td:nth-child(4) { display:table-cell; } }
.t05-total { display:flex; flex-wrap:wrap; gap:6px 14px; align-items:baseline; border:1px solid var(--accent); border-radius:10px;
  padding:12px 16px; margin:10px 0 24px; font-family:var(--serif); font-size:18px; }
.t05-total b { font-size:22px; }
"""
