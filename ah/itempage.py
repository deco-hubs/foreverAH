"""Item pages and search.

A search box above the tab bar finds any tracked item (press / to jump to it). Clicking an item
name anywhere on the page, or a search result, opens that item's page in a panel:

  price       market value, lowest buyout, listings, 7-day average and how today compares,
              24 h / 7 d / 30 d change, and a large chart (7 days / 1 / 3 months / Max) with hover
  trend       7- and 30-day trend with steadiness, supply trend, erratic flag,
              this item's own cheapest and dearest hours (local time)
  signals     Pip's deal note, the investment signal and hotfix note, whale sightings,
              shopping lists and recipes that use or make it
  item        vendor sell price (and whether the vendor beats the auction house), quality and
              common uses, from data/item_info.json (looked up on Wowhead; blank when unknown)
  more        other items in the same category

Each item page has its own link: #item-<id> (Copy link). Like intro.py, CSS and JS are plain
strings (no doubled braces). The JS uses HIST and gold() from site.py's main script.
"""
import json
import os
import statistics as st
from datetime import timedelta

from . import trends

INFO_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "item_info.json")


def _slug(text):
    return "".join(ch if ch.isalnum() else "-" for ch in text.lower()).strip("-")


def _info():
    try:
        with open(INFO_PATH, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def _near(rows, when, hours=12):
    """Average market value within ±hours of `when`, or None."""
    vals = [r[2] for r in rows if abs((r[0] - when).total_seconds()) <= hours * 3600]
    return st.mean(vals) if vals else None


def data(cfg, hist, now, tr, whale_events=(), evals=(), deal_list=(), icons=None):
    """{id: {...}} with everything an item page shows. Kept compact: it is embedded in the page."""
    info = _info()
    icons = icons or {}
    deals = {d["id"]: d for d in deal_list}
    inv = {e["id"]: e for e in evals}
    out = {}
    hidden = set(cfg.get("dashboard", {}).get("hide_tabs", []))   # categories without a tab
    for item in cfg["items"]:
        iid, rows = item["id"], hist.get(item["id"], [])
        cat = item.get("category", "Other")
        d = {"n": item["name"], "c": cat, "tab": "" if cat in hidden else _slug(cat)}
        if icons.get(iid):
            d["iu"], d["i"] = icons[iid]
        extra = info.get(str(iid)) or {}
        for k_src, k in (("sell", "sell"), ("quality", "q"), ("uses", "uses"), ("source", "src")):
            if extra.get(k_src) not in (None, ""):
                d[k] = extra[k_src]
        if rows:
            last = rows[-1]
            listed = last[0] == now
            week = [r for r in rows if r[0] >= now - timedelta(days=7)]
            day_ago = [r for r in rows if r[0] <= now - timedelta(hours=24)]
            d.update({
                "on": listed, "seen": rows[0][0].strftime("%Y-%m-%d"), "last": last[0].isoformat(),
                "mk": round(last[2]), "mn": round(last[1]), "qty": last[3],
                "avg7": round(st.mean(r[2] for r in week)) if week else None,
                "med7": round(st.median(r[2] for r in week)) if len(week) >= 12 else None,
            })
            if day_ago:
                d["c24"] = round((last[2] / day_ago[-1][2] - 1) * 100, 1)
            for days, key in ((7, "c7"), (30, "c30")):
                then = _near(rows, now - timedelta(days=days))
                if then:
                    d[key] = round((last[2] / then - 1) * 100, 1)
            t = tr.get(iid)
            if t:
                d["tr"] = [None if t["week"] is None else round(t["week"], 1), None if t["week_r2"] is None else round(t["week_r2"], 2),
                           None if t["month"] is None else round(t["month"], 1), None if t["month_r2"] is None else round(t["month_r2"], 2),
                           None if t["supply_week"] is None else round(t["supply_week"], 1)]
                d["err"] = bool(t["erratic"])
            idx, covered = trends.time_of_day(cfg, {iid: rows}, now)
            if idx and covered >= 5:
                cheap, dear = trends.best_window(idx)
                d["hrs"] = [cheap[0], round(cheap[1] - 100, 1), dear[0], round(dear[1] - 100, 1)]
        w = [[e["t"].isoformat(), "rush" if e["rush"] else e["kind"], round(e["x"], 2), round(e["gold"])]
             for e in whale_events if e["id"] == iid][:6]
        if w:
            d["wh"] = w
        if iid in deals:
            d["deal"] = [deals[iid]["off"], deals[iid]["note"]]
        if iid in inv:
            e = inv[iid]
            d["inv"] = [e["signal"], e["signal_text"], e["hotfix"] or ""]
            if e["bought_qty"]:
                d["own"] = e["bought_qty"]
        shops = []
        for sl in cfg.get("shopping", []):
            for it in sl.get("items", []):
                if it["id"] == iid:
                    shops.append([sl.get("name", ""), it.get("step", ""), it.get("qty", 0), it.get("have", 0)])
        if shops:
            d["shop"] = shops
        uses = [r["name"] for r in cfg.get("recipe", []) if any(g["id"] == iid for g in r["reagents"])]
        makes = [r["name"] for r in cfg.get("recipe", []) if r["makes"] == iid]
        if uses:
            d["rin"] = uses
        if makes:
            d["rout"] = makes
        out[iid] = d
    return out


def search_html():
    return """<div class="isearch" role="search">
  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
  <input id="isearch" type="search" placeholder="Search items…" autocomplete="off" spellcheck="false"
         aria-label="Search items" aria-controls="isearch-list" aria-expanded="false">
  <kbd>/</kbd>
  <ul id="isearch-list" class="isearch-list" role="listbox" hidden></ul>
</div>"""


def panel_html(items_json):
    return f"""<div class="ip-back" id="ip" hidden>
  <div class="ip" role="dialog" aria-modal="true" aria-labelledby="ip-title" tabindex="-1">
    <button type="button" class="ip-close" aria-label="Close item page">×</button>
    <div class="ip-body"></div>
  </div>
</div>
<script type="application/json" id="ip-data">{items_json}</script>"""


CSS = """
.isearch { position:relative; margin:16px 0 4px; max-width:420px; }
.isearch svg { position:absolute; left:11px; top:50%; width:16px; height:16px; margin-top:-8px; fill:none; stroke:var(--muted); stroke-width:2; stroke-linecap:round; }
.isearch input { width:100%; font:inherit; font-size:14px; padding:8px 40px 8px 34px; border-radius:10px; border:1px solid var(--line);
  background:var(--panel); color:var(--fg); outline:none; }
.isearch input:focus { border-color:var(--accent); box-shadow:0 0 0 3px #e2b04822; }
.isearch input::-webkit-search-cancel-button { filter:invert(.6); }
.isearch kbd { position:absolute; right:10px; top:50%; transform:translateY(-50%); font:11px/1 system-ui; color:var(--muted);
  border:1px solid var(--line); border-radius:4px; padding:3px 6px; pointer-events:none; }
.isearch input:focus ~ kbd, .isearch input:not(:placeholder-shown) ~ kbd { display:none; }
.isearch-list { position:absolute; z-index:45; left:0; right:0; top:calc(100% + 4px); margin:0; padding:4px; list-style:none;
  background:#161b24; border:1px solid var(--line); border-radius:10px; box-shadow:0 12px 30px #000c; max-height:360px; overflow:auto; }
.isearch-list li { display:flex; justify-content:space-between; align-items:center; gap:10px; padding:7px 10px; border-radius:7px; cursor:pointer; }
.isearch-list li.on, .isearch-list li:hover { background:#232c3a; }
.isearch-list .ic { font-size:12px; color:var(--muted); } .isearch-list mark { background:none; color:var(--accent); font-weight:700; }
.isearch-list .none { color:var(--muted); cursor:default; }
.ip-back[hidden], .isearch-list[hidden] { display:none !important; }
.ip-back { position:fixed; inset:0; z-index:55; background:#05070acc; backdrop-filter:blur(3px); display:flex; justify-content:center;
  align-items:flex-start; overflow-y:auto; padding:28px 14px; }
.ip { position:relative; width:min(820px, 100%); background:#121821; border:1px solid #3a3326; border-radius:16px;
  box-shadow:0 30px 80px #000d, 0 0 0 1px #e2b04814; padding:22px 24px 24px; outline:none; }
.ip-close { position:absolute; top:10px; right:12px; width:34px; height:34px; border-radius:50%; border:1px solid var(--line);
  background:transparent; color:var(--muted); font-size:20px; cursor:pointer; } .ip-close:hover { color:var(--fg); border-color:var(--accent); }
.ip-crumb { font-size:12px; color:var(--muted); margin-bottom:10px; } .ip-crumb a { color:var(--accent); text-decoration:none; cursor:pointer; }
.ip-head { display:flex; gap:14px; align-items:flex-start; padding-right:40px; }
.ip-icon { flex:none; width:54px; height:54px; border-radius:10px; border:2px solid var(--qc, #3a3326); background:#1b2230;
  display:grid; place-items:center; color:var(--qc, var(--accent)); box-shadow:0 0 14px var(--qg, transparent); }
.ip-icon svg { width:30px; height:30px; } .ip-icon img.big { width:100%; height:100%; border-radius:8px; display:block; }
.ip-head h2 { margin:0; font-family:var(--serif); font-size:28px; line-height:1.15; color:var(--qc, var(--fg)); }
.ip-chips { margin-top:6px; display:flex; flex-wrap:wrap; gap:6px; }
.ip-chip { font-size:11.5px; border:1px solid var(--line); border-radius:6px; padding:1px 7px; color:var(--muted); }
.ip-chip.q { color:var(--qc); border-color:var(--qc); }
.ip-actions { display:flex; flex-wrap:wrap; gap:6px; margin:12px 0 0; }
.ip-actions button, .ip-actions a { font:inherit; font-size:12px; padding:4px 10px; border-radius:7px; border:1px solid var(--line);
  background:transparent; color:var(--fg); cursor:pointer; text-decoration:none; } .ip-actions :is(button, a):hover { border-color:var(--accent); color:var(--accent); }
.ip-lead { margin:14px 0 0; padding-left:12px; border-left:3px solid var(--accent); font-size:14px; color:#d9d0bc; }
.ip-card { margin-top:16px; background:var(--panel); border:1px solid var(--line); border-radius:12px; overflow:hidden; }
.ip-card > h3 { margin:0; padding:9px 14px; font-size:14px; font-family:var(--serif); color:#f3dfa6; background:#1a212d; border-bottom:1px solid var(--line);
  display:flex; justify-content:space-between; align-items:baseline; gap:10px; }
.ip-card > h3 small { font-family:system-ui, sans-serif; font-size:11.5px; color:var(--muted); font-weight:400; }
.ip-pad { padding:12px 14px; }
.ip-big { font-size:34px; font-weight:700; line-height:1.1; } .ip-big .coin { width:.62em; height:.62em; }
.ip-sub { font-size:13px; color:var(--muted); margin-top:4px; }
.ip-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:12px 18px; margin-top:12px; }
.ip-grid .k { font-size:12px; color:var(--muted); } .ip-grid .v { font-size:15px; margin-top:2px; }
.ip-pills { display:flex; gap:6px; flex-wrap:wrap; margin-top:10px; }
.ip-pill { font-size:12px; border-radius:999px; padding:1px 9px; border:1px solid var(--line); }
.ip-pill.up { color:var(--up); border-color:#2f5a3c; } .ip-pill.down { color:var(--down); border-color:#6a3a2e; }
.ip-chart { margin-top:12px; position:relative; }
.ip-chart svg { width:100%; height:auto; display:block; }
.ip-chart .hov { position:absolute; pointer-events:none; background:#0d1117ee; border:1px solid var(--line); border-radius:8px; padding:5px 8px;
  font-size:12px; white-space:nowrap; transform:translate(-50%, -110%); }
.ip-tabs { display:flex; gap:6px; } .ip-tabs button { font:inherit; font-size:12px; padding:2px 9px; border:1px solid var(--line); border-radius:6px;
  background:transparent; color:var(--muted); cursor:pointer; } .ip-tabs button.on { color:var(--fg); border-color:var(--accent); background:#2a2416; }
.ip-list { margin:0; padding:0; list-style:none; } .ip-list li { padding:7px 0; border-top:1px solid #222a36; font-size:13.5px; }
.ip-list li:first-child { border-top:0; }
.ip-tip { border:1px dashed #3a4a5e; background:#0e1620; border-radius:10px; padding:10px 12px; font-size:13px; }
.ip-tip .nm { font-weight:700; color:var(--qc, var(--fg)); }
.ip-more { display:grid; grid-template-columns:repeat(auto-fill, minmax(220px, 1fr)); gap:2px 14px; }
.ip-more a { display:flex; justify-content:space-between; gap:8px; padding:6px 4px; border-top:1px solid #222a36; color:var(--fg);
  text-decoration:none; font-size:13px; cursor:pointer; } .ip-more a:hover { color:var(--accent); }
.ip-two { display:grid; grid-template-columns:1fr 1fr; gap:16px; } .ip-two .ip-card { margin-top:16px; }
.ip-note { font-size:12px; color:var(--muted); margin-top:8px; }
.ip-good { color:var(--up); } .ip-bad { color:var(--down); }
@media (max-width:700px) { .ip { padding:16px 14px; } .ip-head h2 { font-size:22px; } .ip-big { font-size:28px; } .ip-two { grid-template-columns:1fr; } }
@media (prefers-reduced-motion: no-preference) { .ip-back:not([hidden]) .ip { animation:ipin .25s cubic-bezier(.2,1.2,.4,1); } }
img.wicon { width:18px; height:18px; border-radius:4px; vertical-align:-4px; margin-right:6px; border:1px solid #00000099;
  box-shadow:0 0 0 1px #ffffff14; background:#0b0f14; object-fit:cover; }
.isearch-list img.wicon { width:22px; height:22px; vertical-align:-6px; }
.ip-icon img { width:100%; height:100%; border-radius:8px; display:block; }
.ip-icon.has-img { padding:0; overflow:hidden; }
.ip-chip.nt { color:#c9b8ff; border-color:#5b4c8f; }
.ip-track { font-size:13px; } .ip-track code { display:block; margin:8px 0; padding:8px 10px; background:#0b0f14; border:1px solid var(--line);
  border-radius:8px; white-space:pre-wrap; word-break:break-all; color:#e8dfc8; }
@keyframes ipin { from { opacity:0; transform:translateY(10px) scale(.98); } }
"""

JS = r"""
(() => {   // Item pages + search
  const dataEl = document.getElementById('ip-data'); if (!dataEl) return;
  const IT = JSON.parse(dataEl.textContent);
  const back = document.getElementById('ip'), panel = back.querySelector('.ip'), body = back.querySelector('.ip-body');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const Q = { poor: ['#9d9d9d', 'Poor'], common: ['#f2f2f2', 'Common'], uncommon: ['#3ce03c', 'Uncommon'], rare: ['#4aa3ff', 'Rare'], epic: ['#b65cf2', 'Epic'] };
  const coin = c => { if (c == null) return '<span class="muted">–</span>'; const neg = c < 0; c = Math.round(Math.abs(c));
    const g = Math.floor(c / 10000), s = Math.floor(c / 100) % 100, k = c % 100;
    const p = (n, t) => n.toLocaleString('nb-NO') + `<i class="coin ${t}" aria-label="${t}"></i>`;
    const parts = g >= 100 ? [p(g, 'gold')] : g ? [p(g, 'gold')].concat(s ? [p(s, 'silver')] : []) : s ? [p(s, 'silver')].concat(k ? [p(k, 'copper')] : []) : [p(k, 'copper')];
    return `<span class="money">${neg ? '−' : ''}${parts.join(' ')}</span>`; };
  const pct = (v, fix) => v == null ? '<span class="muted">–</span>' : `<span class="${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '+' : ''}${v.toFixed(fix ?? 0)}%</span>`;
  const steady = r2 => r2 == null ? '' : r2 >= .8 ? 'very steady' : r2 >= .6 ? 'steady' : r2 >= .3 ? 'bumpy' : 'no clear direction';
  const hh = h => String(h).padStart(2, '0') + ':00';
  const when = iso => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const icons = {}; document.querySelectorAll('section.tab').forEach(s => { const h = s.querySelector('h2 svg'); if (h) icons[s.id.slice(4)] = h.outerHTML; });
  let lastFocus = null, pushed = false, CAT = null, catLoading = null;
  const ICON_URL = n => `https://render.worldofwarcraft.com/eu/icons/56/${n}.jpg`;
  const ICON_ALT = n => `https://wow.zamimg.com/images/wow/icons/medium/${n}.jpg`;
  // an icon is [Blizzard URL or null, Wowhead icon name or null]
  const iconOf = id => {
    const t = IT[id], c = CAT && CAT.items[id] && CAT.items[id][2];
    const u = (t && t.iu) || (c && /^https?:/.test(c) ? c : null), n = (t && t.i) || (c && !/^https?:/.test(c) && !/^\d+$/.test(c) ? c : null);
    return u || n ? [u, n] : null; };
  const imgTag = (ic, cls) => { if (!ic) return ''; const [u, n] = ic, src = u || ICON_URL(n), alt = n ? ICON_ALT(n) : '';
    return `<img class="${cls || 'wicon'}" src="${src}"${alt ? ` data-alt="${alt}"` : ''} data-last="${alt ? '' : '1'}" alt="" loading="lazy" referrerpolicy="no-referrer">`; };
  // Blizzard's render server first, Wowhead's icon server if that fails, nothing if both fail
  document.addEventListener('error', e => { const im = e.target; if (!(im instanceof HTMLImageElement) || !im.dataset.alt) return;
    if (im.dataset.tried) { im.remove(); return; } im.dataset.tried = '1'; im.src = im.dataset.alt; }, true);
  document.addEventListener('error', e => { const im = e.target; if (im instanceof HTMLImageElement && im.dataset.last === '1') im.remove(); }, true);
  function decorate(root) {
    (root || document).querySelectorAll('a[href*="wowhead.com/forever/item="]:not(.ip-ext):not([data-iconized])').forEach(a => {
      const id = (a.href.match(/item=(\d+)/) || [])[1], n = id && iconOf(id); if (!n) return;
      a.dataset.iconized = '1'; a.insertAdjacentHTML('afterbegin', imgTag(n));
    });
    (root || document).querySelectorAll('[data-jump^="inv-"]:not([data-iconized])').forEach(a => {
      const n = iconOf(a.dataset.jump.slice(4)); if (!n) return; a.dataset.iconized = '1'; a.insertAdjacentHTML('afterbegin', imgTag(n)); });
  }
  decorate();
  function loadCat() {
    if (CAT || catLoading) return catLoading || Promise.resolve(CAT);
    catLoading = fetch('catalog.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(j => { CAT = j || { items: {}, shards: 32 }; decorate(); return CAT; })
      .catch(() => (CAT = { items: {}, shards: 32 }));
    return catLoading;
  }
  setTimeout(loadCat, 1500);   // icons for everything the API knows, without slowing the first paint

  // ---------- big chart ----------
  function chart(box, H0, range) {
    if (!H0) { box.innerHTML = '<p class="muted">No price history yet.</p>'; return; }
    const src = range && range <= 30 ? H0.h : H0.d, cut = range ? (src.at(-1)[0] - range * 24) : -Infinity;
    const pts = src.filter(p => p[0] >= cut);
    if (pts.length < 2) { box.innerHTML = '<p class="muted">Not enough history for this range yet.</p>'; return; }
    const W = 760, Hh = 250, L = 70, B = 26, T = 12, R = 10;
    const vals = pts.flatMap(p => [p[1], p[2]]); let lo = Math.min(...vals) * .94, hi = Math.max(...vals) * 1.04;
    const t0 = pts[0][0], t1 = pts.at(-1)[0];
    const X = t => L + (t - t0) / ((t1 - t0) || 1) * (W - L - R), Y = v => T + (1 - (v - lo) / ((hi - lo) || 1)) * (Hh - T - B);
    const line = i => pts.map(p => X(p[0]).toFixed(1) + ',' + Y(p[i]).toFixed(1)).join(' ');
    const area = `${X(t0).toFixed(1)},${Hh - B} ${line(2)} ${X(t1).toFixed(1)},${Hh - B}`;
    const d = h => new Date(h * 3600e3).toLocaleDateString([], { day: 'numeric', month: 'short' });
    let grid = '';
    for (const f of [0, .25, .5, .75, 1]) { const v = lo + (hi - lo) * f;
      grid += `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="grid"/><text x="${L - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" class="axis">${gold(v)}</text>`; }
    const mid = pts[Math.floor(pts.length / 2)][0];
    box.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Price history">
<defs><linearGradient id="ipg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#e2b048" stop-opacity=".35"/><stop offset="1" stop-color="#e2b048" stop-opacity="0"/></linearGradient></defs>${grid}
<polygon points="${area}" fill="url(#ipg)"/>
<polyline points="${line(1)}" fill="none" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 3"/>
<polyline points="${line(2)}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linejoin="round"/>
<line class="cx" x1="0" x2="0" y1="${T}" y2="${Hh - B}" stroke="#ffffff55" stroke-dasharray="2 3" visibility="hidden"/>
<circle class="cd" r="4" fill="var(--accent)" stroke="#121821" stroke-width="2" visibility="hidden"/>
<text x="${L}" y="${Hh - 6}" class="axis">${d(t0)}</text><text x="${X(mid)}" y="${Hh - 6}" text-anchor="middle" class="axis">${d(mid)}</text>
<text x="${W - R}" y="${Hh - 6}" text-anchor="end" class="axis">${d(t1)}</text></svg><div class="hov" hidden></div>`;
    const svg = box.querySelector('svg'), hov = box.querySelector('.hov'), cx = svg.querySelector('.cx'), cd = svg.querySelector('.cd');
    svg.addEventListener('mousemove', e => {
      const r = svg.getBoundingClientRect(), sx = (e.clientX - r.left) / r.width * W;
      let best = pts[0]; for (const p of pts) if (Math.abs(X(p[0]) - sx) < Math.abs(X(best[0]) - sx)) best = p;
      const px = X(best[0]), py = Y(best[2]);
      cx.setAttribute('x1', px); cx.setAttribute('x2', px); cx.setAttribute('visibility', 'visible');
      cd.setAttribute('cx', px); cd.setAttribute('cy', py); cd.setAttribute('visibility', 'visible');
      hov.hidden = false; hov.style.left = (px / W * 100) + '%'; hov.style.top = (py / Hh * 100) + '%';
      hov.innerHTML = `${new Date(best[0] * 3600e3).toLocaleString([], { day: 'numeric', month: 'short', hour: range && range <= 30 ? '2-digit' : undefined })}<br><b>${coin(best[2])}</b> <span class="muted">min ${coin(best[1])}</span>`;
    });
    svg.addEventListener('mouseleave', () => { hov.hidden = true; cx.setAttribute('visibility', 'hidden'); cd.setAttribute('visibility', 'hidden'); });
  }

  // ---------- the page ----------
  let GV = null;
  const loadGV = () => GV ? Promise.resolve(GV) : fetch('gv.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})).then(j => (GV = j));
  function renderLite(id) {
    const c = CAT && CAT.items[id]; if (!c) return false;
    const [n, qn, ic, mk, mn, qty, c7, , sell, cls, day] = c, q = Q[qn], qc = q ? q[0] : '';
    panel.style.setProperty('--qc', qc || 'var(--accent)'); panel.style.setProperty('--qg', qc ? qc + '33' : 'transparent');
    let h = `<div class="ip-crumb">The Night Market › all auction house items</div>
<div class="ip-head"><div class="ip-icon${iconOf(id) ? ' has-img' : ''}">${imgTag(iconOf(id), 'big')}</div><div><h2 id="ip-title">${esc(n)}</h2>
<div class="ip-chips">${q ? `<span class="ip-chip q">${q[1]}</span>` : ''}${cls ? `<span class="ip-chip">${esc(cls)}</span>` : ''}<span class="ip-chip nt">not on the tabs</span></div></div></div>
<div class="ip-actions"><button type="button" data-copy="${esc(n)}">Copy name</button><button type="button" data-copy="${id}">Copy ID</button>
<button type="button" data-copy="${esc(location.href.split('#')[0] + '#item-' + id)}">Copy link</button>
<a class="ip-ext" href="https://www.wowhead.com/forever/item=${id}" target="_blank" rel="noopener">Wowhead ↗</a></div>`;
    h += `<p class="ip-lead">${esc(n)} averaged <b>${coin(mk)}</b> on house 114 (Horde) on ${new Date(day).toLocaleDateString([], { day: 'numeric', month: 'short' })}, with <b>${(qty || 0).toLocaleString('nb-NO')}</b> listed.
<span class="muted small">Recorded hourly; not shown on the tabs.</span></p>
<section class="ip-card"><h3>Price <small>daily average of the market value</small></h3><div class="ip-pad"><div class="ip-big">${coin(mk)}</div>
<div class="ip-pills">${c7 != null ? `<span class="ip-pill ${c7 >= 0 ? 'up' : 'down'}">7 days ${pct(c7)}</span>` : ''}</div>
<div class="ip-grid"><div><div class="k">Lowest buyout that day</div><div class="v">${coin(mn)}</div></div>
<div><div class="k">Listings</div><div class="v">${(qty || 0).toLocaleString('nb-NO')}</div></div>
<div><div class="k">Vendor sell price</div><div class="v">${sell != null ? coin(sell) : '<span class="muted">unknown</span>'}</div></div></div>
${sell && mk ? (mk * .95 < sell ? `<p class="ip-note ip-good"><b>Vendor beats the auction house:</b> ${coin(sell)} vs ${coin(Math.round(mk * .95))} after the 5% cut.</p>` : `<p class="ip-note">The auction house pays ${(mk * .95 / sell).toFixed(1)}× the vendor price after the 5% cut.</p>`) : ''}
<div class="ip-chart"><div class="ip-tabs" role="group" aria-label="Chart range"><button data-r="7">7 days</button><button data-r="30" class="on">1 month</button><button data-r="0">Max</button></div>
<div class="ip-cbox"><p class="muted">Loading price history…</p></div><div class="ip-note"><span class="key solid"></span> market value &nbsp; <span class="key dashed"></span> lowest buyout · hourly for two weeks, then 4-hourly; Max shows daily averages</div></div></div></section>
<div class="ip-gear"></div>`;
    body.innerHTML = h;
    const slot = body.querySelector('.ip-gear');   // this item's own slot: another item may be open by the time the file arrives
    loadGV().then(gv => { const v = gv[id]; if (!v || !slot || (v.length === 1 && v[0][0] === 'plain')) return;
      slot.innerHTML = `<section class="ip-card"><h3>Variants <small>random suffixes and other versions, cheapest first; the link shows its name on Wowhead</small></h3><div class="ip-pad">
<table class="trend"><thead><tr><th>Variant</th><th class="num">Cheapest buyout</th><th class="num">Listings</th></tr></thead><tbody>${v.map(r =>
        `<tr><td>${r[0] === 'plain' ? 'Plain' : `<a class="ip-ext" href="https://www.wowhead.com/forever/item=${id}?bonus=${r[0].replace(/-/g, ':')}" target="_blank" rel="noopener">Variant ${esc(r[0])} ↗</a>`}</td><td class="num">${coin(r[1])}</td><td class="num">${r[2]}</td></tr>`).join('')}</tbody></table></div></section>`; });
    const box = body.querySelector('.ip-cbox'), shard = String(id % (CAT.shards || 32)).padStart(2, '0');
    // hourly (4-hourly once older than two weeks) from docs/h/<month>/<id>.csv, daily from the shard for Max
    const nowD = new Date(CAT.updated || Date.now()), ym = d => d.toISOString().slice(0, 7);
    const months = [ym(new Date(Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth() - 1, 1))), ym(nowD)];
    let failed = false;   // a missing monthly file (404) is normal; anything else is a failed download, not "no history"
    const hourly = Promise.all(months.map(m => fetch(`h/${m}/${id}.csv`, { cache: 'no-cache' })
      .then(r => { if (r.ok) return r.text(); if (r.status !== 404) failed = true; return ''; }).catch(() => { failed = true; return ''; })))
      .then(txts => txts.join('').split('\n').filter(Boolean).map(l => { const [t, mn, mk] = l.split(',');
        return [Math.floor(Date.parse(t + ':00Z') / 3600e3), +mn, +mk]; }).sort((a, b) => a[0] - b[0]));
    Promise.all([fetch(`cat/${shard}.json`, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('load'); return r.json(); }).catch(() => { failed = true; return {}; }), hourly]).then(([j, hp]) => {
      const rows = j[id] || [], pts = rows.map(r => [Math.floor(Date.parse(r[0] + 'T12:00:00Z') / 3600e3), r[2], r[1]]);
      const H1 = pts.length || hp.length ? { h: hp.length >= 2 ? hp : pts, d: pts.length >= 2 ? pts : hp } : null;
      if (failed && !H1) { box.innerHTML = '<p class="muted">Couldn\'t load the price history. Reload the page to try again.</p>'; return; }
      if (failed) box.insertAdjacentHTML('afterend', '<p class="muted small">Some of the price history didn\'t load, so the chart may be incomplete. Reload the page to try again.</p>');
      chart(box, H1, 30);
      body.querySelectorAll('.ip-tabs button').forEach(b => b.addEventListener('click', () => {
        body.querySelectorAll('.ip-tabs button').forEach(x => x.classList.toggle('on', x === b)); chart(box, H1, Number(b.dataset.r)); }));
    }).catch(() => { box.innerHTML = '<p class="muted">Couldn\'t load the price history.</p>'; });
    return true;
  }
  function render(id) {
    const d = IT[id]; if (!d) return renderLite(id);
    const q = Q[d.q], qc = q ? q[0] : '';
    panel.style.setProperty('--qc', qc || 'var(--accent)'); panel.style.setProperty('--qg', qc ? qc + '33' : 'transparent');
    const wh = `https://www.wowhead.com/forever/item=${id}`;
    const chips = [q ? `<span class="ip-chip q">${q[1]}</span>` : '', `<span class="ip-chip">${esc(d.c)}</span>`,
      d.seen ? `<span class="ip-chip">tracked since ${new Date(d.seen).toLocaleDateString([], { day: 'numeric', month: 'short' })}</span>` : '',
      d.own ? `<span class="ip-chip" style="color:var(--accent);border-color:var(--accent)">you hold ${d.own.toLocaleString('nb-NO')}</span>` : ''].join('');
    let h = `<div class="ip-crumb">The Night Market › ${d.tab ? `<a data-go-tab="${d.tab}">${esc(d.c)}</a>` : esc(d.c)}</div>
<div class="ip-head"><div class="ip-icon${iconOf(id) ? ' has-img' : ''}">${iconOf(id) ? imgTag(iconOf(id), 'big') : (icons[d.tab] || '')}</div><div><h2 id="ip-title">${esc(d.n)}</h2><div class="ip-chips">${chips}</div></div></div>
<div class="ip-actions"><button type="button" data-copy="${esc(d.n)}">Copy name</button><button type="button" data-copy="${id}">Copy ID</button>
<button type="button" data-copy="${esc(location.href.split('#')[0] + '#item-' + id)}">Copy link</button>
<a class="ip-ext" href="${wh}" target="_blank" rel="noopener">Wowhead ↗</a></div>`;
    if (d.mk == null) {
      body.innerHTML = h + '<p class="ip-lead">Not seen on the auction house yet.</p>'; return true;
    }
    const vs = d.avg7 ? (d.mk / d.avg7 - 1) * 100 : null;
    h += `<p class="ip-lead">${esc(d.n)} sells for <b>${coin(d.mk)}</b> on house 114 (Horde), with <b>${d.qty.toLocaleString('nb-NO')}</b> listed${d.on ? '' : ' <span class="ip-bad">(not listed in the latest snapshot)</span>'}.
${vs != null ? `That's ${Math.abs(vs).toFixed(0)}% ${vs < 0 ? 'under' : 'over'} its 7-day average.` : ''} <span class="muted small">Snapshot ${when(d.last)}.</span></p>`;
    // price card
    h += `<section class="ip-card"><h3>Price <small>market value = average of the cheapest 15% of units listed</small></h3><div class="ip-pad">
<div class="ip-big">${coin(d.mk)}</div>
<div class="ip-pills"><span class="ip-pill ${d.c24 >= 0 ? 'up' : 'down'}">24 h ${pct(d.c24, 1)}</span><span class="ip-pill ${d.c7 >= 0 ? 'up' : 'down'}">7 days ${pct(d.c7)}</span>
${d.c30 != null ? `<span class="ip-pill ${d.c30 >= 0 ? 'up' : 'down'}">30 days ${pct(d.c30)}</span>` : ''}</div>
<div class="ip-grid"><div><div class="k">Lowest buyout</div><div class="v">${coin(d.mn)}</div></div>
<div><div class="k">Listings</div><div class="v">${d.qty.toLocaleString('nb-NO')}</div></div>
<div><div class="k">7-day average</div><div class="v">${coin(d.avg7)}</div></div>
<div><div class="k">7-day median</div><div class="v">${coin(d.med7)}</div></div></div>
<div class="ip-chart"><div class="ip-tabs" role="group" aria-label="Chart range"><button data-r="7">7 days</button><button data-r="30" class="on">1 month</button><button data-r="91">3 months</button><button data-r="0">Max</button></div>
<div class="ip-cbox"></div><div class="ip-note"><span class="key solid"></span> market value &nbsp; <span class="key dashed"></span> lowest buyout · hover for exact prices</div></div></div></section>`;
    // trend + item info
    const tr = d.tr;
    let trend = '<p class="muted">Not enough history yet.</p>';
    if (tr) {
      trend = `<ul class="ip-list"><li>7 days: ${pct(tr[0])} <span class="muted">· ${steady(tr[1])}</span></li>
<li>30 days: ${pct(tr[2])} <span class="muted">· ${steady(tr[3])}</span></li>
<li>Supply, 7 days: ${tr[4] == null ? '–' : `<b>${tr[4] >= 0 ? '+' : ''}${tr[4].toFixed(0)}%</b> units listed`}</li>
${d.err ? '<li class="ip-bad">Erratic: the price jumps a lot between snapshots (few listings), so trends are unreliable.</li>' : ''}
${d.hrs ? `<li>Cheapest around <b class="ip-good">${hh(d.hrs[0])}–${hh((d.hrs[0] + 3) % 24)}</b> (${d.hrs[1].toFixed(0)}%), dearest around <b class="ip-bad">${hh(d.hrs[2])}–${hh((d.hrs[2] + 3) % 24)}</b> (+${d.hrs[3].toFixed(0)}%) <span class="muted">· your time, last 14 days</span></li>` : ''}</ul>`;
    }
    let item = `<div class="ip-tip"><div class="nm">${esc(d.n)}</div>${q ? `<div class="small" style="color:${qc}">${q[1]}</div>` : ''}
<div class="small muted">${esc(d.c)}</div><div class="small">Sell price: ${d.sell != null ? coin(d.sell) : '<span class="muted">unknown</span>'}</div></div>`;
    if (d.sell != null && d.mk) {
      const net = d.mk * .95;
      item += net < d.sell ? `<p class="ip-note ip-good"><b>Vendor beats the auction house:</b> ${coin(d.sell)} from a vendor vs ${coin(Math.round(net))} after the 5% cut.</p>`
        : `<p class="ip-note">The auction house pays ${(net / d.sell).toFixed(1)}× the vendor price after the 5% cut.</p>`;
    }
    item += d.uses ? `<p style="margin:10px 0 0;font-size:13.5px"><b>Common uses:</b> ${esc(d.uses)}</p>` : '<p class="ip-note">Uses not looked up yet.</p>';
    if (d.sell != null || d.uses) item += `<p class="ip-note">Vendor price, quality and uses were looked up on Wowhead and warcraft.wiki.gg (Classic data); check in game if something looks off.</p>`;
    h += `<div class="ip-two"><section class="ip-card"><h3>Trend</h3><div class="ip-pad">${trend}</div></section>
<section class="ip-card"><h3>Item</h3><div class="ip-pad">${item}</div></section></div>`;
    // signals
    const sig = [];
    if (d.deal) sig.push(`<li>🏮 <b>Pip's deal:</b> ${d.deal[0]}% under its usual price this week.${d.deal[1] ? ' <span class="muted">' + esc(d.deal[1]) + '</span>' : ''}</li>`);
    if (d.inv) sig.push(`<li><b>Investment signal:</b> <span class="pill ${d.inv[0]}">${esc(d.inv[1])}</span> <a data-go-tab="investments">see the card</a>${d.inv[2] ? `<div class="small" style="color:#ffcfb0;margin-top:3px">Hotfix: ${esc(d.inv[2])}</div>` : ''}</li>`);
    (d.wh || []).forEach(w => sig.push(`<li><b>Whale watch:</b> ${w[1] === 'rush' ? 'part of a buying rush' : w[1] === 'buyout' ? 'bought out and relisted' : 'dumped'} around ${when(w[0])}, cheapest price ×${w[2]}, about ${coin(w[3] * 1)}</li>`));
    (d.shop || []).forEach(s => sig.push(`<li><b>Shopping list:</b> ${esc(s[0])}: ${(s[2] - s[3]).toLocaleString('nb-NO')} still to buy${s[1] ? ' <span class="muted">(' + esc(s[1]) + ')</span>' : ''} <a data-go-tab="crafting">open list</a></li>`));
    if (d.rin) sig.push(`<li><b>Used in your recipes:</b> ${d.rin.map(esc).join(', ')}</li>`);
    if (d.rout) sig.push(`<li><b>Made by your recipes:</b> ${d.rout.map(esc).join(', ')}</li>`);
    if (sig.length) h += `<section class="ip-card"><h3>On The Night Market</h3><div class="ip-pad"><ul class="ip-list">${sig.join('')}</ul></div></section>`;
    // more in category
    const more = Object.entries(IT).filter(([k, v]) => v.c === d.c && k !== String(id) && v.mk != null).slice(0, 12);
    if (more.length) h += `<section class="ip-card"><h3>More ${esc(d.c)}</h3><div class="ip-pad ip-more">${more.map(([k, v]) =>
      `<a data-item="${k}"><span>${esc(v.n)}</span><span>${coin(v.mk)}</span></a>`).join('')}</div></section>`;
    body.innerHTML = h;
    const box = body.querySelector('.ip-cbox');
    chart(box, HIST[id], 30);
    body.querySelectorAll('.ip-tabs button').forEach(b => b.addEventListener('click', () => {
      body.querySelectorAll('.ip-tabs button').forEach(x => x.classList.toggle('on', x === b)); chart(box, HIST[id], Number(b.dataset.r)); }));
    decorate(body);
    return true;
  }
  function openItem(id, push) {
    if (!IT[id] && !(CAT && CAT.items[id])) { loadCat().then(() => { if (CAT && CAT.items[id]) openItem(id, push); }); return; }
    if (!render(id)) return;
    if (back.hidden) lastFocus = document.activeElement;
    back.hidden = false; document.body.style.overflow = 'hidden'; back.scrollTop = 0; panel.focus();
    if (push !== false && location.hash !== '#item-' + id) { pushed = true; location.hash = 'item-' + id; }
  }
  function closeItem(fromHash) {
    if (back.hidden) return;
    back.hidden = true; document.body.style.overflow = '';
    if (!fromHash) { if (pushed) { pushed = false; history.back(); } else history.replaceState(null, '', '#' + (window.__tab || '')); }
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  window.openItem = openItem;
  back.addEventListener('click', e => {
    if (e.target === back || e.target.closest('.ip-close')) return closeItem();
    const c = e.target.closest('[data-copy]');
    if (c) { const t = c.dataset.copy, say = m => { const o = c.dataset.label || (c.dataset.label = c.textContent); c.textContent = m; setTimeout(() => c.textContent = o, 1200); };
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => say('Copied ✓'), () => say('Couldn’t copy')); else say('Couldn’t copy'); return; }
    const it = e.target.closest('[data-item]'); if (it) return openItem(it.dataset.item);
    const g = e.target.closest('[data-go-tab]'); if (g) { back.hidden = true; document.body.style.overflow = ''; pushed = false; location.hash = g.dataset.goTab; }
  });
  document.addEventListener('keydown', e => {
    if (!back.hidden && e.key === 'Escape') { e.preventDefault(); closeItem(); }
    if (!back.hidden && e.key === 'Tab') {   // keep focus inside the panel
      const f = [...panel.querySelectorAll('button, a[href], [tabindex]')].filter(x => !x.hidden && x.offsetParent);
      if (f.length) { const a = f[0], z = f.at(-1);
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
    }
  });
  window.addEventListener('hashchange', () => {
    const m = location.hash.match(/^#item-(\d+)$/);
    if (m) openItem(m[1], false); else closeItem(true);
  });
  // item names anywhere on the page open the item page (Wowhead stays one click away inside it)
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href*="wowhead.com/forever/item="]');
    if (!a || a.classList.contains('ip-ext') || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    const id = (a.href.match(/item=(\d+)/) || [])[1]; if (!id || !IT[id]) return;
    e.preventDefault(); e.stopPropagation(); openItem(id);
  }, true);
  const m0 = location.hash.match(/^#item-(\d+)$/); if (m0) setTimeout(() => openItem(m0[1], false), 50);

  // ---------- search ----------
  const inp = document.getElementById('isearch'), list = document.getElementById('isearch-list');
  if (!inp) return;
  let all = Object.entries(IT).map(([id, v]) => ({ id, n: v.n, l: v.n.toLowerCase(), c: v.c, mk: v.mk, q: v.q, t: 1 }));
  const addCat = () => { if (!CAT || all.catAdded) return; all.catAdded = true;
    Object.entries(CAT.items).forEach(([id, v]) => { if (IT[id]) { if (!IT[id].i && v[2]) IT[id].i = v[2]; return; }
      all.push({ id, n: v[0], l: v[0].toLowerCase(), c: v[9] || 'Other', mk: v[3], q: v[1], t: 0 }); }); };
  let hits = [], sel = 0;
  const mark = (n, q) => { const i = n.toLowerCase().indexOf(q); return i < 0 ? esc(n) : esc(n.slice(0, i)) + '<mark>' + esc(n.slice(i, i + q.length)) + '</mark>' + esc(n.slice(i + q.length)); };
  function find() {
    const q = inp.value.trim().toLowerCase();
    if (!q) { list.hidden = true; inp.setAttribute('aria-expanded', 'false'); return; }
    addCat();
    const words = q.split(/\s+/);
    hits = all.filter(x => words.every(w => x.l.includes(w) || x.c.toLowerCase().includes(w)))
      .map(x => ({ x, s: x.l.startsWith(q) ? 0 : x.l.split(/[\s'-]+/).some(w => w.startsWith(q)) ? 1 : 2 }))
      .sort((a, b) => a.s - b.s || b.x.t - a.x.t || a.x.n.localeCompare(b.x.n)).slice(0, 12).map(o => o.x);
    sel = 0;
    list.innerHTML = hits.length ? hits.map((x, i) => `<li role="option" data-i="${i}" class="${i === sel ? 'on' : ''}"><span>${imgTag(iconOf(x.id))}<span style="${Q[x.q] && x.q !== 'common' ? 'color:' + Q[x.q][0] : ''}">${mark(x.n, words[0])}</span> <span class="ic">${esc(x.c)}${x.t ? '' : ' · not tracked'}</span></span><span>${x.mk != null ? coin(x.mk) : '<span class="muted small">not listed</span>'}</span></li>`).join('')
      : '<li class="none">No auction house item matches.</li>';
    list.hidden = false; inp.setAttribute('aria-expanded', 'true');
  }
  const go = i => { const x = hits[i]; if (!x) return; list.hidden = true; inp.blur(); openItem(x.id); };
  inp.addEventListener('input', find);
  inp.addEventListener('focus', () => { loadCat().then(() => { if (document.activeElement === inp) find(); }); find(); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!hits.length) return;
      sel = (sel + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length;
      list.querySelectorAll('li').forEach((li, i) => li.classList.toggle('on', i === sel)); list.children[sel].scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); go(sel); }
    else if (e.key === 'Escape') { inp.value = ''; list.hidden = true; inp.blur(); }
  });
  list.addEventListener('mousedown', e => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); go(Number(li.dataset.i)); } });
  inp.addEventListener('blur', () => setTimeout(() => list.hidden = true, 120));
  document.addEventListener('keydown', e => {
    if (e.key === '/' && back.hidden && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); inp.focus(); inp.select(); }
  });
})();
"""
