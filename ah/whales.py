"""Whale watch: spots the footprints of big players in the hourly price history.

The API gives no seller names, so a "whale" is a pattern, not a person:

  buyout   the cheap listings vanish (supply far below normal) AND the floor jumps
           AND the higher floor holds afterwards: someone bought the cheap stock
           and relisted it higher ("buyout and reset").
  dump     listings suddenly jump far above normal AND the floor drops, and stays
           down: someone unloaded a stockpile.

Supply is first corrected for the market-wide day/night cycle (every item has
fewer listings at 07-09 UTC than at 21-23 UTC), so ordinary overnight expiry
doesn't count. Moves worth less than `min_gold` are ignored: a cook buying the
last stack of a cheap fish is not a whale. Two or more items hit within the same
hour are marked as linked ("coordinated" from three items).

Thresholds live under [whales] in config.toml.

Like intro.py, the CSS and JS here are plain strings (no doubled braces);
site.py drops them into the page.
"""
import html
import statistics as st
from datetime import timedelta

from .stats import coins

DEFAULTS = {
    "days": 30,             # how far back the Whale watch table looks
    "alert_hours": 24,      # sightings this recent light up the banner and the item badges
    "min_gold": 100,        # ignore moves worth less than this (gold)
    "min_listed": 20,       # ignore items that normally have fewer units listed
    "buyout_supply": 0.5,   # buyout: listings at or below this share of normal ...
    "buyout_floor": 1.4,    # ... and the cheapest price at least this many times its normal level
    "dump_supply": 2.0,     # dump: listings at least this many times normal ...
    "dump_floor": 0.7,      # ... and the cheapest price at most this share of normal
    "rush_items": 5,        # this many buyouts within an hour = a buying rush (many buyers), not whales
}
SHOW_ROWS = 10 # Whale watch rows shown before "Show all"
BASE = 24      # snapshots in the "normal" baseline (about a day)
MIN_BASE = 12  # fewest snapshots of baseline before an item is checked (new items)
LOOK = 8       # snapshots after the event used to check that it held
SKIP = 12      # snapshots to skip after an event, so one move is reported once


def settings(cfg):
    s = dict(DEFAULTS)
    s.update(cfg.get("whales", {}))
    return s


def _cycle(hist, since):
    """Market-wide supply index per snapshot: median over items of qty / that item's median qty."""
    ratios = {}
    for rows in hist.values():
        rows = [r for r in rows if r[0] >= since]
        if len(rows) < BASE:
            continue
        med = st.median(r[3] for r in rows)
        if med < 10:
            continue
        for t, _, _, q in rows:
            ratios.setdefault(t, []).append(q / med)
    return {t: st.median(v) for t, v in ratios.items() if len(v) >= 10}


