"""Shopping lists: things you plan to buy, priced live (Crafting tab).

Each [[shopping]] block in config.toml is one list:

  [[shopping]]
  name = "Blacksmithing 237 → 300"
  note = "free text shown under the heading"
  items = [ { id = 10620, qty = 1070, have = 0, step = "245–300: Imperial Plate Bracers, Radiant" }, ... ]

`have` is how many you already own (edit it as you buy); the list prices what's left.
Every id must also be in [materials]. For each item the page shows today's market value,
the 7-day median, a buy flag and the cost of what's left, plus totals for the list.
"""
import html
import statistics as st
from datetime import timedelta

from .stats import coins

GOOD = 0.97      # at or below 97% of the 7-day median: a good time to buy
DEAR = 1.10      # 10%+ over the 7-day median: wait
BIG_SHARE = 0.3  # warn when what's left is more than this share of what's listed


def _n(x):
    return f"{x:,}".replace(",", " ")


def _row(it, rows, now, names):
    iid, qty = it["id"], int(it["qty"])
    have = int(it.get("have", 0))
    left = max(0, qty - have)
    name = names.get(iid, f"item {iid}")
    step = html.escape(it.get("step", ""))
    price = median = listed = None
    if rows and rows[-1][0] == now:
        price, listed = rows[-1][2], rows[-1][3]
    week = [r[2] for r in rows if r[0] > now - timedelta(days=7)] if rows else []
    if len(week) >= 12:
        median = st.median(week)
    if left == 0:
        flag = '<span class="sflag done">done</span>'
    elif price is None:
        flag = '<span class="sflag none">not listed</span>'
    elif median and price <= GOOD * median:
        flag = f'<span class="sflag good">buy now, {(1 - price / median) * 100:.0f}% under usual</span>'
    elif median and price >= DEAR * median:
        flag = f'<span class="sflag dear">wait, {(price / median - 1) * 100:.0f}% over usual</span>'
    else:
        flag = '<span class="sflag ok">normal price</span>'
    warn = ""
    if left and listed and left > BIG_SHARE * listed:
        warn = (f'<div class="small muted">{_n(left)} is {left / listed:.0%} of the {_n(listed)} listed: '
                'buy in batches or you\'ll push the price up</div>')
    cost = left * price if price is not None else None
    cost_med = left * median if median is not None else None
    have_txt = f'{_n(have)} / {_n(qty)}' if have else _n(qty)
    html_row = f"""<tr><td><a href="https://www.wowhead.com/forever/item={iid}" target="_blank" rel="noopener">{html.escape(name)}</a>
<div class="small muted">{step}</div>{warn}</td><td class="num">{have_txt}</td><td class="num">{coins(price) if price is not None else '–'}</td>
<td class="num">{coins(median) if median is not None else '–'}</td><td>{flag}</td>
<td class="num">{coins(cost) if cost is not None else '–'}</td></tr>"""
    return html_row, cost, cost_med, left


def section_html(cfg, hist, now, heading):
    lists = cfg.get("shopping", [])
    if not lists:
        return ""
    names = {i["id"]: i["name"] for i in cfg["items"]}
    out = [heading("Shopping lists", "chest", extra=' <span class="muted small">what you plan to buy, priced live</span>'),
           '<details class="explain"><summary>How to read this</summary><p class="small muted">Price now = market value '
           '(average of the cheapest 15% of units listed); buying hundreds eats into dearer listings, so big orders cost a bit '
           f'more. <b>Buy now</b> = at least {(1 - GOOD) * 100:.0f}% under the 7-day median; <b>wait</b> = {(DEAR - 1) * 100:.0f}%+ over it. '
           'Edit the lists under <code>[[shopping]]</code> in config.toml; set <code>have</code> as you buy and the list prices '
           'only what\'s left.</p></details>']
    for sl in lists:
        rows, total, total_med, missing, left_items = [], 0, 0, False, 0
        for it in sl.get("items", []):
            r, cost, cost_med, left = _row(it, hist.get(it["id"], []), now, names)
            rows.append(r)
            left_items += 1 if left else 0
            if left:
                if cost is None:
                    missing = True
                else:
                    total += cost
                total_med += cost_med if cost_med is not None else (cost or 0)
        diff = total - total_med
        cmp = ""
        if total_med:
            word = "cheaper" if diff < 0 else "dearer"
            cmp = (f' · <span class="{"up" if diff < 0 else "down"}">{coins(abs(diff))} {word}</span> than at '
                   'this week\'s usual prices')
        note = f'<p class="small muted">{html.escape(sl["note"])}</p>' if sl.get("note") else ""
        out.append(f"""<div class="shop"><h3>{html.escape(sl.get('name', 'Shopping list'))}</h3>{note}
<table class="trend shopping"><thead><tr><th>Item</th><th class="num">Needed</th><th class="num">Price now</th>
<th class="num">7-day median</th><th>Now?</th><th class="num">Cost of what's left</th></tr></thead><tbody>{''.join(rows)}</tbody>
<tfoot><tr><td colspan="5"><b>Total at today's prices</b>{' (some items not listed)' if missing else ''}{cmp}</td>
<td class="num"><b>{coins(total)}</b></td></tr></tfoot></table></div>""")
    return "\n".join(out)


CSS = """
.shop { margin:0 0 22px; } .shop h3 { font-family:var(--serif); font-weight:600; margin:14px 0 2px; font-size:18px; color:#f3dfa6; }
.shopping tfoot td { border-top:1px solid var(--line); padding-top:10px; }
.shopping a { color:var(--fg); text-decoration:none; font-weight:600; } .shopping a:hover { color:var(--accent); }
.sflag { font-size:12px; white-space:nowrap; border-radius:999px; padding:1px 9px; border:1px solid var(--line); color:var(--muted); }
.sflag.good { color:var(--bg); background:var(--up); border-color:var(--up); font-weight:600; }
.sflag.dear { color:var(--down); border-color:var(--down); }
.sflag.done { color:var(--up); border-color:var(--up); }
"""
