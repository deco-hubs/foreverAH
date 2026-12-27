"""Builds docs/index.html: one self-contained page, served by GitHub Pages."""
import html
import json
from datetime import timedelta

from . import catalog, intro, invest, itempage, mascot, shopping, tier05, trends, whales, adventure
from .stats import LEET, coins
from .theme import BANNER, ICONS, favicon_links, heading

ICON_CLOCK = ICONS["clock"]

AH_CUT = 0.05


# ---------- small helpers ----------------------------------------------------

def _pct(new, old):
    if not new or not old:
        return None
    return (new / old - 1) * 100


def _pct_html(v, need=None):
    if v is None:
        tip = f' title="Needs {need} of history"' if need else ""
        return f'<span class="muted"{tip}>–</span>'
    cls = "up" if v > 0.5 else "down" if v < -0.5 else "muted"
    return f'<span class="{cls}">{v:+.0f}%</span>'


def _at_or_before(rows, when):
    best = None
    for r in rows:
        if r[0] <= when:
            best = r
        else:
            break
    return best


def _daily_avg_at(daily, when):
    """Average market on the day containing `when`; None if history doesn't reach back that far."""
    if not daily or daily[0][0] > when + timedelta(hours=12):
        return None
    best = None
    for t, _, mk in daily:
        if t <= when:
            best = mk
        else:
            break
    return best