def detect(cfg, hist, now):
    """Whale sightings in the last `days` days, newest first."""
    s = settings(cfg)
    since = now - timedelta(days=s["days"])
    lead = since - timedelta(days=3)          # room for the baseline before the window starts
    cyc = _cycle(hist, lead)
    names = {i["id"]: i["name"] for i in cfg["items"]}
    untracked = {i["id"] for i in cfg["items"] if i.get("untracked")}
    cats = {i["id"]: i.get("category", "Other") for i in cfg["items"]}
    min_gold = s["min_gold"] * 10000
    events = []
    for iid, all_rows in hist.items():
        if iid not in names:
            continue
        rows = [r for r in all_rows if r[0] >= lead]
        if len(rows) < MIN_BASE + 2 or st.median(r[3] for r in rows) < s["min_listed"]:
            continue
        adj = [r[3] / (cyc.get(r[0]) or 1) for r in rows]
        k = MIN_BASE
        while k < len(rows):
            t, mn, _, q = rows[k]
            if t < since:
                k += 1
                continue
            b = max(0, k - BASE)
            prev = rows[b:k]
            a0 = st.median(adj[b:k])
            f0 = st.median(r[1] for r in prev)
            p0 = st.median(r[2] for r in prev)
            q_before = rows[k - 1][3]
            after = rows[k:k + LOOK]
            ev = None
            if a0 > 0 and f0 > 0:
                if adj[k] <= s["buyout_supply"] * a0 and mn >= s["buyout_floor"] * f0:
                    held = [r[1] >= (s["buyout_floor"] - 0.1) * f0 for r in after]
                    ev = ("buyout", held, max(0, q_before - q) * p0, 6)
                elif mn >= (s["buyout_floor"] + 0.3) * f0:
                    # cheap stock bought and relisted between two snapshots: supply never looks low,
                    # but the floor steps up and stays there
                    held = [r[1] >= (s["buyout_floor"] + 0.1) * f0 for r in after]
                    ev = ("buyout", held, q_before * p0, 6)
                elif adj[k] >= s["dump_supply"] * a0 and mn <= s["dump_floor"] * f0:
                    held = [r[1] <= (s["dump_floor"] + 0.1) * f0 for r in after]
                    ev = ("dump", held, max(0, q - q_before) * p0, 5)
            if ev:
                kind, held, value, need = ev
                if len(held) >= LOOK:
                    status = "confirmed" if sum(held) >= need else None
                else:
                    status = "developing" if len(held) >= 2 and all(held) else None
                if status and value >= min_gold:
                    back = None
                    if kind == "buyout":
                        later = [r[0] for r in rows[k + 1:] if r[1] <= 1.15 * f0]
                        back = (later[0] - t).total_seconds() / 3600 if later else None
                    events.append({"id": iid, "name": names[iid], "cat": cats[iid], "rush": None, "kind": kind,
                                   "untracked": iid in untracked, "t": t, "status": status,
                                   "q0": q_before, "q1": q, "f0": f0, "f1": mn, "x": mn / f0,
                                   "gold": value, "back_h": back, "partners": []})
                    k += SKIP
                    continue
            k += 1
    _mark_rushes(events, s["rush_items"])
    for e in events:   # same kind of move on other (non-rush) items within the same hour
        e["partners"] = [] if e["rush"] else sorted(
            {o["name"] for o in events if o is not e and not o["rush"] and o["kind"] == e["kind"]
             and abs((o["t"] - e["t"]).total_seconds()) <= 3600})
    events.sort(key=lambda e: (e["t"], e["gold"]), reverse=True)
    return events


def _mark_rushes(events, need):
    """Many buyouts across the market, each within an hour of the last (3 h at most) = lots of buyers (raid night), not one whale.

    Sets e["rush"] to a shared key on every event in such a cluster.
    """
    buys = sorted((e for e in events if e["kind"] == "buyout"), key=lambda e: e["t"])
    i = 0
    while i < len(buys):
        j = i
        # chain buyouts that follow each other within an hour, for at most three hours in all
        while (j + 1 < len(buys) and (buys[j + 1]["t"] - buys[j]["t"]).total_seconds() <= 3600
               and (buys[j + 1]["t"] - buys[i]["t"]).total_seconds() <= 3 * 3600):
            j += 1
        if j - i + 1 >= need:
            key = buys[i]["t"].isoformat()
            for e in buys[i:j + 1]:
                e["rush"] = key
            i = j + 1
        else:
            i += 1


def rushes(events):
    """One summary per buying rush, newest first."""
    groups = {}
    for e in events:
        if e["rush"]:
            groups.setdefault(e["rush"], []).append(e)
    out = []
    for key, lst in groups.items():
        lst.sort(key=lambda e: -e["x"])
        counts = {}
        for e in lst:
            counts[e["cat"]] = counts.get(e["cat"], 0) + 1
        cat = ", ".join(c for c, _ in sorted(counts.items(), key=lambda kv: -kv[1])[:3])
        out.append({"key": key, "cat": cat, "t": min(e["t"] for e in lst), "items": lst,
                    "gold": sum(e["gold"] for e in lst), "x": st.median(e["x"] for e in lst),
                    "end": max(e["t"] for e in lst)})
    out.sort(key=lambda r: r["t"], reverse=True)
    return out


def active(cfg, events, now):
    """Fresh sightings that are real one-off whales (rush members left out)."""
    hours = settings(cfg)["alert_hours"]
    return [e for e in events if e["t"] >= now - timedelta(hours=hours) and not e["rush"]]


def active_rushes(cfg, events, now):
    hours = settings(cfg)["alert_hours"]
    return [r for r in rushes(events) if r["t"] >= now - timedelta(hours=hours)]


def _link(e):
    """Item name linking to Wowhead; the page turns it into an item-page link with an icon."""
    tag = ' <span class="tag">not tracked</span>' if e.get("untracked") else ""
    return (f'<a class="wname" href="https://www.wowhead.com/forever/item={e["id"]}" target="_blank" rel="noopener">'
            f'{html.escape(e["name"])}</a>{tag}')


def _n(x):
    return f"{x:,}".replace(",", " ")


def _what(e):
    if e["kind"] == "buyout":
        return "Bought out and relisted"
    return "Coordinated dump" if len(e["partners"]) >= 2 else "Dumped"


def _line(e):
    n = html.escape(e["name"])
    if e["kind"] == "buyout":
        return f"<b>{n}</b> bought out, floor ×{e['x']:.1f}"
    return f"<b>{n}</b> dumped, +{_n(e['q1'] - e['q0'])} listed"


# ---------- page pieces ------------------------------------------------------

_WHALE_SVG = """<svg viewBox="0 0 120 60" aria-hidden="true" class="whale-svg">
<path class="wb" d="M110 34C110 18 86 10 62 12C40 14 28 24 24 30L12 22C8 20 6 24 8 27L16 36L8 44C6 47 9 50 12 48L24 40C32 50 54 54 76 52C98 50 110 44 110 34Z"/>
<path class="wbelly" d="M106 38C96 48 66 50 42 44C54 50 90 52 106 38Z"/>
<path class="wfin" d="M70 45q-3 9-13 10q6-5 6-11z"/>
<circle cx="96" cy="29" r="2.4" class="weye"/><circle cx="96.8" cy="28.2" r=".8" fill="#fff"/>
<path d="M88 40q8 4 15-2" class="wsmile"/>
<path d="M50 20q6-3 12-2M44 26q5-3 10-2" class="wshine"/>
</svg>"""


def _spout(n=7):
    parts = []
    for i in range(n):
        dx = (i - (n - 1) / 2) * 9
        kind = "wcoin" if i % 2 == 0 else "wdrop"
        h = abs(i - (n - 1) / 2) * 5          # outer drops fall short: a fountain, not a line
        parts.append(f'<span class="{kind}" style="--i:{i};--dx:{dx:.0f}px;--h:{h:.0f}px"></span>')
    return '<span class="wspout" aria-hidden="true">' + "".join(parts) + "</span>"


def alert_html(cfg, events, now):
    """Banner at the top of the page when there are fresh sightings; '' when the sea is calm."""
    act = active(cfg, events, now)
    rus = active_rushes(cfg, events, now)
    if not act and not rus:
        return ""
    hours = settings(cfg)["alert_hours"]
    top = sorted(act, key=lambda e: -e["gold"])
    parts = [_line(e) for e in top[:3]]
    if len(top) > 3:
        parts.append(f"and {len(top) - 3} more")
    lines = " · ".join(parts)
    tm = lambda t: f'<time data-utc="{t.isoformat()}" data-fmt="time">{t:%H:%M} UTC</time>'
    rush_line = " · ".join(f"{len(r['items'])} items bought up " + (f"{tm(r['t'])}–{tm(r['end'])}" if r["end"] != r["t"] else f"around {tm(r['t'])}")
                           + f" ({html.escape(r['cat'])})" for r in rus[:2])
    if act:
        title = "WHALE SIGHTED" if len(act) == 1 else f"{len(act)} WHALES SIGHTED"
        key = f"{act[0]['t'].isoformat()}|{act[0]['id']}|{len(act)}"
    else:
        title = "BUYING RUSH" if len(rus) == 1 else f"{len(rus)} BUYING RUSHES"
        key = ""      # rushes alone don't trigger the full-screen leap
    body = lines
    if rus:
        body += ('<br>' if lines else '') + f'<span class="wrush-line"><b>Buying rush</b>, many buyers at once (not a whale): {rush_line}</span>'
    return f"""<div class="whale-alert{' rush-only' if not act else ''}" role="status" data-whale-key="{html.escape(key)}">
<button type="button" class="whale-scene" aria-label="Make the whale spout">
  <span class="wsea"></span><span class="wwave w1"></span>
  <span class="wswim"><span class="wbob">{_WHALE_SVG}{_spout()}</span></span>
  <span class="wwave w2"></span>
</button>
<a class="whale-text" href="#trends" data-whale-link>
  <b class="wtitle">{title}</b> <span class="muted small">last {hours} h</span><br><span class="whale-lines">{body}</span>
  <span class="whale-more">See Whale watch ›</span></a>
</div>
<div class="whale-breach" aria-hidden="true" hidden><span class="wbr">{_WHALE_SVG}{_spout(9)}</span></div>"""