def _bucket(rows, hours):
    """Average market (and min) per time bucket, to keep charts light."""
    out, cur, acc = [], None, []
    for t, mn, mk, _ in rows:
        key = int(t.timestamp() // (hours * 3600))
        if key != cur and acc:
            out.append((acc[0][0], sum(a[1] for a in acc) / len(acc), sum(a[2] for a in acc) / len(acc)))
            acc = []
        cur = key
        acc.append((t, mn, mk))
    if acc:
        out.append((acc[0][0], sum(a[1] for a in acc) / len(acc), sum(a[2] for a in acc) / len(acc)))
    return out


def _sparkline(points, w=120, h=28):
    if len(points) < 2:
        return '<span class="muted small">collecting…</span>'
    ts = [p[0].timestamp() for p in points]
    vs = [p[2] for p in points]
    lo, hi = min(vs), max(vs)
    span_t, span_v = (ts[-1] - ts[0]) or 1, (hi - lo) or 1
    xy = " ".join(f"{(t - ts[0]) / span_t * (w - 4) + 2:.1f},{h - 3 - (v - lo) / span_v * (h - 6):.1f}"
                  for t, v in zip(ts, vs))
    return (f'<svg class="spark" viewBox="0 0 {w} {h}" width="{w}" height="{h}" aria-hidden="true">'
            f'<polyline points="{xy}" fill="none" stroke="var(--accent)" stroke-width="1.5"/></svg>')


# ---------- page -------------------------------------------------------------


# ---------- trends tab -------------------------------------------------------

def _detail_row(iid, colspan, prefix="d"):
    """Hidden row under a clickable item row; the page script draws the price chart into it on first open."""
    return f"""<tr class="detail" id="{prefix}{iid}" hidden><td colspan="{colspan}"><div class="ranges" role="group" aria-label="Chart range">
<button data-r="7">7 days</button><button data-r="30" class="on">1 month</button><button data-r="91">3 months</button><button data-r="182">6 months</button><button data-r="0">Max</button></div>
<div class="chartbox" data-id="{iid}"></div>
<p class="small muted"><span class="key solid"></span> market value &nbsp; <span class="key dashed"></span> cheapest listing &nbsp;<span class="res"></span></p></td></tr>"""


def _steadiness(r2):
    if r2 is None:
        return "–"
    return "very steady" if r2 >= 0.85 else "steady" if r2 >= 0.6 else "bumpy" if r2 >= 0.3 else "no clear direction"


def _daily_spark(daily, w=110, h=26):
    vals = [m for _, m, _ in daily]
    if len(vals) < 2:
        return '<span class="muted small">collecting…</span>'
    lo, hi = min(vals), max(vals)
    xy = " ".join(f"{i / (len(vals) - 1) * (w - 4) + 2:.1f},{h - 3 - (v - lo) / ((hi - lo) or 1) * (h - 6):.1f}"
                  for i, v in enumerate(vals))
    return (f'<svg class="spark" viewBox="0 0 {w} {h}" width="{w}" height="{h}" aria-hidden="true">'
            f'<polyline points="{xy}" fill="none" stroke="var(--accent)" stroke-width="1.5"/></svg>')


def _hour_chart(index, cheap, dear, w=720, h=190, L=44, B=26, T=12, R=8):
    lo, hi = min(index) - 1.5, max(index) + 1.5
    Y = lambda v: T + (1 - (v - lo) / ((hi - lo) or 1)) * (h - T - B)
    bw = (w - L - R) / 24
    cheap_h = {(cheap[0] + i) % 24 for i in range(3)}
    dear_h = {(dear[0] + i) % 24 for i in range(3)}
    bars = []
    for hr, v in enumerate(index):
        x = L + hr * bw
        y0, y1 = sorted((Y(v), Y(100)))
        colour = "var(--up)" if hr in cheap_h else "var(--down)" if hr in dear_h else "var(--accent)"
        bars.append(f'<rect x="{x + 2:.1f}" y="{y0:.1f}" width="{bw - 4:.1f}" height="{max(y1 - y0, 1):.1f}" '
                    f'fill="{colour}" opacity="0.85"><title>{hr:02d}:00 – {v:.0f}</title></rect>')
        if hr % 3 == 0:
            bars.append(f'<text x="{x + bw / 2:.1f}" y="{h - 8}" text-anchor="middle" class="axis">{hr:02d}</text>')
    ticks = "".join(f'<text x="{L - 6}" y="{Y(v) + 4:.1f}" text-anchor="end" class="axis">{v:.0f}</text>'
                    for v in (lo + 1.5, 100, hi - 1.5))
    return (f'<svg class="chart" viewBox="0 0 {w} {h}" role="img" aria-label="Price level by hour of day">'
            f'<line x1="{L}" x2="{w - R}" y1="{Y(100):.1f}" y2="{Y(100):.1f}" stroke="var(--muted)" stroke-dasharray="3 3"/>'
            f'{"".join(bars)}{ticks}</svg>')


TOP_MOVERS = 15   # rising/falling lists show this many, the rest behind "Show all"


def _trends_tab(cfg, hist, now, tr, items_by_id, featured):
    """The Trends tab. `tr` (the standard 7/30-day labels) still drives the badges elsewhere; this tab
    has its own 1 / 7 / 14 / 30-day switch, each window pre-rendered and toggled in the browser."""
    s = trends.settings(cfg)
    tzname = cfg.get("dashboard", {}).get("timezone", "Europe/Oslo")
    default = 30
    buttons = "".join(f'<button type="button" data-win="{d}"{" class=on" if d == default else ""}>'
                      f'{"1 day" if d == 1 else f"{d} days"}</button>' for d in trends.WINDOWS)
    out = [f"""<div class="winbar" role="group" aria-label="Trend window"><span class="small muted">Window</span>{buttons}</div>
<details class="explain"><summary>How trends are found</summary><p class="small muted">Recalculated every run from the price history. An item is <b>trending</b> when a line fitted
through its prices moves at least {s['min_change']:.0f}% over the chosen window <i>and</i> the move is steady
(R² ≥ {s['min_steadiness']}), not one spike. Items whose price jumps around from hour to hour are left out as erratic.
Click any item row for its price history.</p></details>
<p class="small muted win-note" data-win="1" hidden>The 1-day window fits the raw hourly snapshots, so the normal day/night price cycle can show up as a move.</p>"""]
    for days in trends.WINDOWS:
        out.append(f'<div class="win" data-win="{days}"{"" if days == default else " hidden"}>'
                   + _trends_window(cfg, hist, now, items_by_id, featured, s, tzname, days) + "</div>")

    erratic = [items_by_id[k]["name"] for k, v in tr.items() if v["erratic"]]
    if erratic:
        out.append(f'<details class="explain" style="margin-top:24px"><summary>{len(erratic)} items left out as erratic</summary>'
                   f'<p class="small muted">Their price jumps too much between snapshots, usually because only a few cheap listings exist: '
                   f'{html.escape(", ".join(sorted(erratic)))}.</p></details>')
    return "\n".join(out)


def _trends_window(cfg, hist, now, items_by_id, featured, s, tzname, days):
    import statistics as st
    wt = trends.window_compute(cfg, hist, now, days)
    span = trends.window_name(days)
    short = "24 h" if days == 1 else f"{days} d"
    last = f"Last {span}"
    out = []

    # 1. time of day
    index, covered = trends.time_of_day(cfg, hist, now, days=max(days, 1))
    out.append(heading("Best time to buy and sell", "clock"))
    if index is None or covered < 1:
        out.append('<p class="muted">Needs at least a day of history.</p>')
    else:
        cheap, dear = trends.best_window(index)
        out.append(f"""<p>Prices are lowest around <b class="up">{cheap[0]:02d}:00–{(cheap[0] + 3) % 24:02d}:00</b>
({cheap[1] - 100:+.0f}% vs. the daily average) and highest around <b class="down">{dear[0]:02d}:00–{(dear[0] + 3) % 24:02d}:00</b>
({dear[1] - 100:+.0f}%). Buy in the green hours; list your own goods before the red ones.</p>
{_hour_chart(index, cheap, dear)}
<p class="small muted">Median price level by hour ({tzname.split('/')[-1]} time), 100 = each item's average, last {min(covered, days):.0f} day{'s' if min(covered, days) >= 1.5 else ''}, erratic items excluded.</p>""")

    # 2. movers
    def mover_rows(direction):
        rows = [(k, v) for k, v in wt.items() if v["label"] and v["label"][0] == direction]
        rows.sort(key=lambda kv: -abs(kv[1]["label"][1]))
        if not rows:
            return f'<p class="muted">Nothing is trending {direction} over the last {span}.</p>'
        body = []
        for n, (iid, v) in enumerate(rows):
            if n == TOP_MOVERS:
                body.append('</tbody><tbody class="more" hidden>')
            it = items_by_id[iid]
            _, chg, _, r2 = v["label"]
            sup = v["supply"]
            body.append(f"""<tr class="item" data-id="{iid}" tabindex="0" title="Click for the price chart"><td><a href="https://www.wowhead.com/forever/item={iid}" target="_blank" rel="noopener">{html.escape(it['name'])}</a>
<div class="small muted">{html.escape(it.get('category', ''))}</div></td>
<td class="num"><b class="{'up' if chg > 0 else 'down'}">{chg:+.0f}%</b><div class="small muted">{span}</div></td>
<td>{_steadiness(r2)}</td>
<td class="num">{f"{sup:+.0f}%" if sup is not None else "–"}</td>
<td class="num">{coins(hist[iid][-1][2])}</td>
<td class="spark-cell">{_daily_spark(v['series'])}</td></tr>
{_detail_row(iid, 6, f"t{days}-")}""")
        more = (f'<button type="button" class="showall" data-total="{len(rows)}" data-top="{TOP_MOVERS}">Show all {len(rows)}</button>'
                if len(rows) > TOP_MOVERS else "")
        return (f"""<table class="trend"><thead><tr><th>Item</th><th class="num">Change</th><th>How steady</th>
<th class="num">Supply, {short}</th><th class="num">Price now</th><th>{last}</th></tr></thead><tbody>"""
                + "".join(body) + "</tbody></table>" + more)

    out.append(heading("Trending up", "up", extra=' <span class="muted small">getting more expensive</span>') + mover_rows("up"))
    out.append(heading("Trending down", "down", extra=' <span class="muted small">getting cheaper</span>') + mover_rows("down"))

    # 3. featured category at a glance
    if featured:
        fr = []
        for it in (i for i in cfg["items"] if i.get("category") == featured and i["id"] in wt):
            v = wt[it["id"]]
            if v["erratic"]:
                state = '<span class="muted">erratic, too jumpy to call</span>'
            elif v["label"]:
                state = f'<b class="{"up" if v["label"][0] == "up" else "down"}">trending {v["label"][0]}</b>'
            elif v["change"] is None:
                state = '<span class="muted">collecting data</span>'
            else:
                state = '<span class="muted">no clear trend</span>'
            chg = f'{v["change"]:+.0f}%' if v["change"] is not None else "–"
            fr.append(f"""<tr class="item" data-id="{it['id']}" tabindex="0" title="Click for the price chart"><td>{html.escape(it['name'])}</td><td class="num">{chg}</td><td>{_steadiness(v['r2'])}</td>
<td>{state}</td><td class="spark-cell">{_daily_spark(v['series'])}</td></tr>
{_detail_row(it['id'], 5, f"f{days}-")}""")
        out.append(f"""{heading(html.escape(featured) + " at a glance", category=featured)}
<table class="trend"><thead><tr><th>Item</th><th class="num">Change, {short}</th><th>How steady</th><th>Status</th><th>{last}</th></tr></thead>
<tbody>{"".join(fr)}</tbody></table>""")

    # 4. categories
    cats = {}
    for it in cfg["items"]:
        v = wt.get(it["id"])
        if v and v["change"] is not None and not v["erratic"]:
            c = cats.setdefault(it.get("category", "Other"), {"chg": [], "up": 0, "down": 0})
            c["chg"].append(v["change"])
            if v["label"]:
                c[v["label"][0]] += 1
    if cats:
        crow = "".join(
            f"""<tr><td>{html.escape(c)}</td><td class="num">{_pct_html(st.median(d['chg']))}</td>
<td class="num">{d['up'] or '–'}</td><td class="num">{d['down'] or '–'}</td><td class="num">{len(d['chg'])}</td></tr>"""
            for c, d in sorted(cats.items(), key=lambda cd: -st.median(cd[1]["chg"])))
        out.append(f"""{heading("By category", "grid")}
<table class="trend"><thead><tr><th>Category</th><th class="num">Typical change, {short}</th><th class="num">Trending up</th>
<th class="num">Trending down</th><th class="num">Items</th></tr></thead><tbody>{crow}</tbody></table>""")
    else:
        out.append(f'{heading("By category", "grid")}<p class="muted">Not enough history for a {span} view yet.</p>')
    return "\n".join(out)


# ---------- investments tab --------------------------------------------------

_SIGNAL_ORDER = {"sell": 0, "buy": 1, "accumulate": 2, "hold": 3, "pricey": 4, "falling": 5, "unlisted": 6}


def _days_text(days):
    if days is None:
        return ""
    if days >= 1:
        return f"in {days:.0f} day{'s' if round(days) != 1 else ''}"
    if days > -1:
        return "today"
    return f"{-days:.0f} day{'s' if round(-days) != 1 else ''} ago"


def _range_bar(e):
    if e["low"] is None:
        return '<span class="muted small">no prices yet</span>'
    marker = "" if e["position"] is None else f'<span class="rmark" style="left:{e["position"]:.0f}%"></span>'
    pos = f'{e["position"]:.0f}%' if e["position"] is not None else "–"
    return (f'<div class="rbar" title="Where today\'s price sits between the cheapest and dearest daily average since tracking began">'
            f'{marker}</div><div class="rlab small muted"><span>{coins(e["low"])}</span><span>{pos}</span><span>{coins(e["high"])}</span></div>')


_ACTION = {"sell": "Sell", "buy": "Buy", "accumulate": "Buy slowly", "pricey": "Wait", "falling": "Wait", "hold": "Fair", "unlisted": "–"}


def _move_reason(e):
    """One short line on why the signal is what it is."""
    cat = e["catalyst"]
    sig = e["signal"]
    if sig == "sell":
        left = invest.SELL_DAYS_AFTER + cat["days"]
        base = (f'its usual price since {e["rebase"]:%d %b} (post-hotfix)' if e["vs_since"] is not None
                else f'the week before {html.escape(cat["name"])}')
        return f'{e["vs_before"]:+.0f}% vs. {base}; window closes in about {max(0, left):.0f} days'
    since = " since the hotfix" if e["rebase"] and e["rebase"] > e["computed_at"] - timedelta(days=invest.FAIR_DAYS) else ""
    rate = (f'{e["vs_fair"]:+.0f}% vs. its going rate{since} ({coins(e["fair"])})') if e["vs_fair"] is not None else ""
    span = "prices since the hotfix" if since else "the last two weeks"
    if sig == "falling":
        t = e["trend"]
        return "still falling steadily" + (f" ({t:+.0f}% over 7 days)" if t is not None else "") + "; cheap prices on falling items kept getting cheaper"
    if sig == "buy":
        return f'{rate}, cheaper than {100 - e["percentile"]:.0f}% of {span}, and not falling'
    if sig == "pricey":
        return f'{rate}, dearer than {e["percentile"]:.0f}% of {span}'
    if sig == "accumulate":
        return (rate + "; " if rate else "") + "buy a little at a time" + (f", {html.escape(cat['name'])} {_days_text(cat['days'])}" if cat else "")
    if sig == "hold":
        return (rate or "not enough history yet") + ": no bargain, no spike"
    return "not on the auction house yet"


def _moves_table(evals):
    rows = []
    for e in sorted(evals, key=lambda e: _SIGNAL_ORDER[e["signal"]]):
        mine = f' <span class="tag">you hold {e["bought_qty"]:,}</span>'.replace(",", " ") if e["bought_qty"] else ""
        if e["rebase"]:
            mine += f' <span class="tag hotfix" title="{html.escape(e["hotfix"])}">hotfix</span>'
        rows.append(f"""<tr class="mv {e['signal']}"><td><span class="pill {e['signal']}">{_ACTION[e['signal']]}</span></td>
<td><a href="#inv-{e['id']}" data-jump="inv-{e['id']}">{html.escape(e['name'])}</a>{mine}</td>
<td class="num">{coins(e['now']) if e['now'] is not None else '–'}</td><td class="num">{_pct_html(e['vs_fair'], '4 days')}</td>
<td class="small">{_move_reason(e)}</td></tr>""")
    return ('<table class="trend moves"><thead><tr><th>Do</th><th>Item</th><th class="num">Price now</th>'
            '<th class="num" title="vs. the typical daily price over the last two weeks">vs going rate</th><th>Why</th></tr></thead><tbody>' + "".join(rows) + "</tbody></table>")


def _strategy_html(plan):
    """The season plan: main points, dated phases (current one marked) and price limits checked live."""
    if not plan:
        return ""
    updated = f' <span class="muted small">written {plan["updated"]:%d %b %Y}, prices are live</span>' if plan["updated"] else ""
    out = ['<section id="season-plan">', heading(html.escape(plan["title"]), "chest", extra=updated)]
    if plan["points"]:
        out.append('<ul class="plan-points">' + "".join(f"<li>{html.escape(p)}</li>" for p in plan["points"]) + "</ul>")
    if plan["phases"]:
        out.append('<ol class="phases">' + "".join(
            f'<li class="{p["state"]}"><div class="small muted">from {"about " if p.get("approx") else ""}{p["start"]:%d %b}'
            f'{" · <b>you are here</b>" if p["state"] == "now" else ""}</div><b>{html.escape(p["name"])}</b>'
            f'<p class="small">{html.escape(p["do"])}</p></li>' for p in plan["phases"]) + "</ol>")
    if plan["limits"]:
        rows = "".join(
            f'<tr><td><a href="#inv-{x["id"]}" data-jump="inv-{x["id"]}">{html.escape(x["name"])}</a></td>'
            f'<td class="num">{coins(x["max"])}</td><td class="num">{coins(x["now"]) if x["now"] is not None else "–"}</td>'
            f'<td><span class="pill {x["state"]}">{x["text"]}</span></td><td class="small">{html.escape(x["why"])}</td></tr>'
            for x in plan["limits"])
        out.append('<div class="plan-wrap"><table class="trend plan"><thead><tr><th>Worth holding for spring</th><th class="num">Pay at most</th>'
                   f'<th class="num">Price now</th><th>Today</th><th>Why this price</th></tr></thead><tbody>{rows}</tbody></table></div>')
    return "\n".join(out + ["</section>"])


def _invest_tab(cfg, hist, tr, now, items_by_id):
    evals = invest.evaluate(cfg, hist, tr, now)
    cats = invest.catalysts(cfg, now)
    upcoming = [c for c in cats if c["days"] > -1]
    out = [heading("Investments", "chest", extra=' <span class="muted small">buy now, sell when demand arrives</span>'),
           f"""<details class="explain"><summary>How the signals work</summary><p class="small muted">A watchlist of items that should be worth more later in WoW: Forever's lifecycle. The reasons and dates are
written by hand; the numbers and the signal are recalculated from the
price history on every run. Each item is judged against its <b>going rate</b>: the typical daily price over the last {invest.FAIR_DAYS} days
(since the hotfix, for items a hotfix changed). So when prices move to a new level and stay there, that becomes the new normal instead of looking dear for ever.
<b>Buy zone</b> = at least {abs(invest.BUY_DISCOUNT)}% under the going rate, among the cheapest {invest.BUY_PERCENTILE}% of the last two weeks' prices, and not falling steadily.
<b>Falling, wait</b> = a steady fall over 7 or 30 days: a low price on a falling item is usually not the bottom.
<b>Pricey</b> = at least {invest.PRICEY_PREMIUM}% over the going rate and among the dearest {100 - invest.PRICEY_PERCENTILE}%.
<b>Sell window</b> = within {invest.SELL_DAYS_AFTER} days after the catalyst, at least {invest.SELL_GAIN}% over the week before it.
<b>Fair price</b> = none of these. Tested on this market's own history up to 27 December: Buy zone prices were a median {invest.BACKTEST_BUY:+.0f}% three days later and higher {invest.BACKTEST_BUY_UP}% of the time,
before the auction house's 5% cut. After herbs were doubled on 17 December the signal did badly on herbs and raid goods ({invest.BACKTEST_HERBS:+.0f}%) and better on everything else ({invest.BACKTEST_OTHER:+.0f}%).
Treat it as a hint, not a promise.</p></details>"""]

    buy = sum(1 for e in evals if e["signal"] == "buy")
    sell = sum(1 for e in evals if e["signal"] == "sell")
    held = [e for e in evals if e["value"] is not None]
    nxt = upcoming[0] if upcoming else None
    tiles = [
        _tile("Watching", f"{len(evals)}", f"{sum(1 for e in evals if e['now'] is not None)} listed right now"),
        _tile("Buy zone", f'<span class="up">{buy}</span>', "cheap vs. their going rate"),
        _tile("Sell window", f'<span class="down">{sell}</span>' if sell else "0", "spiked after their catalyst"),
        _tile("Next catalyst", html.escape(nxt["name"]) if nxt else "–", _days_text(nxt["days"]) if nxt else ""),
    ]
    if held:
        pnl = sum(e["pnl"] for e in held)
        tiles.append(_tile("Your positions", coins(sum(e["value"] for e in held)),
                           f'<span class="{"up" if pnl >= 0 else "down"}">{"+" if pnl >= 0 else "−"}{coins(abs(pnl))}</span> after the 5% cut'))
    out.append(f'<div class="tiles">{"".join(tiles)}</div>')
    if evals:
        out.append(heading("Today's moves", "up", extra=' <span class="muted small">what to do with each item, sells first. '
                           'Click a name for the full card.</span>'))
        out.append(_moves_table(evals))
    out.append(_strategy_html(invest.strategy(cfg, evals, hist, tr, now)))

    if cats:
        out.append(heading("Roadmap", "clock", extra=' <span class="muted small">dated events that move demand</span>'))
        li = []
        for c in cats:
            note = f'<div class="small muted">{html.escape(c["note"])}</div>' if c["note"] else ""
            li.append(f'<li class="{"past" if c["days"] <= -1 else ""}"><b>{c["date"]:%d %b %Y}</b> · {html.escape(c["name"])} '
                      f'<span class="muted small">{_days_text(c["days"])}</span>{note}</li>')
        out.append('<ol class="roadmap">' + "".join(li) + "</ol>")

    out.append(heading("Watchlist", "eye"))
    if not evals:
        out.append('<p class="muted">Nothing on the watchlist yet.</p>')
    cards = []
    for e in sorted(evals, key=lambda e: _SIGNAL_ORDER[e["signal"]]):
        inv = e["inv"]
        cat = e["catalyst"]
        horizon = inv.get("horizon", "")
        tags = "".join(f'<span class="tag">{html.escape(t)}</span>' for t in
                       ([{"short": "short hold", "long": "long hold"}.get(horizon, horizon)] if horizon else []) +
                       ([f"waits for: {cat['name']} ({_days_text(cat['days'])})"] if cat else []))
        if e["missing"]:
            tags += ' <span class="tag">no prices yet</span>'
        if e["rebase"]:
            tags += f' <span class="tag hotfix" title="Range and signal use prices since {e["rebase"]:%d %b %H:%M} UTC">priced since {e["rebase"]:%d %b} hotfix</span>'
        pos_html = ""
        if e["bought_qty"] and e["bought_at"]:
            pnl = (f' · now worth {coins(e["value"])} after the cut, <b class="{"up" if e["pnl"] >= 0 else "down"}">'
                   f'{e["pnl_pct"]:+.0f}%</b>') if e["value"] is not None else ""
            pos_html = f'<p class="small">You hold <b>{e["bought_qty"]:,}</b> bought at {coins(e["bought_at"])} each{pnl}</p>'
        stats = [
            ("Price now", coins(e["now"]) if e["now"] is not None else '<span class="muted">not listed</span>'),
            ("Listed", f'{e["qty_now"]:,}'.replace(",", " ") if e["qty_now"] is not None else "–"),
            ("Going rate", coins(e["fair"]) if e["fair"] is not None else "–"),
            ("vs going rate", _pct_html(e["vs_fair"], "4 days")),
            ("7-day trend", _pct_html(e["trend"], "4 days")),
            ("Supply, 7 d", _pct_html(e["supply"], "4 days")),
        ]
        more = "".join([
            f'<p><b>Why:</b> {html.escape(inv["thesis"])}</p>' if inv.get("thesis") else "",
            f'<p><b>Later in the lifecycle:</b> {html.escape(inv["later_use"])}</p>' if inv.get("later_use") else "",
            f'<p class="small muted"><b>Risk:</b> {html.escape(inv["risk"])}</p>' if inv.get("risk") else ""])
        more = f'<details class="imore"><summary>Why, later use and risk</summary>{more}</details>' if more else ""
        if e["hotfix"]:
            pos_html = f'<p class="small hotfix-note"><b>Hotfix:</b> {html.escape(e["hotfix"])}</p>' + pos_html
        cards.append(f"""<article class="inv {e['signal']}" id="inv-{e['id']}">
<header><div><a href="https://www.wowhead.com/forever/item={e['id']}" target="_blank" rel="noopener"><b>{html.escape(e['name'])}</b></a>
<div class="tags">{tags}</div></div><span class="pill {e['signal']}">{e['signal_text']}</span></header>
<div class="istats">{"".join(f'<div><div class="small muted">{k}</div><div>{v}</div></div>' for k, v in stats)}
<div class="irange"><div class="small muted">{"Range since the hotfix" if e["vs_since"] is not None else "Range since tracking began"}</div>{_range_bar(e)}</div>
<div class="ispark">{_daily_spark(e['daily']) if len(e['daily']) >= 2 else '<span class="muted small">chart after 2 days</span>'}</div></div>
{pos_html}{more}</article>""")
    out.append("".join(cards))

    avoid = cfg.get("avoid", [])
    if avoid:
        out.append(heading("Not a bet right now", "down", extra=' <span class="muted small">looked at, passed on</span>'))
        rows = []
        for a in avoid:
            it = items_by_id.get(a["id"])
            name = it["name"] if it else a.get("name", f"item {a['id']}")
            t = tr.get(a["id"], {})
            rows.append(f'<tr><td>{html.escape(name)}</td><td class="num">{coins(hist[a["id"]][-1][2]) if hist.get(a["id"]) else "–"}</td>'
                        f'<td class="num">{_pct_html(t.get("week"), "4 days")}</td><td>{html.escape(a.get("reason", ""))}</td></tr>')
        out.append('<table class="trend avoid"><thead><tr><th>Item</th><th class="num">Price now</th><th class="num">7-day trend</th>'
                   '<th>Why not</th></tr></thead><tbody>' + "".join(rows) + "</tbody></table>")
    return "\n".join(out)


# ---------- category tabs ----------------------------------------------------

def _slug(text):
    return "".join(ch if ch.isalnum() else "-" for ch in text.lower()).strip("-")


def _line_chart(series, now, fmt, label, w=460, h=190, L=48, B=24, T=12, R=10, baseline=None):
    """series = [(days_ago, value)] oldest first."""
    if len(series) < 2:
        return '<p class="muted small">Needs a couple of days of history.</p>'
    xs = [-k for k, _ in series]
    vs = [v for _, v in series]
    lo, hi = min(vs + ([baseline] if baseline is not None else [])), max(vs + ([baseline] if baseline is not None else []))
    pad = (hi - lo) * 0.08 or abs(hi) * 0.05 or 1
    lo, hi = lo - pad, hi + pad
    X = lambda x: L + (x - xs[0]) / ((xs[-1] - xs[0]) or 1) * (w - L - R)
    Y = lambda v: T + (1 - (v - lo) / ((hi - lo) or 1)) * (h - T - B)
    pts = " ".join(f"{X(x):.1f},{Y(v):.1f}" for x, v in zip(xs, vs))
    grid = "".join(f'<line x1="{L}" x2="{w - R}" y1="{Y(v):.1f}" y2="{Y(v):.1f}" class="grid"/>'
                   f'<text x="{L - 6}" y="{Y(v) + 4:.1f}" text-anchor="end" class="axis">{fmt(v)}</text>'
                   for v in (lo + (hi - lo) * f for f in (0.15, 0.5, 0.85)))
    base = (f'<line x1="{L}" x2="{w - R}" y1="{Y(baseline):.1f}" y2="{Y(baseline):.1f}" stroke="var(--muted)" stroke-dasharray="3 3"/>'
            if baseline is not None and lo < baseline < hi else "")
    day = lambda k: (now - timedelta(days=k)).strftime("%d %b")
    dots = "".join(f'<circle cx="{X(x):.1f}" cy="{Y(v):.1f}" r="2.5" fill="var(--accent)"><title>{day(-x)}: {fmt(v)}</title></circle>'
                   for x, v in zip(xs, vs))
    return (f'<svg class="chart" viewBox="0 0 {w} {h}" role="img" aria-label="{html.escape(label)}">{grid}{base}'
            f'<polyline points="{pts}" fill="none" stroke="var(--accent)" stroke-width="2"/>{dots}'
            f'<text x="{L}" y="{h - 6}" class="axis">{day(series[0][0])}</text>'
            f'<text x="{w - R}" y="{h - 6}" text-anchor="end" class="axis">{day(series[-1][0])}</text></svg>')


def _tile(label, value, sub=""):
    return f'<div class="tile"><div class="tile-label">{label}</div><div class="tile-value">{value}</div><div class="tile-sub">{sub}</div></div>'


def _category_tab(cat, items, hist, tr, now, cfg, table_html, never, bottom_html=""):
    sub = {i["id"]: hist[i["id"]] for i in items if hist.get(i["id"])}
    trs = {i["id"]: tr[i["id"]] for i in items if i["id"] in tr}
    weekly = [v["week"] for v in trs.values() if v["week"] is not None and not v["erratic"]]
    ups = [(iid, v) for iid, v in trs.items() if v["label"] and v["label"][0] == "up"]
    downs = [(iid, v) for iid, v in trs.items() if v["label"] and v["label"][0] == "down"]
    names = {i["id"]: i["name"] for i in items}
    import statistics as st

    supply = trends.supply_series(sub, now)
    listed_now = sum(rows[-1][3] for rows in sub.values() if rows[-1][0] == now)
    sup_chg = trends.fit([(-k, q) for k, q in supply[-7:]])[0] if len(supply) >= 4 else None
    movers = sorted((v for v in trs.values() if v["label"]), key=lambda v: -abs(v["label"][1]))
    top = next(((iid, v) for iid, v in trs.items() if movers and v is movers[0]), None)
    noisy = max(((iid, v) for iid, v in trs.items() if v["noise"] is not None), key=lambda kv: kv[1]["noise"], default=None)

    tiles = [
        _tile("Items tracked", f"{len(items)}", f"{len(sub)} with prices"),
        _tile("Typical 7-day change", _pct_html(st.median(weekly)) if weekly else '<span class="muted">–</span>',
              "median of steady items" if weekly else "needs 4 days of data"),
        _tile("Trending", f'<span class="up">▲ {len(ups)}</span> &nbsp; <span class="down">▼ {len(downs)}</span>', "rising · falling"),
        _tile("Units listed now", f"{listed_now:,}".replace(",", " "),
              (f"supply {_pct_html(sup_chg)} over 7 days" if sup_chg is not None else "supply trend needs 4 days")),
        _tile("Biggest mover", html.escape(names[top[0]]) if top else '<span class="muted">none yet</span>',
              (f'{"▲" if top[1]["label"][0] == "up" else "▼"} {top[1]["label"][1]:+.0f}% over {top[1]["label"][2]}' if top else "no steady trends")),
        _tile("Most erratic", html.escape(names[noisy[0]]) if noisy else "–",
              (f"jumps ~{noisy[1]['noise'] * 100:.0f}% between snapshots" if noisy else "")),
    ]
    out = [heading(html.escape(cat), category=cat), f'<div class="tiles">{"".join(tiles)}</div>']

    idx = trends.category_index(sub, now)
    out.append('<div class="two-col"><div>')
    out.append('<h3>Category price level</h3><p class="small muted">Median of each item\'s daily price vs. its own 30-day average (100 = normal).</p>')
    out.append(_line_chart(idx, now, lambda v: f"{v:.0f}", f"{cat} price index", baseline=100))
    out.append('</div><div>')
    out.append('<h3>Units listed</h3><p class="small muted">Daily average of all units on sale in this category.</p>')
    out.append(_line_chart(supply, now, lambda v: f"{v / 1000:.0f}k" if v >= 10000 else f"{v:.0f}", f"{cat} supply"))
    out.append('</div></div>')

    tod, covered = trends.time_of_day(cfg, sub, now)
    if tod is not None and covered >= 1:
        cheap, dear = trends.best_window(tod)
        out.append(f'<p class="tod">{ICON_CLOCK} Best time to buy {html.escape(cat.lower())}: <b class="up">{cheap[0]:02d}:00–{(cheap[0] + 3) % 24:02d}:00</b> '
                   f'({cheap[1] - 100:+.0f}%) · priciest <b class="down">{dear[0]:02d}:00–{(dear[0] + 3) % 24:02d}:00</b> ({dear[1] - 100:+.0f}%)</p>')
    out.append(table_html)
    if bottom_html:
        out.append(bottom_html)
    if never:
        out.append('<p class="small muted">Never seen on the auction house (no listings yet): '
                   + html.escape(", ".join(f"{i['name']} (id {i['id']})" for i in never)) + "</p>")
    return "\n".join(out)


def build(cfg, hist, latest_time, out_path):
    ah = cfg["auction_house"]
    names = {i["id"]: i["name"] for i in cfg["items"]}
    now = latest_time
    current, rows_html, never_seen, chart_data = {}, {}, [], {}
    tr = trends.compute(cfg, hist, now)
    items_by_id = {i["id"]: i for i in cfg["items"]}
    # whale watch and Pip's deals look at every commodity: untracked ones come from docs/h (hourly files)
    extra_hist = catalog.load_hourly(now)
    extra = catalog.extra_items(cfg, extra_hist.keys())
    cfg_all = dict(cfg, items=cfg["items"] + extra)
    whale_events = whales.detect(cfg_all, {**extra_hist, **hist}, now)
    whale_badges = whales.badges(cfg, whale_events, now)
    deal_list = mascot.deals(cfg, hist, now, tr, whale_events, extra, extra_hist)
    hidden_tabs = {_slug(c) for c in cfg.get("dashboard", {}).get("hide_tabs", [])}
    for d in deal_list:   # a deal in a category without a tab opens its item page instead
        if d.get("tab") in hidden_tabs:
            d["tab"] = None
    price_map = mascot.prices(cfg, hist, now)
    game_ver = adventure.write_asset(out_path.parent)

    # change columns: 24 h and 7 d always; 1 / 3 / 6 months only once the history is that long
    first_seen = min((rows[0][0] for rows in hist.values() if rows), default=now)
    span_days = (now - first_seen).total_seconds() / 86400
    horizons = [("24 h", "1 day", None), ("7 d", "7 days", 7), ("1 m", "1 month", 30), ("3 m", "3 months", 91), ("6 m", "6 months", 182)]
    shown = [i for i, (_, _, d) in enumerate(horizons) if d is None or d <= 7 or span_days >= d]
    n_cols = 5 + len(shown)
    for item in cfg["items"]:
        iid, rows = item["id"], hist.get(item["id"], [])
        if not rows:
            never_seen.append(item)
            continue
        last = rows[-1]
        listed_now = last[0] == now
        if listed_now:
            current[iid] = last[2]
        day_ago = _at_or_before(rows, now - timedelta(hours=24))
        week = [r for r in rows if r[0] >= now - timedelta(days=7)]
        avg7 = sum(r[2] for r in week) / len(week) if week else None
        daily = _bucket(rows, 24)
        changes = [_pct(last[2], day_ago[2]) if day_ago else None]
        for days in (7, 30, 91, 182):
            then = _daily_avg_at(daily, now - timedelta(days=days))
            changes.append(_pct(last[2], then) if then else None)
        chart_data[iid] = {
            "h": [[int(t.timestamp() // 3600), round(mn), round(mk)]
                  for t, mn, mk in _bucket([r for r in rows if r[0] >= now - timedelta(days=31)], 4)],
            "d": [[int(t.timestamp() // 3600), round(mn), round(mk)] for t, mn, mk in daily],
        }
        name = html.escape(item["name"])
        status = "" if listed_now else ' <span class="tag">not listed now</span>'
        lab = tr.get(iid, {}).get("label")
        if lab:
            arrow = "▲" if lab[0] == "up" else "▼"
            status += (f' <span class="badge {lab[0]}" title="Trending {lab[0]}: {lab[1]:+.0f}% over {lab[2]}, '
                       f'{_steadiness(lab[3])}">{arrow} {abs(lab[1]):.0f}%</span>')
        status += whale_badges.get(iid, "")
        change_cells = "".join(f'<td class="num">{_pct_html(changes[i], horizons[i][1])}</td>' for i in shown)
        rows_html.setdefault((item.get("category", "Other"), item.get("group")), []).append(f"""
<tr class="item" data-id="{iid}" tabindex="0" title="Click for the price chart">
  <td><a href="https://www.wowhead.com/forever/item={iid}" target="_blank" rel="noopener">{name}</a>{status}</td>
  <td class="num"><b>{coins(last[2])}</b><div class="small muted">min {coins(last[1])}</div></td>
  <td class="num">{last[3]:,}</td>
  <td class="num">{coins(avg7)}</td>
  {change_cells}
  <td class="spark-cell">{_sparkline(_bucket(week, 2))}</td>
</tr>
{_detail_row(iid, n_cols)}""")

    # crafting profit
    craft = []
    for r in cfg["recipe"]:
        cost, missing = 0, []
        for g in r["reagents"]:
            price = g.get("vendor_price") or current.get(g["id"])
            if price is None:
                missing.append(names.get(g["id"], str(g["id"])))
            else:
                cost += price * g["qty"]
        sell = current.get(r["makes"])
        if sell is None:
            missing.append(names.get(r["makes"], str(r["makes"])))
        if missing:
            craft.append((None, r, cost, None, missing))
            continue
        revenue = sell * r.get("makes_qty", 1) * (1 - AH_CUT)
        craft.append((revenue - cost, r, cost, revenue, []))
    craft.sort(key=lambda c: (c[0] is None, -(c[0] or 0)))
    craft_rows, tab_craft_rows = [], {}
    for profit, r, cost, revenue, missing in craft:
        target = tab_craft_rows.setdefault(r["tab"], []) if r.get("tab") else craft_rows
        if missing:
            target.append(f'<tr><td>{html.escape(r["name"])}</td><td colspan="6" class="muted">'
                              f'no current price for {html.escape(", ".join(missing))}</td></tr>')
            continue
        margin = profit / cost * 100 if cost else None
        ph = trends.recipe_profit_history(r, hist, now, ah_cut=AH_CUT)
        week_p = [p for k, p in ph if k < 7]
        avg_p = sum(week_p) / len(week_p) if week_p else None
        verdict = "Craft and sell" if profit > 0 else "Sell the materials"
        note = f'<div class="small muted">{html.escape(r["note"])}</div>' if r.get("note") else ""
        target.append(f"""<tr><td>{html.escape(r["name"])}<div class="small"><b class="{'up' if profit > 0 else 'down'}">{verdict}</b></div>{note}</td>
  <td class="num">{coins(cost)}</td><td class="num">{coins(revenue)}</td>
  <td class="num"><b class="{'up' if profit > 0 else 'down'}">{coins(profit)}</b></td>
  <td class="num">{_pct_html(margin)}</td>
  <td class="num">{coins(avg_p) if avg_p is not None else '<span class="muted small">collecting</span>'}</td>
  <td class="spark-cell">{_daily_spark([(k, p, 0) for k, p in ph]) if len(ph) >= 2 else '<span class="muted small">collecting…</span>'}</td></tr>""")

    featured = cfg.get("dashboard", {}).get("featured")
    main_craft = [c for c in craft if not c[1].get("tab") and c[0] is not None]
    craft_losing = bool(main_craft) and all(c[0] <= 0 for c in main_craft)
    craft_body = f"""<p class="small muted">Sale value is after the 5% auction house cut. "7-day avg profit" and the chart use each day's average prices.</p>
<table class="craft"><thead><tr><th>Recipe</th><th class="num">Materials cost</th><th class="num">Sells for</th><th class="num">Profit per craft</th><th class="num">Margin</th><th class="num">7-day avg profit</th><th>Profit, last 30 days</th></tr></thead>
<tbody>{"".join(craft_rows)}</tbody></table>"""
    if not craft_rows:
        craft_html = ""
    elif craft_losing:   # nothing to make money on: fold the table away, it opens by itself once a recipe turns a profit
        craft_html = (heading("Crafting profit", "hammer", extra=' <span class="muted small">none of your recipes make money right now</span>')
                      + f'<details class="explain craft-fold"><summary>Show all {len(main_craft)} recipes</summary>{craft_body}</details>')
    else:
        craft_html = heading("Crafting profit", "hammer") + craft_body
    craft_table = lambda rows: f"""<table class="craft"><thead><tr><th>Recipe</th><th class="num">Materials cost</th><th class="num">Sells for</th><th class="num">Profit per craft</th><th class="num">Margin</th><th class="num">7-day avg profit</th><th>Profit, last 30 days</th></tr></thead>
<tbody>{"".join(rows)}</tbody></table>"""
    table = lambda cat, group=None: f"""<table class="items"><thead><tr><th>Item</th><th class="num">Market value</th><th class="num">Listed</th><th class="num">7-day avg</th>
{"".join(f'<th class="num">{horizons[i][0]}</th>' for i in shown)}<th>Last 7 days</th></tr></thead>
<tbody>{"".join(rows_html.get((cat, group), []))}</tbody></table>"""

    def bottom(cat):
        groups = []
        for i in cfg["items"]:
            g = i.get("group")
            if i.get("category", "Other") == cat and g and g not in groups:
                groups.append(g)
        parts = []
        for g in groups:
            parts.append(heading(html.escape(g), category=cat))
            if rows_html.get((cat, g)):
                parts.append(table(cat, g))
        if tab_craft_rows.get(cat):
            parts.append(heading("Crafting cost" + (f" ({html.escape(', '.join(groups).lower())})" if groups else ""), "hammer"))
            parts.append('<p class="small muted">Materials bought at market value; sale value is after the 5% auction house cut. '
                         '"Craft and sell" means making it beats selling the raw materials.</p>')
            parts.append(craft_table(tab_craft_rows[cat]))
        return "\n".join(parts)

    # tab order: config [dashboard] tab_order first, then any other categories as they appear in config
    all_cats = []
    for it in cfg["items"]:
        c = it.get("category", "Other")
        if c not in all_cats:
            all_cats.append(c)
    wanted = cfg.get("dashboard", {}).get("tab_order", [])
    hidden = cfg.get("dashboard", {}).get("hide_tabs", [])
    cat_order = [c for c in wanted if c in all_cats] + [c for c in all_cats if c not in wanted]
    cat_order = [c for c in cat_order if c not in hidden]
    craft_pos = wanted.index("Crafting") if "Crafting" in wanted else 0
    reagent_ids = []
    for r in [r for r in cfg["recipe"] if not r.get("tab")]:
        for iid in [r["makes"]] + [g["id"] for g in r["reagents"] if not g.get("vendor_price")]:
            if iid not in reagent_ids and iid in items_by_id:
                reagent_ids.append(iid)
    if craft_rows:
        mat_rows = "".join(
            f"""<tr><td>{html.escape(items_by_id[i]['name'])}<div class="small muted">{html.escape(items_by_id[i].get('category', ''))}</div></td>
<td class="num">{coins(hist[i][-1][2]) if hist.get(i) else '–'}</td>
<td class="num">{_pct_html(tr[i]['week']) if i in tr and tr[i]['week'] is not None else '<span class="muted">–</span>'}</td>
<td>{'<span class="muted">erratic</span>' if i in tr and tr[i]['erratic'] else _steadiness(tr[i]['week_r2']) if i in tr else '–'}</td>
<td class="spark-cell">{_daily_spark(tr[i]['daily']) if i in tr else ''}</td></tr>""" for i in reagent_ids)
        craft_tab = (shopping.section_html(cfg, hist, now, heading) + craft_html + heading("Materials and products", "gem", extra=' <span class="muted small">everything the recipes use or make</span>')
                     + f"""<table class="trend"><thead><tr><th>Item</th><th class="num">Price now</th><th class="num">7-day trend</th><th>How steady</th><th>Last 30 days</th></tr></thead><tbody>{mat_rows}</tbody></table>""")
    labels_short = {"Ores and bars": "Ores", "Cloth and leather": "Cloth/Leather"}
    cat_tabs = [(_slug(c), labels_short.get(c, c),
                 _category_tab(c, [i for i in cfg["items"] if i.get("category", "Other") == c], hist, tr, now, cfg,
                               table(c), [i for i in never_seen if i.get("category", "Other") == c], bottom(c)))
                for c in cat_order]
    tabs = cat_tabs[:]
    if craft_rows:
        tabs.insert(min(craft_pos, len(tabs)), ("crafting", "Crafting", craft_tab))
    if cfg.get("investment"):
        inv_pos = wanted.index("Investments") if "Investments" in wanted else 1
        # place it after whatever precedes it in tab_order (Crafting may be missing)
        before = [t for t in wanted[:inv_pos]]
        at = max([i + 1 for i, t in enumerate(tabs) if t[1] in before or t[0] in [_slug(b) for b in before]], default=0)
        tabs.insert(at, ("investments", "Investments", _invest_tab(cfg, hist, tr, now, items_by_id)))
    if (cfg.get("tier05") or {}).get("quest"):
        t05 = tier05.build(cfg, hist, extra_hist, now, {int(k): v.get("n") for k, v in catalog.load_items().items() if v.get("n")})
        t05_label = cfg["tier05"].get("title", "Tier 0.5")
        tabs.append((_slug(t05_label), t05_label, tier05.tab_html(cfg, t05, heading, _tile, _line_chart, now)))
    # final order follows [dashboard] tab_order exactly; tabs not listed keep their place after the listed ones
    rank = {_slug(name): i for i, name in enumerate(wanted)}
    tabs = [t for _, t in sorted(enumerate(tabs), key=lambda it: (rank.get(it[1][0], len(wanted)), it[0]))]

    # 13s 37c easter egg: current sightings (toast) and all-time sightings (Hall of L33t)
    leet_now, leet_ever = [], []
    for it in cfg["items"]:
        for t, mn, mk, _ in hist.get(it["id"], []):
            if LEET in (mn, mk):
                leet_ever.append((t, it["name"], "market value" if mk == LEET else "cheapest listing"))
                if t == now:
                    leet_now.append(it["name"])
    leet_toast = "" if not leet_now else f"""<div class="leet-toast" role="status"><span class="sparks" aria-hidden="true">✦ ✧ ✦</span>
<b>L33T PRICE SPOTTED</b> {html.escape(", ".join(leet_now))} is at exactly {coins(LEET)} right now <span class="sparks" aria-hidden="true">✦ ✧ ✦</span></div>"""
    trends_html = _trends_tab(cfg, hist, now, tr, items_by_id, featured)
    trends_html += '<div id="whales"></div>' + whales.section_html(cfg, whale_events, heading)
    if leet_ever:
        leet_ever.sort(reverse=True)
        trends_html += (heading("Hall of L33t", "gem", extra=' <span class="muted small">every time a price hit exactly 13s 37c</span>')
                        + '<table class="trend"><thead><tr><th>When (UTC)</th><th>Item</th><th>Which price</th></tr></thead><tbody>'
                        + "".join(f"<tr><td>{t:%d %b %Y %H:%M}</td><td>{html.escape(n)}</td><td>{w}</td></tr>" for t, n, w in leet_ever[:50])
                        + "</tbody></table>")
    n_trending = sum(1 for v in tr.values() if v["label"])
    nav = [f'<a href="#{sl}" role="tab" data-tab="{sl}">{html.escape(lb)}</a>' for sl, lb, _ in tabs]
    trends_link = f'<a href="#trends" role="tab" data-tab="trends">Trends{f" <span class=count>{n_trending}</span>" if n_trending else ""}</a>'
    # Trends sits right after Investments (or at the end if there is no Investments tab)
    inv_at = next((i + 1 for i, (sl, _, _) in enumerate(tabs) if sl == "investments"), len(nav))
    nav.insert(inv_at, trends_link)
    nav_html = "".join(nav)
    sections_html = "".join(f'<section id="tab-{sl}" class="tab" hidden>{body}</section>' for sl, _, body in tabs)
    page = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
{favicon_links()}
<title>The Night Market · Forever AH {html.escape(ah['region'].upper())} Horde</title>
<style>
/* "night market" theme: one dark palette, gold accents */
:root {{ --bg:#10141b; --panel:#171d27; --fg:#efe6d2; --muted:#9a9384; --line:#29313e; --accent:#e2b048; --up:#86d39a; --down:#f2917a; --hover:#1f2733;
  --serif: "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif; }}
* {{ box-sizing:border-box; }}
body {{ margin:0; background:var(--bg); color:var(--fg); font:15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
  background-image: radial-gradient(1200px 400px at 50% -100px, #1c2536 0%, transparent 70%); }}
main {{ max-width:1000px; margin:0 auto; padding:0 20px 64px; }}
.hero {{ position:relative; margin:0 -20px; border-radius:0 0 18px 18px; overflow:hidden; border-bottom:1px solid #3a3222; }}
.banner {{ display:block; width:100%; height:200px; }}
.hero-text {{ position:absolute; left:28px; bottom:18px; right:28px; text-shadow:0 2px 8px #000; }}
h1 {{ font-family:var(--serif); font-size:34px; font-weight:700; margin:0; letter-spacing:.02em; color:#f6e6b4; font-variant:small-caps; }}
.hero .sub {{ color:#d8cfbb; }}
@media (max-width:640px) {{ .banner {{ height:150px; }} h1 {{ font-size:25px; }} .hero-text {{ left:18px; bottom:12px; }} .hero .sub {{ font-size:12px; }} }}
h2 {{ font-family:var(--serif); font-size:20px; font-weight:700; margin:40px 0 12px; color:#f1dfae; display:flex; align-items:center; gap:10px; letter-spacing:.01em; }}
h2 .icon {{ color:var(--accent); flex:none; width:26px; height:26px; padding:4px; border:1px solid #4a3f28; border-radius:50%; background:#1c1a14; box-sizing:content-box; }}
h2 .muted {{ font-family:system-ui, sans-serif; font-weight:400; font-size:13px; }}
table {{ background:var(--panel); border:1px solid var(--line); border-radius:12px; border-collapse:separate; border-spacing:0; overflow:hidden; }}
tr:last-child > td {{ border-bottom:none; }}
thead th {{ background:#1b222d; }}
.money {{ white-space:nowrap; }}
.coin {{ display:inline-block; width:.72em; height:.72em; border-radius:50%; margin:0 .28em 0 .12em; vertical-align:-.04em; box-shadow:inset 0 -1px 0 rgba(0,0,0,.35); }}
.money.leet {{ padding:1px 6px; border-radius:6px; background:linear-gradient(90deg,#3b2a0c,#6a4b12,#3b2a0c); background-size:200% 100%;
  box-shadow:0 0 10px #e2b04888; color:#fff3c4; }}
.leet-toast {{ margin:18px 0 0; padding:12px 16px; border:1px solid var(--accent); border-radius:12px; background:#231d10;
  font-family:var(--serif); font-size:17px; text-align:center; box-shadow:0 0 24px #e2b04855; }}
.leet-toast b {{ color:#ffe08a; letter-spacing:.08em; margin-right:6px; }}
.sparks {{ color:var(--accent); display:inline-block; margin:0 8px; }}
@media (prefers-reduced-motion: no-preference) {{
  .money.leet {{ animation:shimmer 2.2s linear infinite; }}
  .leet-toast {{ animation:pop .6s cubic-bezier(.2,1.6,.4,1) both; }}
  .sparks {{ animation:twinkle 1.4s ease-in-out infinite; }}
}}
@keyframes shimmer {{ to {{ background-position:-200% 0; }} }}
@keyframes pop {{ from {{ transform:scale(.6); opacity:0; }} to {{ transform:scale(1); opacity:1; }} }}
@keyframes twinkle {{ 50% {{ opacity:.25; transform:scale(.8) rotate(20deg); }} }}
.coin.gold {{ background:radial-gradient(circle at 35% 30%, #fff3b8, #e2b048 55%, #9c6d16); }}
.coin.silver {{ background:radial-gradient(circle at 35% 30%, #ffffff, #c2c8d2 55%, #7d8592); }}
.coin.copper {{ background:radial-gradient(circle at 35% 30%, #ffd1a8, #c27a45 55%, #7c4422); }}
.sub {{ color:var(--muted); margin:6px 0 0; font-size:14px; }}
table {{ width:100%; border-collapse:collapse; font-size:14px; }}
th, td {{ padding:8px 8px; border-bottom:1px solid var(--line); text-align:left; vertical-align:middle; }}
th {{ font-size:12px; font-weight:600; color:var(--muted); }}
.num {{ text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }}
tr.item {{ cursor:pointer; }} tr.item:hover, tr.item:focus {{ background:var(--hover); outline:none; }}
tr.detail td {{ background:var(--hover); padding:12px 16px; }}
a {{ color:inherit; text-decoration-color:var(--line); }} a:hover {{ text-decoration-color:var(--accent); }}
.muted {{ color:var(--muted); }} .small {{ font-size:12px; }}
.up {{ color:var(--up); }} .down {{ color:var(--down); }}
.tabbar {{ position:relative; margin:22px 0 6px; }}
.tabs {{ display:flex; gap:0; border-bottom:1px solid var(--line); font-family:var(--serif); font-size:16px;
  overflow-x:auto; scrollbar-width:none; white-space:nowrap; scroll-behavior:smooth; overscroll-behavior-x:contain; }}
.tabbar.fl .tabs {{ -webkit-mask-image:linear-gradient(90deg, transparent 0, #000 44px); mask-image:linear-gradient(90deg, transparent 0, #000 44px); }}
.tabbar.fr .tabs {{ -webkit-mask-image:linear-gradient(90deg, #000 calc(100% - 44px), transparent); mask-image:linear-gradient(90deg, #000 calc(100% - 44px), transparent); }}
.tabbar.fl.fr .tabs {{ -webkit-mask-image:linear-gradient(90deg, transparent 0, #000 44px, #000 calc(100% - 44px), transparent); mask-image:linear-gradient(90deg, transparent 0, #000 44px, #000 calc(100% - 44px), transparent); }}
.tabscroll {{ position:absolute; top:50%; transform:translateY(-50%); z-index:1; display:none; width:28px; height:28px; border-radius:50%;
  border:1px solid #6a5426; background:#1c1a14; color:#ffe08a; font:700 18px/1 var(--serif); cursor:pointer; padding:0; }}
.tabscroll:hover {{ border-color:var(--accent); box-shadow:0 0 10px #e2b04855; }}
.tabscroll.l {{ left:-6px; }} .tabscroll.r {{ right:-6px; }}
.tabbar.fl .tabscroll.l, .tabbar.fr .tabscroll.r {{ display:block; }}
@media (hover:none) {{ .tabscroll {{ display:none !important; }} }}
.tabs::-webkit-scrollbar {{ display:none; }}
.tiles {{ display:grid; grid-template-columns:repeat(auto-fill, minmax(150px, 1fr)); gap:10px; margin:4px 0 20px; }}
.tile {{ background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:12px 14px; }}
.tile-label {{ font-size:12px; color:var(--muted); }}
.tile-value {{ font-family:var(--serif); font-size:19px; font-weight:700; color:#f6e6b4; margin:2px 0; line-height:1.25; }}
.tile-sub {{ font-size:12px; color:var(--muted); }}
.two-col {{ display:grid; grid-template-columns:1fr 1fr; gap:20px; }}
@media (max-width:760px) {{ .two-col {{ grid-template-columns:1fr; }} }}
h3 {{ font-family:var(--serif); font-size:16px; margin:8px 0 0; color:#f1dfae; }}
.tod {{ display:flex; align-items:center; gap:8px; flex-wrap:wrap; background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:10px 14px; margin:16px 0; }}
.tod .icon {{ color:var(--accent); width:20px; height:20px; }}
@media (max-width:640px) {{ .craft th:nth-child(n+6), .craft td:nth-child(n+6) {{ display:none; }} }}
.tabs a {{ padding:8px 11px; text-decoration:none; color:var(--muted); border-bottom:2px solid transparent; margin-bottom:-1px; }}
.tabs a.on {{ color:var(--fg); border-bottom-color:var(--accent); font-weight:600; }}
.tabs .count {{ font-size:11px; background:var(--accent); color:var(--bg); border-radius:9px; padding:1px 6px; margin-left:4px; }}
.badge {{ font-size:11px; font-weight:600; border-radius:4px; padding:0 5px; margin-left:6px; white-space:nowrap; }}
.badge.up {{ color:var(--up); border:1px solid var(--up); }} .badge.down {{ color:var(--down); border:1px solid var(--down); }}
code {{ font-size:12px; }}
.inv {{ background:var(--panel); border:1px solid var(--line); border-left:3px solid var(--line); border-radius:12px; padding:12px 16px; margin:0 0 12px; }}
.inv.buy {{ border-left-color:var(--up); }} .inv.sell {{ border-left-color:var(--accent); }} .inv.pricey, .inv.falling {{ border-left-color:var(--down); }}
.inv header {{ display:flex; justify-content:space-between; align-items:flex-start; gap:10px; }}
.inv p {{ margin:8px 0 0; font-size:14px; }}
.inv .tags .tag {{ margin:4px 6px 0 0; display:inline-block; }}
.pill {{ font-size:12px; font-weight:600; border-radius:999px; padding:2px 10px; white-space:nowrap; border:1px solid var(--line); color:var(--muted); }}
.pill.buy {{ color:var(--bg); background:var(--up); border-color:var(--up); }}
.pill.sell {{ color:var(--bg); background:var(--accent); border-color:var(--accent); }}
.pill.pricey, .pill.falling {{ color:var(--down); border-color:var(--down); }}
.pill.accumulate {{ color:var(--up); border-color:var(--up); }}
.istats {{ display:flex; flex-wrap:wrap; gap:10px 22px; margin-top:10px; align-items:flex-end; font-variant-numeric:tabular-nums; }}
.irange {{ min-width:190px; flex:1; }} .ispark {{ margin-left:auto; }}
.rbar {{ position:relative; height:6px; border-radius:3px; margin:6px 0 2px; background:linear-gradient(90deg, var(--up), #6b6450 50%, var(--down)); opacity:.85; }}
.rmark {{ position:absolute; top:-4px; width:4px; height:14px; margin-left:-2px; border-radius:2px; background:var(--fg); box-shadow:0 0 0 2px var(--panel); }}
.rlab {{ display:flex; justify-content:space-between; gap:6px; }}
.plan-points {{ margin:0 0 14px; padding-left:20px; max-width:75ch; }} .plan-points li {{ margin:4px 0; }}
.phases {{ list-style:none; margin:0 0 16px; padding:0; display:grid; gap:10px; grid-template-columns:repeat(auto-fit, minmax(165px, 1fr)); }}
.phases li {{ border:1px solid #4a3f28; border-radius:8px; padding:10px 12px; }} .phases li p {{ margin:4px 0 0; }}
.phases li.now {{ border-color:var(--accent); }} .phases li.now .muted b {{ color:var(--accent); }} .phases li.past {{ opacity:.55; }}
.plan-wrap {{ overflow-x:auto; }} .plan td, .plan th {{ display:table-cell !important; }} .plan .pill {{ white-space:nowrap; }}
@media (max-width:640px) {{ .plan {{ min-width:640px; }} }}
.roadmap {{ list-style:none; padding:0; margin:0; border-left:2px solid #4a3f28; }}
.roadmap li {{ padding:4px 0 10px 16px; position:relative; }}
.roadmap li::before {{ content:""; position:absolute; left:-6px; top:10px; width:10px; height:10px; border-radius:50%; background:var(--accent); }}
.roadmap li.past {{ opacity:.55; }} .roadmap li.past::before {{ background:var(--muted); }}
@media (max-width:640px) {{ .ispark {{ display:none; }} .avoid th:nth-child(3), .avoid td:nth-child(3) {{ display:table-cell; }} }}
@media (max-width:640px) {{ .trend th:nth-child(3), .trend td:nth-child(3), .trend th:nth-child(4), .trend td:nth-child(4) {{ display:none; }} }}
button.showall {{ margin:8px 0 0; font:inherit; font-size:13px; padding:4px 14px; border-radius:8px; border:1px solid var(--line); background:var(--panel); color:var(--accent); cursor:pointer; }}
button.showall:hover {{ border-color:var(--accent); }}
.moves td {{ vertical-align:middle; }} .moves .pill {{ white-space:nowrap; }} .moves a {{ color:var(--fg); text-decoration:none; font-weight:600; }}
.moves a:hover {{ color:var(--accent); }} .moves tr.mv.hold td, .moves tr.mv.unlisted td {{ opacity:.75; }}
.tag.hotfix {{ color:#ffb38a; border-color:#7a4a2e; }} .hotfix-note {{ color:#ffcfb0; }}
details.imore {{ margin-top:8px; }} details.imore > summary {{ cursor:pointer; font-size:13px; color:var(--accent); }}
details.explain > summary {{ cursor:pointer; color:var(--muted); font-size:13px; margin:2px 0 8px; }} details.explain > summary:hover {{ color:var(--fg); }}
.inv.flash {{ animation:invflash 1.6s ease-out; }} @keyframes invflash {{ 0%,40% {{ box-shadow:0 0 0 2px var(--accent); }} 100% {{ box-shadow:none; }} }}
.tag {{ font-size:11px; color:var(--muted); border:1px solid var(--line); border-radius:4px; padding:0 5px; margin-left:6px; }}
.chart {{ width:100%; height:auto; }} .grid {{ stroke:var(--line); }} .axis {{ fill:var(--muted); font-size:11px; }}
.key {{ display:inline-block; width:18px; vertical-align:middle; border-top:2px solid var(--accent); }}
.key.dashed {{ border-top:1px dashed var(--muted); }}
.ranges {{ display:flex; gap:6px; margin-bottom:8px; }}
.ranges button {{ font:inherit; font-size:12px; padding:3px 10px; border:1px solid var(--line); border-radius:6px; background:transparent; color:var(--muted); cursor:pointer; }}
.ranges button.on {{ color:var(--fg); border-color:var(--accent); background:#2a2416; }}
.winbar {{ display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin:20px 0 4px; }}
.winbar .muted {{ margin-right:4px; }}
.winbar button {{ font:inherit; font-size:13px; padding:4px 12px; border:1px solid var(--line); border-radius:6px; background:transparent; color:var(--muted); cursor:pointer; }}
.winbar button.on {{ color:var(--fg); border-color:var(--accent); background:#2a2416; font-weight:600; }}
.items th:nth-child(n+5):nth-child(-n+9) {{ width:52px; }}
@media (max-width:900px) {{ .items th:nth-child(4), .items td:nth-child(4), .spark-cell, .items th:last-child, .trend:has(td.spark-cell) th:last-child {{ display:none; }} }}
@media (max-width:640px) {{ .craft th:nth-child(5), .craft td:nth-child(5) {{ display:none; }} }}
@media (max-width:640px) {{ .items th:nth-child(3), .items td:nth-child(3), .items th:nth-child(8), .items td:nth-child(8), .items th:nth-child(9), .items td:nth-child(9) {{ display:none; }} }}
{intro.CSS}
{whales.CSS}
{mascot.CSS}
{adventure.CSS}
{shopping.CSS}
{tier05.CSS}
{itempage.CSS}
</style></head><body><main>
<header class="hero">{BANNER}{intro.button_html(cfg)}<div class="hero-text"><h1>The Night Market</h1>
<p class="sub">Forever Auction House · {html.escape(ah['region'].upper())} · ruleset {ah['ruleset']} · Horde (house {ah['house_id']}) · snapshot <time data-utc="{now.isoformat()}">{now.strftime('%d %b %Y %H:%M')} UTC</time></p>{adventure.button_html()}</div></header>
{leet_toast}
{whales.alert_html(cfg, whale_events, now)}
{itempage.search_html()}
<div class="tabbar"><button type="button" class="tabscroll l" aria-label="Scroll tabs left" tabindex="-1">‹</button>
<nav class="tabs" role="tablist">{nav_html}</nav>
<button type="button" class="tabscroll r" aria-label="Scroll tabs right" tabindex="-1">›</button></div>
<p class="small muted legend">Market value = average price of the cheapest 15% of units listed. ▲/▼ = trending. 24 h compares with the snapshot a day ago; 7 d and longer compare with that day's average price (1 m, 3 m and 6 m columns appear once there's that much history). "–" means not enough history yet. Click any item row for its chart.</p>
{sections_html}
<section id="tab-trends" class="tab" hidden>
{trends_html}
</section>
<p class="small muted" style="margin-top:40px">Data: Blizzard Battle.net API (undocumented WoW: Forever endpoints), checked every 20 minutes by GitHub Actions. Item names link to Wowhead's WoW: Forever database.</p>
</main>
{intro.overlay_html(cfg)}
{mascot.html_block(cfg, deal_list, price_map)}
{itempage.panel_html(json.dumps(itempage.data(cfg, hist, now, tr, whale_events, invest.evaluate(cfg, hist, tr, now), deal_list, catalog.icons(cfg, itempage._info())), separators=(",", ":")).replace("</", "<\\/"))}
<script>
const HIST = {json.dumps(chart_data, separators=(",", ":"))};
const gold = c => {{ c = Math.round(c); const g = Math.floor(c / 10000), s = Math.floor(c / 100) % 100, k = c % 100;
  if (g >= 100) return g.toLocaleString('nb-NO') + 'g'; if (g) return s ? g + 'g ' + s + 's' : g + 'g';
  if (s) return k ? s + 's ' + k + 'c' : s + 's'; return k + 'c'; }};
function draw(box, range) {{
  const data = HIST[box.dataset.id], res = box.parentNode.querySelector('.res');
  const src = range && range <= 30 ? data.h : data.d, cut = range ? (src.at(-1)[0] - range * 24) : -Infinity;
  const pts = src.filter(p => p[0] >= cut);
  res.textContent = '· ' + (src === data.h ? '4-hour' : 'daily') + ' averages';
  if (pts.length < 2) {{ box.innerHTML = '<p class="muted">Not enough history for this range yet.</p>'; return; }}
  const W = 720, H = 220, L = 78, B = 26, T = 14, R = 12;
  const vals = pts.flatMap(p => [p[1], p[2]]); let lo = Math.min(...vals) * 0.95, hi = Math.max(...vals) * 1.05;
  const t0 = pts[0][0], t1 = pts.at(-1)[0], X = t => L + (t - t0) / ((t1 - t0) || 1) * (W - L - R), Y = v => T + (1 - (v - lo) / ((hi - lo) || 1)) * (H - T - B);
  const line = i => pts.map(p => X(p[0]).toFixed(1) + ',' + Y(p[i]).toFixed(1)).join(' ');
  const fmt = h => new Date(h * 3600e3).toLocaleDateString([], {{ day: 'numeric', month: 'short' }});
  let grid = '';
  for (const f of [0.1, 0.5, 0.9]) {{ const v = lo + (hi - lo) * f; grid += `<line x1="${{L}}" x2="${{W - R}}" y1="${{Y(v).toFixed(1)}}" y2="${{Y(v).toFixed(1)}}" class="grid"/><text x="${{L - 8}}" y="${{(Y(v) + 4).toFixed(1)}}" text-anchor="end" class="axis">${{gold(v)}}</text>`; }}
  box.innerHTML = `<svg class="chart" viewBox="0 0 ${{W}} ${{H}}" role="img" aria-label="Price history">${{grid}}
<polyline points="${{line(1)}}" fill="none" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 3"/>
<polyline points="${{line(2)}}" fill="none" stroke="var(--accent)" stroke-width="2"/>
<text x="${{L}}" y="${{H - 6}}" class="axis">${{fmt(t0)}}</text><text x="${{W - R}}" y="${{H - 6}}" text-anchor="end" class="axis">${{fmt(t1)}}</text></svg>`;
}}
document.querySelectorAll('tr.detail').forEach(d => {{
  d.querySelectorAll('.ranges button').forEach(b => b.addEventListener('click', () => {{
    d.querySelectorAll('.ranges button').forEach(x => x.classList.toggle('on', x === b));
    draw(d.querySelector('.chartbox'), Number(b.dataset.r));
  }}));
}});
document.querySelectorAll('tr.item').forEach(r => {{
  const toggle = e => {{ if (e.target.closest('a')) return; const d = r.nextElementSibling; if (!d || !d.classList.contains('detail')) return; d.hidden = !d.hidden;
    if (!d.hidden && !d.querySelector('svg')) draw(d.querySelector('.chartbox'), Number(d.querySelector('.ranges .on').dataset.r)); }};
  r.addEventListener('click', toggle);
  r.addEventListener('keydown', e => {{ if (e.key === 'Enter' || e.key === ' ') {{ e.preventDefault(); toggle(e); }} }});
}});
(() => {{   // Trends tab: 1 / 7 / 14 / 30-day window, remembered per browser
  const btns = [...document.querySelectorAll('.winbar button')];
  const pick = w => {{ if (!btns.some(b => b.dataset.win === w)) return;
    btns.forEach(b => b.classList.toggle('on', b.dataset.win === w));
    document.querySelectorAll('.win, .win-note').forEach(x => x.hidden = x.dataset.win !== w);
    try {{ localStorage.setItem('foreverah-trend-window', w); }} catch (e) {{}} }};
  btns.forEach(b => b.addEventListener('click', () => pick(b.dataset.win)));
  let saved = null; try {{ saved = localStorage.getItem('foreverah-trend-window'); }} catch (e) {{}}
  if (saved) pick(saved);
}})();
function showTab() {{
  const tabs = [...document.querySelectorAll('section.tab')];
  const raw = location.hash.slice(1);
  if (raw.startsWith('item-') && window.__tab) return;          // an item page opens on top of the current tab
  const want = raw.startsWith('item-') ? '' : raw;
  const name = tabs.some(t => t.id === 'tab-' + want) ? want : tabs[0].id.slice(4);
  window.__tab = name;
  tabs.forEach(t => t.hidden = t.id !== 'tab-' + name);
  document.querySelectorAll('.tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === name));
  const on = document.querySelector('.tabs a.on'), bar = document.querySelector('.tabs');
  if (on && bar) {{ const l = on.offsetLeft - bar.offsetLeft, r = l + on.offsetWidth;
    if (l < bar.scrollLeft + 30 || r > bar.scrollLeft + bar.clientWidth - 30) bar.scrollLeft = l - (bar.clientWidth - on.offsetWidth) / 2; }}
  document.querySelector('.legend').hidden = name === 'trends';
}}
window.addEventListener('hashchange', showTab);
document.querySelectorAll('button.showall').forEach(b => b.addEventListener('click', () => {{
  const more = b.previousElementSibling.querySelector('tbody.more'); if (!more) return;
  more.hidden = !more.hidden; b.textContent = more.hidden ? 'Show all ' + b.dataset.total : 'Show top ' + b.dataset.top;
}}));
document.addEventListener('click', e => {{   // "Today's moves": jump to the card without changing tab
  const a = e.target.closest('[data-jump]'); if (!a) return;
  const el = document.getElementById(a.dataset.jump); if (!el) return;
  e.preventDefault(); el.scrollIntoView({{ behavior: 'smooth', block: 'start' }});
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  const d = el.querySelector('details.imore'); if (d) d.open = true;
}});
(() => {{   // tab bar: fade + arrows when it overflows, mouse wheel scrolls it sideways
  const wrap = document.querySelector('.tabbar'), bar = wrap.querySelector('.tabs');
  const edges = () => {{ wrap.classList.toggle('fl', bar.scrollLeft > 2);
    wrap.classList.toggle('fr', bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 2); }};
  bar.addEventListener('scroll', edges, {{ passive: true }}); window.addEventListener('resize', edges);
  bar.addEventListener('wheel', e => {{ if (bar.scrollWidth > bar.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {{
    e.preventDefault(); bar.scrollLeft += e.deltaY; }} }}, {{ passive: false }});
  wrap.querySelector('.l').addEventListener('click', () => bar.scrollBy({{ left: -bar.clientWidth * .7 }}));
  wrap.querySelector('.r').addEventListener('click', () => bar.scrollBy({{ left: bar.clientWidth * .7 }}));
  showTab(); edges();
}})();
document.querySelectorAll('time[data-utc]').forEach(t => {{
  const d = new Date(t.dataset.utc);
  t.textContent = t.dataset.fmt === 'time' ? d.toLocaleTimeString([], {{ hour:'2-digit', minute:'2-digit' }})
    : d.toLocaleString([], {{ day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' }});
}});
</script>
<script>{intro.JS}</script>
<script>{whales.JS}</script>
<script>{mascot.JS}</script>
<script>{adventure.js(cfg, price_map, game_ver)}</script>
<script>{itempage.JS}</script>
</body></html>"""
    out_path.write_text(page, encoding="utf-8")
    (out_path.parent / "latest.json").write_text(json.dumps(
        {"time_utc": now.isoformat(), "house": ah["house_id"],
         "market": {names.get(k, str(k)): v for k, v in current.items()}}, indent=1) + "\n")
    return out_path