def badges(cfg, events, now):
    """{item_id: badge html} for items with a fresh sighting."""
    out = {}
    for e in active(cfg, events, now):
        if e["id"] in out:
            continue
        if e["rush"]:
            continue
        tip = (f"Whale: {_what(e).lower()} around {e['t']:%d %b %H:%M} UTC, floor {e['f0'] / 1e4:.2f}g → "
               f"{e['f1'] / 1e4:.2f}g, listed {e['q0']} → {e['q1']}. See Whale watch on the Trends tab.")
        out[e["id"]] = f' <span class="badge whale {e["kind"]}" title="{html.escape(tip)}">{_TINY} {e["kind"]}</span>'
    for r in active_rushes(cfg, events, now):
        for e in r["items"]:
            if e["id"] not in out:
                tip = (f"Buying rush: {len(r['items'])} items ({r['cat']}) were bought up within an hour around "
                       f"{r['t']:%d %b %H:%M} UTC (many buyers, likely raid night). See Whale watch on the Trends tab.")
                out[e["id"]] = f' <span class="badge whale rush" title="{html.escape(tip)}">rush</span>'
    return out


_TINY = ('<svg viewBox="0 0 120 60" width="16" height="8" aria-hidden="true"><path fill="currentColor" '
         'd="M110 34C110 18 86 10 62 12C40 14 28 24 24 30L12 22C8 20 6 24 8 27L16 36L8 44C6 47 9 50 12 48L24 40C32 50 54 54 76 52C98 50 110 44 110 34Z"/></svg>')


def section_html(cfg, events, heading):
    s = settings(cfg)
    intro = f"""<details class="explain"><summary>How sightings are found</summary><p class="small muted">Blizzard's data has no
seller names, so these are footprints, not people. <b>Bought out and relisted</b>: listings fell to {s['buyout_supply']:.0%} of normal
or less while the cheapest price jumped at least {s['buyout_floor']}× and stayed up. <b>Dumped</b>: listings rose to {s['dump_supply']}×
normal or more while the cheapest price fell to {s['dump_floor']:.0%} of normal or less and stayed down. <b>Buying rush</b>:
{s['rush_items']} or more items bought up within an hour. That's many buyers at once (typically raid night), so it
isn't counted as whales. Supply is corrected for the usual day/night cycle first, and moves worth under {s['min_gold']}g are ignored.
<b>Linked</b> = the same move on other items within the hour. <i>Developing</i> = only a few snapshots since, not yet confirmed.
Thresholds are under <code>[whales]</code> in config.toml.</p></details>"""
    head = heading("Whale watch", "whale", extra=f' <span class="muted small">big buyouts, dumps and buying rushes, last {s["days"]} days</span>')
    if not events:
        return head + intro + '<p class="muted">Calm seas: no whale-sized moves found.</p>'
    when = lambda t: f'<td class="wwhen"><time data-utc="{t.isoformat()}">{t:%d %b %H:%M} UTC</time></td>'
    entries = [(e["t"], "e", e) for e in events if not e["rush"]] + [(r["t"], "r", r) for r in rushes(events)]
    entries.sort(key=lambda x: x[0], reverse=True)
    # one-line summary of the last 7 days
    week = [x for x in entries if x[0] >= entries[0][0] - timedelta(days=7)] if entries else []
    nb = sum(1 for _, typ, x in week if typ == "e" and x["kind"] == "buyout")
    nd = sum(1 for _, typ, x in week if typ == "e" and x["kind"] == "dump")
    nr = sum(1 for _, typ, _ in week if typ == "r")
    big = max((x for _, typ, x in week if typ == "e"), key=lambda e: e["gold"], default=None)
    summary = (f'<p class="wsum"><b>Last 7 days:</b> {nb} buyout{"s" * (nb != 1)} · {nd} dump{"s" * (nd != 1)} · '
               f'{nr} buying rush{"es" * (nr != 1)}'
               + (f' · biggest: <b>{html.escape(big["name"])}</b> ({coins(big["gold"])})' if big else "") + "</p>")
    rows = []
    for n, (t, typ, x) in enumerate(entries[:80]):
        if n == SHOW_ROWS:
            rows.append('</tbody><tbody class="more" hidden>')
        if typ == "r":
            items = ", ".join(f"{_link(e)} ×{e['x']:.1f}" for e in x["items"])
            rows.append(f"""<tr class="wrow rush">{when(t)}<td><details class="wlist"><summary><b>{len(x['items'])} items</b>
<span class="small muted">{html.escape(x['cat'])}</span></summary><div class="small muted">{items}</div></details></td>
<td><span class="wkind rush" title="Many buyers at once (typically raid night), not one whale">Rush</span></td>
<td class="num">×{x['x']:.1f} <span class="small muted">typical</span></td><td class="num">{coins(x['gold'])}</td><td class="num">–</td></tr>""")
            continue
        e = x
        held = ""
        if e["kind"] == "buyout":
            held = "still up" if e["back_h"] is None else f"back after {e['back_h']:.0f} h"
        tags = ""
        if e["status"] == "developing":
            tags += ' <span class="tag" title="Only a few snapshots since, not yet confirmed">new</span>'
        if e["partners"]:
            tags += f' <span class="tag" title="Same move within the hour: {html.escape(", ".join(e["partners"]))}">+{len(e["partners"])} linked</span>'
        tip = f"Cheapest price {e['f0'] / 1e4:.2f}g → {e['f1'] / 1e4:.2f}g, units listed {e['q0']} → {e['q1']}"
        label = "Buyout" if e["kind"] == "buyout" else ("Dump, coordinated" if len(e["partners"]) >= 2 else "Dump")
        rows.append(f"""<tr class="wrow {e['kind']}" title="{html.escape(tip)}">{when(t)}
<td>{_link(e)}{tags}</td><td><span class="wkind {e['kind']}">{label}</span></td>
<td class="num">{coins(e['f1'])} <span class="small muted">×{e['x']:.1f}</span></td>
<td class="num">{coins(e['gold'])}</td><td class="num small">{held}</td></tr>""")
    total = min(len(entries), 80)
    more = (f'<button type="button" class="showall" data-total="{total}" data-top="{SHOW_ROWS}">Show all {total}</button>'
            if total > SHOW_ROWS else "")
    return (head + intro + summary + """<table class="trend whales"><thead><tr><th>When</th><th>Item</th><th>Move</th>
<th class="num">Cheapest price then</th><th class="num">Gold moved</th><th class="num">Since</th></tr></thead><tbody>"""
            + "".join(rows) + "</tbody></table>" + more)


CSS = """
.whale-alert { display:flex; align-items:center; gap:14px; margin:18px 0 0; padding:8px 14px 8px 8px; border:1px solid #3d6f8f;
  border-radius:14px; background:linear-gradient(100deg,#0f2232,#13202b 60%,#1a1d22); box-shadow:0 0 26px #3d8fbf33; overflow:hidden; }
.whale-scene { position:relative; flex:none; width:190px; height:112px; border-radius:10px; overflow:hidden; border:0; padding:0;
  cursor:pointer; background:linear-gradient(#0b1622 0 58%, #10324a 58% 100%); }
.whale-scene:focus-visible { outline:2px solid var(--accent); }
.wsea { position:absolute; inset:0; background:radial-gradient(60px 14px at 70% 20%, #ffffff10, transparent),
  radial-gradient(1.5px 1.5px at 20% 15%, #fff8, transparent), radial-gradient(1.5px 1.5px at 85% 30%, #fff6, transparent); }
.wwave { position:absolute; left:-40px; right:-40px; height:16px; background:radial-gradient(14px 8px at 14px 0, transparent 92%, #1d5a7d 95%) 0 0/28px 16px repeat-x; }
.wwave.w1 { top:60px; opacity:.7; } .wwave.w2 { top:84px; height:40px; background:linear-gradient(#174a68cc,#0d2c40ee); border-top:2px solid #2d7aa3; z-index:2; }
.wswim { position:absolute; left:50px; top:34px; width:112px; z-index:1; }
.wbob { position:relative; display:block; }
.whale-svg { display:block; width:100%; height:auto; overflow:visible; }
.whale-svg .wb { fill:#2f5f82; stroke:#e2b048; stroke-width:1.4; }
.whale-svg .wbelly { fill:#a9cde0; } .whale-svg .wfin { fill:#244b68; stroke:#e2b048; stroke-width:1; }
.whale-svg .weye { fill:#0b1622; } .whale-svg .wsmile { fill:none; stroke:#0b1622; stroke-width:1.6; stroke-linecap:round; }
.whale-svg .wshine { fill:none; stroke:#ffffff55; stroke-width:1.6; stroke-linecap:round; }
.wspout { position:absolute; left:72%; top:10%; width:0; height:0; }
.wcoin, .wdrop { position:absolute; left:-4px; top:-4px; width:8px; height:8px; border-radius:50%; opacity:0; }
.wcoin { background:radial-gradient(circle at 35% 30%, #fff3b8, #e2b048 55%, #9c6d16); box-shadow:0 0 6px #e2b04899; }
.wdrop { width:5px; height:7px; left:-2px; border-radius:50% 50% 50% 50% / 60% 60% 40% 40%; background:#9fd6f2; }
.whale-text { text-decoration:none; font-size:14px; line-height:1.45; }
.whale-text .wtitle { font-family:var(--serif); font-size:17px; letter-spacing:.08em; color:#bfe4f7; }
.whale-more { display:inline-block; margin-left:6px; color:var(--accent); font-size:12px; white-space:nowrap; }
.whale-breach { position:fixed; inset:0; pointer-events:none; z-index:60; overflow:hidden; }
.wbr { position:absolute; left:0; top:0; width:min(34vw,280px); }
.badge.whale { color:#bfe4f7; border:1px solid #3d6f8f; background:#13283a; }
.badge.whale svg { vertical-align:-1px; }
.wwhen { white-space:nowrap; }
.wkind { font-size:12px; font-weight:600; border-radius:999px; padding:1px 9px; white-space:nowrap; border:1px solid; }
.wkind.buyout { color:var(--up); } .wkind.dump { color:var(--down); } .wkind.rush { color:#c9b8ff; }
.badge.whale.rush { color:#d8ccff; border-color:#6a5aa8; background:#221d38; }
.whales td { padding-top:6px; padding-bottom:6px; } .whales a.wname { color:var(--fg); text-decoration:none; } .whales a.wname:hover { color:var(--accent); } .whales td:nth-child(2) { min-width:170px; }
.wsum { font-size:14px; margin:4px 0 10px; } .wlist > summary { cursor:pointer; list-style-position:outside; } .wlist summary { cursor:pointer; } .wrush-line { color:#d8ccff; }
.whale-alert.rush-only { border-color:#6a5aa8; box-shadow:0 0 22px #6a5aa833; }
details.explain > summary { cursor:pointer; color:var(--muted); font-size:13px; margin:2px 0 8px; } details.explain > summary:hover { color:var(--fg); }
@media (max-width:640px) { .whale-alert { gap:10px; padding:6px 10px 6px 6px; } .whale-scene { width:92px; height:70px; } .wswim { left:12px; top:26px; width:66px; }
  .wwave.w1 { top:38px; } .wwave.w2 { top:52px; } .whale-text { font-size:13px; } .whale-text .wtitle { font-size:15px; }
  .whale-lines { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; } .whales th:nth-child(n+4), .whales td:nth-child(n+4) { display:none; }
  .whales th:nth-child(3), .whales td:nth-child(3) { display:table-cell; } }
@media (prefers-reduced-motion: no-preference) {
  .whale-alert { animation:wpop .7s cubic-bezier(.2,1.5,.4,1) both; }
  .wswim { animation:wswimin 1.8s cubic-bezier(.25,.8,.3,1) .2s both; }
  .wbob { animation:wbob 3.2s ease-in-out 2s infinite; }
  .wwave.w1 { animation:wwave 6s linear infinite; } .wwave.w2 { animation:wwave 4s linear infinite reverse; }
  .whale-scene .wcoin, .whale-scene .wdrop { animation:wspout 2.6s ease-out calc(2s + var(--i) * .025s) 3; }
  .whale-scene.again .wcoin, .whale-scene.again .wdrop { animation:wspout2 1.6s ease-out calc(var(--i) * .02s) 1; }
  .whale-scene.again .wbob { animation:wjump 1s cubic-bezier(.3,1.6,.5,1) 1; }
  .whale-breach.go .wbr { animation:wbreach 3.2s cubic-bezier(.35,.1,.45,1) forwards; }
  .whale-breach.go .wcoin, .whale-breach.go .wdrop { width:14px; height:14px; animation:wspoutbig 1.4s ease-out calc(1.2s + var(--i) * .02s) 1; }
}
@keyframes wpop { from { transform:translateY(-8px) scale(.96); opacity:0; } to { transform:none; opacity:1; } }
@keyframes wswimin { 0% { transform:translateX(-170px) rotate(4deg); } 70% { transform:translateX(8px) rotate(-3deg); } 100% { transform:none; } }
@keyframes wbob { 50% { transform:translateY(4px) rotate(-2deg); } }
@keyframes wjump { 40% { transform:translateY(-14px) rotate(-8deg); } }
@keyframes wwave { to { transform:translateX(28px); } }
@keyframes wspout { 0% { opacity:0; transform:translate(0,0) scale(.4); } 12% { opacity:1; }
  55% { opacity:1; transform:translate(calc(var(--dx) * .8), calc(-46px + var(--h))) scale(1); } 100% { opacity:0; transform:translate(calc(var(--dx) * 1.6), 6px) scale(.8); } }
@keyframes wspout2 { 0% { opacity:0; transform:translate(0,0) scale(.4); } 12% { opacity:1; }
  50% { opacity:1; transform:translate(calc(var(--dx) * 1.1), calc(-60px + var(--h))) scale(1.1); } 100% { opacity:0; transform:translate(calc(var(--dx) * 2), 10px) scale(.8); } }
@keyframes wspoutbig { 0% { opacity:0; transform:translate(0,0) scale(.4); } 15% { opacity:1; }
  60% { opacity:1; transform:translate(calc(var(--dx) * 3), calc(-130px + var(--h) * 3)) scale(1.2); } 100% { opacity:0; transform:translate(calc(var(--dx) * 5), 40px) scale(.9); } }
@keyframes wbreach { 0% { transform:translate(-40vw, 85vh) rotate(-38deg); } 45% { transform:translate(30vw, 22vh) rotate(-6deg); }
  60% { transform:translate(48vw, 20vh) rotate(6deg); } 100% { transform:translate(115vw, 95vh) rotate(42deg); } }
"""

JS = """
(() => {   // Whale watch: click the whale to make it spout; big breach once per new sighting (replay with ?whale)
  const box = document.querySelector('.whale-alert');
  if (!box) return;
  const scene = box.querySelector('.whale-scene');
  scene.addEventListener('click', () => { scene.classList.remove('again'); void scene.offsetWidth; scene.classList.add('again'); });
  box.querySelector('[data-whale-link]').addEventListener('click', () => setTimeout(() => {
    const s = document.getElementById('whales'); if (s) s.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60));
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const key = box.dataset.whaleKey, force = /[?&#]whale\\b/.test(location.search + location.hash);
  let seen = null; try { seen = localStorage.getItem('foreverah-whale-seen'); } catch (e) {}
  if (calm || (!force && seen === key)) return;
  try { localStorage.setItem('foreverah-whale-seen', key); } catch (e) {}
  const br = document.querySelector('.whale-breach');
  if (!br) return;
  br.hidden = false;
  setTimeout(() => br.classList.add('go'), 400);
  br.querySelector('.wbr').addEventListener('animationend', e => { if (e.target.classList.contains('wbr')) { br.hidden = true; br.classList.remove('go'); } });
})();
"""
