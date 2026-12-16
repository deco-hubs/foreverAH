"""Pip, the night-market fox: a small original mascot that wanders along the bottom of the page.

While you browse (`ambient`), Pip keeps busy: strolls, walks up to a price on screen with a
magnifying glass and thinks out loud about it (vs. its 7-day median), sits down for a nap (z z),
or sits and reads his copy of The Intelligent Investor (a plain book, not the real cover; the
lines are Pip's own jokes, not quotes). Click a napping Pip to wake him.

When the visitor goes idle, Pip walks up to an item that is trading well below its
7-day average and points at it (or, if the row isn't on screen, offers to show it).
Click Pip for the next tip. The × in the speech bubble sends Pip home (remembered per
browser in localStorage `foreverah-pip-off`); the lantern button brings Pip back.

Feature requests (`requests_url`, the address of the Worker in worker/): the bubble after a
click offers "Suggest a feature", and now and then Pip asks for ideas on his own. The form opens
in the speech bubble and posts to `<requests_url>/request`; requests are read at `<requests_url>/admin`.
Left out when `requests_url` is empty. The page never says where requests go.

Settings under [mascot] in config.toml. Original art only (CSS + inline SVG).
Like intro.py, CSS and JS are plain strings (no doubled braces).
"""
import html
import json
import statistics as st
from datetime import timedelta

from . import trends
from .stats import gold

DEFAULTS = {
    "enabled": True,
    "idle_seconds": 25,     # how long without mouse/keys/scroll before Pip points at a deal
    "min_discount": 15,     # % under the 7-day median market value to count as a deal
    "min_listed": 10,       # ignore items with fewer units listed right now
    "untracked_min_price": 2000,  # untracked items only count as deals from this price (copper, 20s): skips cheap junk
    "ambient": True,        # Pip strolls, inspects prices with a magnifying glass, naps and reads while you browse
    "requests_url": "",     # address of Pip's request box (the Cloudflare Worker); empty = no feature requests
}


def settings(cfg):
    s = dict(DEFAULTS)
    s.update(cfg.get("mascot", {}))
    return s


def _slug(text):
    return "".join(ch if ch.isalnum() else "-" for ch in text.lower()).strip("-")


def deals(cfg, hist, now, tr, whale_events=(), extra=(), extra_hist=None):
    """Items listed now at least `min_discount`% under their 7-day median market value, best first.

    `extra` = untracked items (from the catalog) with `extra_hist` hourly rows: they need a minimum
    price and pass the same noise filter as trends, and their tips open the item page (tab None).
    """
    s = settings(cfg)
    extra_hist = extra_hist or {}
    max_noise = trends.settings(cfg)["max_noise"]
    watch = {i["id"] for i in cfg.get("investment", [])}
    avoid = {i["id"] for i in cfg.get("avoid", [])}
    dumped = {e["id"] for e in whale_events if e["kind"] == "dump" and e["t"] >= now - timedelta(days=3)}
    out = []
    for item in list(cfg["items"]) + list(extra):
        untracked = item.get("untracked", False)
        iid = item["id"]
        rows = extra_hist.get(iid, []) if untracked else hist.get(iid, [])
        if not rows or rows[-1][0] != now or rows[-1][3] < s["min_listed"]:
            continue
        if untracked:
            if rows[-1][2] < s["untracked_min_price"]:
                continue
            nz = trends.noise(rows, now)
            if nz is None or nz > max_noise:
                continue
        elif tr.get(iid, {}).get("erratic"):
            continue
        week = [r[2] for r in rows if r[0] >= now - timedelta(days=7)]
        if len(week) < 48:          # about two days of snapshots
            continue
        avg = st.median(week)       # median, so one-off spikes in thin markets don't fake a discount
        price = rows[-1][2]
        off = (1 - price / avg) * 100 if avg else 0
        if off < s["min_discount"]:
            continue
        note = ""
        if iid in avoid:
            note = "It's on your avoid list, so cheap for a reason?"
        elif iid in dumped:
            note = "Careful: a whale dumped it lately, it may keep falling."
        elif iid in watch:
            note = "It's on your investment watchlist."
        if untracked:
            note = (note + " " if note else "") + "Not on your tracked list."
        out.append({"id": iid, "name": item["name"], "tab": None if untracked else _slug(item.get("category", "Other")),
                    "price": gold(price), "avg": gold(avg), "off": round(off), "note": note})
    out.sort(key=lambda d: -d["off"])
    return out[:10]


_FOX = """<svg viewBox="0 0 64 76" class="pip-svg" aria-hidden="true">
<ellipse cx="32" cy="73" rx="16" ry="2.5" fill="#000" opacity=".35"/>
<path class="pip-tail" d="M18 54C4 52 2 34 10 28C11 38 16 44 24 46Z" fill="#e0782c"/>
<path class="pip-tail-tip" d="M10 28C7 31 6 35 7 38C9 34 11 32 13 31Z" fill="#f6efe2"/>
<g class="pip-leg l1"><rect x="23" y="60" width="6" height="11" rx="2.5" fill="#3a2a1e"/></g>
<g class="pip-leg l2"><rect x="35" y="60" width="6" height="11" rx="2.5" fill="#3a2a1e"/></g>
<g class="pip-upper">
<path d="M20 42h24l4 21H16z" fill="#2f6b5a" stroke="#e2b048" stroke-width="1.2"/>
<path d="M32 42v21" stroke="#e2b048" stroke-width="1"/>
<circle cx="35" cy="49" r="1.3" fill="#e2b048"/><circle cx="35" cy="55" r="1.3" fill="#e2b048"/>
<path d="M22 42q10 6 20 0" fill="none" stroke="#e2b048" stroke-width="2.4" stroke-linecap="round"/>
<g class="pip-arm"><path d="M44 45l8 6" stroke="#2f6b5a" stroke-width="5" stroke-linecap="round"/>
  <g class="pip-lantern"><path d="M53 54v3" stroke="#e2b048" stroke-width="1"/>
  <rect x="49.5" y="57" width="7" height="9" rx="2" fill="#ffd36a" stroke="#9c6d16" stroke-width="1"/>
  <circle cx="53" cy="61.5" r="6" fill="#ffd36a" opacity=".25" class="pip-glow-ball"/></g>
  <g class="pip-mag"><path d="M54 50l5-6" stroke="#6b4a2a" stroke-width="2.2" stroke-linecap="round"/>
  <circle cx="61.5" cy="40.5" r="5.2" fill="#bfe4f766" stroke="#e2b048" stroke-width="1.8"/>
  <path d="M59 38.5q1.5-1.5 3.5-1.2" stroke="#fff" stroke-width=".9" fill="none" stroke-linecap="round"/></g>
  <circle cx="53" cy="52" r="2.6" fill="#e0782c"/></g>
<path class="pip-larm" d="M20 45l-6 7" stroke="#2f6b5a" stroke-width="5" stroke-linecap="round"/><circle class="pip-larm" cx="13.5" cy="52.5" r="2.6" fill="#e0782c"/>
<g class="pip-head">
<path d="M16 9l9 9h14l9-9 1 14c2 10-6 20-17 20S14 33 15 23z" fill="#e0782c"/>
<path d="M18 12l5 6M46 12l-5 6" stroke="#7a3412" stroke-width="2.4" stroke-linecap="round"/>
<path d="M21 31c3 7 8 10 11 10s8-3 11-10c-4 2-7 2-11 2s-7 0-11-2z" fill="#f6efe2"/>
<g class="pip-eyes"><ellipse cx="25.5" cy="26" rx="2" ry="2.6" fill="#1a1410"/><ellipse cx="38.5" cy="26" rx="2" ry="2.6" fill="#1a1410"/>
<circle cx="26.2" cy="25" r=".7" fill="#fff"/><circle cx="39.2" cy="25" r=".7" fill="#fff"/></g>
<path class="pip-sleepy" d="M23.5 26.5q2 1.6 4 0M36.5 26.5q2 1.6 4 0" stroke="#1a1410" stroke-width="1.3" fill="none" stroke-linecap="round"/>
<path d="M30 33h4l-2 2.4z" fill="#1a1410"/>
<path d="M29 37q3 2 6 0" fill="none" stroke="#1a1410" stroke-width="1" stroke-linecap="round"/>
<path d="M20 30q-3 1-5 0M44 30q3 1 5 0" stroke="#f6efe2" stroke-width=".8"/></g>
<g class="pip-book">
  <path d="M19 51l4-6M45 51l-4-6" stroke="#2f6b5a" stroke-width="5" stroke-linecap="round"/>
  <path d="M17 47l15 3 15-3v12l-15 3-15-3z" fill="#5a2418"/>
  <path d="M19 47.5l13 2.6v10.6l-13-2.6zM45 47.5l-13 2.6v10.6l13-2.6z" fill="#f4ead2"/>
  <path d="M21 50.5l9 1.8M21 53l9 1.8M21 55.5l9 1.8M34 52.3l9-1.8M34 54.8l9-1.8M34 57.3l9-1.8" stroke="#b9ab8c" stroke-width=".6"/>
  <path class="pip-page" d="M32 50.1l13-2.6v10.6l-13 2.6z" fill="#fffaf0" stroke="#d8cbb0" stroke-width=".4"/>
  <circle cx="18" cy="52" r="2.6" fill="#e0782c"/><circle cx="46" cy="52" r="2.6" fill="#e0782c"/></g>
</g>
<g class="pip-zz" fill="#bfe4f7" font-family="Georgia, serif" font-weight="700"><text x="46" y="14" font-size="7">z</text><text x="52" y="7" font-size="9">z</text></g>
</svg>"""


def prices(cfg, hist, now):
    """{id: [market now, 7-day median]} for items listed now, so Pip can comment on what he inspects."""
    out = {}
    for item in cfg["items"]:
        rows = hist.get(item["id"], [])
        if not rows or rows[-1][0] != now:
            continue
        week = [r[2] for r in rows if r[0] >= now - timedelta(days=7)]
        out[item["id"]] = [round(rows[-1][2]), round(st.median(week)) if len(week) >= 12 else None]
    return out


def html_block(cfg, deal_list, price_map=None):
    s = settings(cfg)
    if not s["enabled"]:
        return ""
    data = json.dumps({"deals": deal_list, "idle": int(s["idle_seconds"]), "min": s["min_discount"],
                       "p": price_map or {}, "ambient": bool(s["ambient"]),
                       "req": str(s.get("requests_url") or "").strip(), "game": True},
                      separators=(",", ":"))
    return f"""<div id="pip" class="pip" hidden>
  <div class="pip-bubble" role="status" aria-live="polite" hidden><button type="button" class="pip-x" aria-label="Send Pip home">×</button>
    <div class="pip-say"></div></div>
  <button type="button" class="pip-body" aria-label="Pip the market fox: click for a deal tip"><span class="pip-flip">{_FOX}</span></button>
</div>
<button type="button" class="pip-call" hidden aria-label="Call Pip back" title="Call Pip back">🏮</button>
<script type="application/json" id="pip-data">{html.escape(data, quote=False)}</script>"""


CSS = """
.pip { position:fixed; left:0; top:0; z-index:40; width:64px; height:76px; pointer-events:none; }
.pip.ready { transition:transform var(--pipT, 0s) linear; }
.pip-body { pointer-events:auto; display:block; width:64px; height:76px; padding:0; border:0; background:none; cursor:pointer; }
.pip-body:focus-visible { outline:2px solid var(--accent); border-radius:10px; }
.pip-flip { display:block; transition:transform .25s; }
.pip.left .pip-flip { transform:scaleX(-1); }
.pip-svg { display:block; width:64px; height:76px; overflow:visible; filter:drop-shadow(0 2px 4px #0008); }
.pip-leg { transform-box:fill-box; transform-origin:50% 0; }
.pip-arm { transform-box:view-box; transform-origin:44px 45px; transition:transform .35s cubic-bezier(.3,1.5,.5,1); }
.pip.pointing .pip-arm { transform:rotate(-115deg); }
.pip-bubble { pointer-events:auto; position:absolute; bottom:82px; left:50%; transform:translateX(-50%); width:max-content; max-width:min(260px, 80vw);
  background:#1c1a14; color:var(--fg); border:1px solid var(--accent); border-radius:12px; padding:9px 26px 9px 12px; font-size:13px; line-height:1.4;
  box-shadow:0 6px 20px #000a, 0 0 14px #e2b04833; }
.pip-bubble::after { content:""; position:absolute; left:50%; bottom:-7px; margin-left:-6px; border:6px solid transparent; border-top-color:var(--accent); border-bottom:0; }
.pip.below .pip-bubble { bottom:auto; top:82px; } .pip.below .pip-bubble::after { bottom:auto; top:-7px; border-top-color:transparent; border-bottom:6px solid var(--accent); border-top:0; }
.pip.edge-l .pip-bubble { left:0; transform:none; } .pip.edge-l .pip-bubble::after { left:32px; }
.pip.edge-r .pip-bubble { left:auto; right:0; transform:none; } .pip.edge-r .pip-bubble::after { left:auto; right:26px; }
.pip-say b { color:#ffe08a; } .pip-say .pip-note { display:block; color:var(--muted); font-size:12px; margin-top:3px; }
.pip-say button { font:inherit; font-size:12px; margin-top:6px; padding:2px 10px; border-radius:6px; border:1px solid var(--accent); background:#2a2416; color:#ffe08a; cursor:pointer; }
.pip-x { position:absolute; top:2px; right:4px; border:0; background:none; color:var(--muted); font-size:16px; cursor:pointer; line-height:1; padding:2px 4px; }
.pip-x:hover { color:var(--fg); }
.pip-call { position:fixed; right:14px; bottom:14px; z-index:40; width:38px; height:38px; border-radius:50%; border:1px solid #6a5426;
  background:#1c1a14; font-size:18px; cursor:pointer; box-shadow:0 2px 10px #0008; }
tr.pip-spot > td { background:#2a2416 !important; box-shadow:inset 0 0 0 1px #e2b04866; transition:background .4s; }
tr.pip-peek > td { background:#1f2a33 !important; transition:background .4s; }
/* poses: inspecting (magnifying glass), sitting + resting (nap) or reading */
.pip-mag, .pip-book, .pip-zz, .pip-sleepy { display:none; }
.pip-upper { transform-box:view-box; transition:transform .35s ease; }
.pip.inspecting .pip-lantern { display:none; } .pip.inspecting .pip-mag { display:inline; }
.pip.inspecting .pip-arm { transform:rotate(-38deg); }
.pip.sitting .pip-upper { transform:translateY(7px); }
.pip.sitting .pip-leg { transform-origin:50% 100%; transform:scaleY(.35); }
.pip.reading .pip-arm, .pip.reading .pip-larm { display:none; } .pip.reading .pip-book { display:inline; }
.pip.reading .pip-head { transform:translateY(1.5px) rotate(4deg); transform-box:view-box; transform-origin:32px 40px; }
.pip.resting .pip-eyes { display:none; } .pip.resting .pip-sleepy, .pip.resting .pip-zz { display:inline; }
.pip-say .pip-idea { display:block; margin-top:2px; }
.pip-say .pip-idea button { border-color:#6a5426; background:none; color:var(--muted); }
.pip-say .pip-idea button:hover { color:#ffe08a; border-color:var(--accent); }
.pip-say .pip-idea button.pip-play { color:#1a1408; background:linear-gradient(180deg, #ffe08a, #e2b048); border-color:#9c6d16; font-weight:700; }
.pip-bubble.asking { width:min(290px, 86vw); max-width:none; padding-right:12px; }
.pip-bubble.asking .pip-x { display:none; }
.pip-form { margin:0; } .pip-form label { display:block; font-weight:600; margin-bottom:5px; }
.pip-form textarea, .pip-form input { display:block; box-sizing:border-box; width:100%; font:inherit; font-size:13px; color:var(--fg);
  background:#12110d; border:1px solid #4a4030; border-radius:7px; padding:6px 8px; margin-top:5px; }
.pip-form textarea { resize:vertical; min-height:74px; max-height:40vh; }
.pip-form textarea:focus, .pip-form input:focus { outline:none; border-color:var(--accent); }
.pip-form .pip-hp { position:absolute; left:-9999px; width:1px; height:1px; opacity:0; }
.pip-form .pip-row { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
.pip-form .pip-row .pip-count { margin-left:auto; font-size:11px; color:var(--muted); }
.pip-form button[disabled] { opacity:.6; cursor:wait; }
.pip-form .pip-msg { display:block; font-size:12px; color:#f0b890; margin-top:4px; min-height:0; }
.pip-form .pip-msg:empty { display:none; }
.pip-bubble.thinking { border-style:dashed; border-color:#7a6b4c; background:#17150f; font-style:italic; padding-right:12px; }
.pip-bubble.thinking .pip-x { display:none; } .pip-bubble.thinking::after { border-top-color:#7a6b4c; }
.pip.below .pip-bubble.thinking::after { border-bottom-color:#7a6b4c; }
@media (max-width:640px) { .pip { transform-origin:0 0; } .pip-svg, .pip-body { width:52px; height:62px; } }
@media (prefers-reduced-motion: no-preference) {
  .pip.walking .pip-leg.l1 { animation:pipstep .36s ease-in-out infinite alternate; }
  .pip.walking .pip-leg.l2 { animation:pipstep .36s ease-in-out infinite alternate-reverse; }
  .pip.walking .pip-svg { animation:pipbob .36s ease-in-out infinite alternate; }
  .pip:not(.walking) .pip-tail { transform-box:fill-box; transform-origin:100% 100%; animation:piptail 2.4s ease-in-out infinite; }
  .pip-eyes { transform-box:fill-box; transform-origin:50% 50%; animation:pipblink 5s infinite; }
  .pip-glow-ball { animation:piplamp 1.8s ease-in-out infinite; }
  .pip.pointing .pip-svg { animation:piphop .5s cubic-bezier(.3,1.6,.5,1) 1; }
  .pip-bubble:not([hidden]) { animation:pippop .35s cubic-bezier(.2,1.5,.4,1); }
  .pip.inspecting .pip-mag { transform-box:view-box; animation:pipscan 1.7s ease-in-out infinite; }
  .pip.reading .pip-page { transform-box:view-box; transform-origin:32px 55px; animation:pipflip 3.4s ease-in-out infinite; }
  .pip.resting .pip-upper { animation:pipbreathe 3.2s ease-in-out infinite; }
  .pip.resting .pip-zz text { animation:pipzz 2.6s ease-out infinite; } .pip.resting .pip-zz text + text { animation-delay:1.3s; }
}
@keyframes pipscan { 0%, 100% { transform:translate(-2px, 1px); } 50% { transform:translate(2px, -1.5px); } }
@keyframes pipflip { 0%, 62% { transform:scaleX(1); } 78%, 100% { transform:scaleX(-1); opacity:.15; } }
@keyframes pipbreathe { 0%, 100% { transform:translateY(7px); } 50% { transform:translateY(7.8px) scaleY(.99); } }
@keyframes pipzz { 0% { transform:translate(0, 4px); opacity:0; } 30% { opacity:1; } 100% { transform:translate(4px, -6px); opacity:0; } }
@keyframes pipstep { from { transform:rotate(-22deg); } to { transform:rotate(22deg); } }
@keyframes pipbob { to { transform:translateY(-2px); } }
@keyframes piptail { 50% { transform:rotate(9deg); } }
@keyframes pipblink { 0%, 94%, 100% { transform:scaleY(1); } 97% { transform:scaleY(.1); } }
@keyframes piplamp { 50% { opacity:.55; } }
@keyframes piphop { 40% { transform:translateY(-10px); } }
@keyframes pippop { from { opacity:0; transform:translate(-50%, 6px) scale(.9); } }
"""

JS = """
(() => {   // Pip the market fox
  const root = document.getElementById('pip'), dataEl = document.getElementById('pip-data');
  if (!root || !dataEl) return;
  const D = JSON.parse(dataEl.textContent), call = document.querySelector('.pip-call');
  const bubble = root.querySelector('.pip-bubble'), say = root.querySelector('.pip-say');
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const W = () => root.offsetWidth || 64, H = () => root.offsetHeight || 76;
  let x = 0, y = 0, busy = false, idleT = null, wanderT = null, homeT = null, nth = 0, spot = null, doing = null, actT = null;
  let asking = false, askedOnce = false;
  const store = (k, v) => { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };
  const off = () => { try { return localStorage.getItem('foreverah-pip-off') === '1'; } catch (e) { return false; } };
  const floorY = () => window.innerHeight - H() - 6;
  function place(nx, ny, speed) {
    const dist = Math.hypot(nx - x, ny - y), t = calm ? 0 : Math.min(4, dist / (speed || 90));
    root.classList.toggle('left', nx < x - 2 ? true : nx > x + 2 ? false : root.classList.contains('left'));
    root.style.setProperty('--pipT', t + 's');
    root.classList.toggle('walking', t > 0.05);
    x = nx; y = ny; root.style.transform = `translate(${x}px, ${y}px)`;
    clearTimeout(root._stop); root._stop = setTimeout(() => root.classList.remove('walking'), t * 1000);
    root.classList.toggle('edge-l', x < 110); root.classList.toggle('edge-r', x > window.innerWidth - 170);
    root.classList.toggle('below', y < 150);
    return t;
  }
  function clearSpot() { if (spot) { spot.classList.remove('pip-spot', 'pip-peek'); spot = null; } root.classList.remove('pointing'); }
  function talk(htmlText, thought) { asking = false; bubble.classList.remove('asking');
    say.innerHTML = htmlText; bubble.classList.toggle('thinking', !!thought); bubble.hidden = false; }
  function hush() { bubble.hidden = true; }
  const POSES = ['inspecting', 'sitting', 'resting', 'reading'];
  function stopAct() { clearTimeout(actT); doing = null; root.classList.remove(...POSES); }
  function goHome() { stopAct(); clearSpot(); hush(); busy = false; asking = false; bubble.classList.remove('asking');
    place(Math.max(8, Math.min(x, window.innerWidth - W() - 8)), floorY(), 160); next(4000 + Math.random() * 4000); }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function dealText(d, withBtn) {
    return `Psst! <b>${esc(d.name)}</b> is ${d.off}% under its usual price this week: ${esc(d.price)} now vs ${esc(d.avg)}.`
      + (d.note ? `<span class="pip-note">${esc(d.note)}</span>` : '')
      + (withBtn ? `<br><button type="button" data-show="${d.id}">Show me</button>` : '');
  }
  function visibleRow(id) {
    const r = document.querySelector(`section.tab:not([hidden]) tr.item[data-id="${id}"]`);
    if (!r) return null;
    const b = r.getBoundingClientRect();
    return b.top > 60 && b.bottom < window.innerHeight - 40 ? r : null;
  }
  function pointAt(row, d, tail) {
    clearSpot(); spot = row; row.classList.add('pip-spot');
    const b = row.getBoundingClientRect();
    const nx = Math.max(8, Math.min(window.innerWidth - W() - 8, b.left + Math.min(b.width * 0.42, 330)));
    const ny = Math.max(8, Math.min(floorY(), b.top - H() + 6));
    const t = place(nx, ny, 220);
    setTimeout(() => { if (!asking) { root.classList.add('pointing'); talk(dealText(d, false) + (tail || '')); } }, t * 1000);
  }
  const IDEA = '<span class="pip-idea"><button type="button" data-idea="1">💡 Suggest a feature</button></span>';
  const PLAY = '<span class="pip-idea"><button type="button" class="pip-play" data-play-game="1">🎮 Play Pip’s Adventure</button></span>';
  function tip(fromClick) {
    stopAct(); clearTimeout(wanderT); clearTimeout(homeT);
    const tail = fromClick ? (D.game ? PLAY : '') + (D.req ? IDEA : '') : '';
    if (!D.deals.length) { busy = true; talk((fromClick ? 'No bargains right now. Prices look fair tonight, so keep your gold in your pouch.'
        : 'Quiet night at the market. Nothing ' + D.min + '% under its usual weekly price yet.') + tail); homeT = setTimeout(goHome, tail ? 10000 : 7000); return; }
    const d = D.deals[nth++ % D.deals.length];
    busy = true;
    const row = visibleRow(d.id);
    if (row) pointAt(row, d, tail); else { clearSpot(); talk(dealText(d, true) + tail); }
    homeT = setTimeout(goHome, 11000);
  }
  // ---- feature requests: a little form in Pip's speech bubble ----
  const ideaSent = () => { try { return localStorage.getItem('foreverah-pip-idea-sent') === '1'; } catch (e) { return false; } };
  const savedName = () => { try { return localStorage.getItem('foreverah-pip-name') || ''; } catch (e) { return ''; } };
  function openForm() {
    if (!D.req) return;
    stopAct(); clearSpot(); clearTimeout(homeT); clearTimeout(wanderT); busy = true;
    talk(`<form class="pip-form" novalidate>
      <label for="pip-idea-text">What should the market add or fix?</label>
      <textarea id="pip-idea-text" name="text" maxlength="1000" placeholder="A new tab, an item to track, something that bugs you…"></textarea>
      <input name="name" maxlength="40" autocomplete="nickname" placeholder="Your name (optional)" value="${esc(savedName())}">
      <input name="website" class="pip-hp" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="pip-row"><button type="submit">Give it to Pip</button><button type="button" data-cancel="1">Never mind</button><span class="pip-count">0/1000</span></div>
      <span class="pip-msg" role="status"></span></form>`);
    asking = true; bubble.classList.add('asking');
    const f = say.querySelector('form'), ta = f.elements.text, count = f.querySelector('.pip-count');
    ta.addEventListener('input', () => { count.textContent = ta.value.length + '/1000'; });
    f.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeForm(); } });
    f.addEventListener('submit', e => { e.preventDefault(); send(f); });
    setTimeout(() => { try { ta.focus({ preventScroll: true }); } catch (e) { ta.focus(); } }, calm ? 0 : 120);
  }
  function closeForm() { asking = false; bubble.classList.remove('asking'); talk('No worries. My satchel’s always open.'); homeT = setTimeout(goHome, 2500); }
  async function send(f) {
    const msg = f.querySelector('.pip-msg'), btn = f.querySelector('button[type=submit]');
    const text = f.elements.text.value.trim(), name = f.elements.name.value.trim();
    if (text.length < 5) { msg.textContent = 'A few more words, please? Then I know what to tell the market keeper.'; f.elements.text.focus(); return; }
    btn.disabled = true; msg.textContent = '';
    try { localStorage.setItem('foreverah-pip-name', name); } catch (e) {}
    let url = D.req; while (url.endsWith('/')) url = url.slice(0, -1);
    if (!url.endsWith('/request')) url += '/request';
    let res = null, out = {};
    try {
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, name, page: location.hash.slice(1) || 'home', hp: f.elements.website.value }) });
      out = await res.json().catch(() => ({}));
    } catch (e) { res = null; }
    if (!asking) return;
    if (res && res.ok && out.ok) {
      store('foreverah-pip-idea-sent', '1');
      talk('Got it! Tucked into my satchel for the market keeper. Thank you!');
      homeT = setTimeout(goHome, 4500); return;
    }
    btn.disabled = false;
    const err = out && out.error;
    msg.textContent = err === 'slow_down' ? 'That’s a lot of ideas at once! Try again in an hour.'
      : err === 'full' ? 'My satchel is full for today. Try again tomorrow?'
      : err === 'too_long' ? 'That’s a bit long for my satchel. Can you trim it a little?'
      : 'Hmm, I couldn’t reach the market keeper. Try again in a bit?';
  }
  function offerGame() {   // once per visit, when the page opens: Pip asks if you want to play his game
    if (!D.game) return;
    try { if (sessionStorage.getItem('foreverah-pip-game-offered')) return; } catch (e) {}
    const tryOffer = n => {
      const blocked = document.querySelector('#intro:not([hidden])') || document.querySelector('.pa:not([hidden])') || busy || doing || root.hidden;
      if (blocked) { if (n < 80) setTimeout(() => tryOffer(n + 1), 1500); return; }
      try { sessionStorage.setItem('foreverah-pip-game-offered', '1'); } catch (e) {}
      stopAct(); clearSpot(); clearTimeout(wanderT); clearTimeout(homeT); busy = true;
      talk('Psst! The forest troll challenged me to a porridge feast: a MILLION spoonfuls! Will you help me hire some helpers?' + PLAY);
      homeT = setTimeout(goHome, 15000);
    };
    setTimeout(() => tryOffer(0), 2600);
  }
  function askForIdeas() {   // now and then, unprompted
    askedOnce = true; busy = true;
    talk('Got an idea for The Night Market? I’m collecting wishes for the market keeper.' + IDEA);
    homeT = setTimeout(goHome, 9000);
  }
  function show(id) {
    const d = D.deals.find(z => String(z.id) === String(id)); if (!d) return;
    if (!d.tab) { goHome(); if (window.openItem) window.openItem(String(d.id)); return; }
    if (location.hash.slice(1) !== d.tab) location.hash = d.tab;
    setTimeout(() => {
      const r = document.querySelector(`section.tab:not([hidden]) tr.item[data-id="${d.id}"]`); if (!r) return;
      r.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
      setTimeout(() => { busy = true; pointAt(r, d); clearTimeout(homeT); homeT = setTimeout(goHome, 12000); }, calm ? 50 : 650);
    }, 120);
  }
  // ---- things Pip does on his own while you browse ----
  const fmt = c => { c = Math.round(c); const g = Math.floor(c / 10000), si = Math.floor(c / 100) % 100, co = c % 100;
    return g ? `${g}g${si ? ' ' + si + 's' : ''}` : si ? `${si}s${co ? ' ' + co + 'c' : ''}` : `${co}c`; };
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const READS = ['Reading <b>The Intelligent Investor</b>. Mr. Market seems moody tonight…',
    'Back to <b>The Intelligent Investor</b>. Buy with a margin of safety, it says. Wise.',
    '<b>The Intelligent Investor</b>, again. Patience beats panic, apparently.',
    'One more chapter of <b>The Intelligent Investor</b>, then back to work.'];
  function next(delay) { clearTimeout(wanderT); if (calm || !D.ambient) return; wanderT = setTimeout(act, delay); }
  function act() {
    if (busy || doing || document.hidden || root.hidden) return next(5000);
    const r = Math.random();
    if (D.req && !askedOnce && !ideaSent() && Math.random() < 0.06) return askForIdeas();
    if (r < 0.38) stroll(); else if (r < 0.66) inspect(); else if (r < 0.82) nap(); else read();
  }
  function stroll() {
    const t = place(8 + Math.random() * (window.innerWidth - W() - 16), floorY(), 70);
    next(t * 1000 + 2500 + Math.random() * 4000);
  }
  function inspect() {
    const rows = [...document.querySelectorAll('section.tab:not([hidden]) tr.item')].filter(r => {
      const b = r.getBoundingClientRect(); return b.top > 90 && b.bottom < window.innerHeight - 110 && D.p[r.dataset.id]; });
    if (!rows.length) return stroll();
    const row = pick(rows), b = row.getBoundingClientRect(), [now, med] = D.p[row.dataset.id];
    const name = (row.querySelector('a') || row.cells[0]).textContent.trim();
    doing = 'inspect'; clearSpot(); spot = row;
    const cell = row.cells[1] ? row.cells[1].getBoundingClientRect() : b;
    const nx = Math.max(8, Math.min(window.innerWidth - W() - 8, cell.right - 4));
    const t = place(nx, Math.max(8, b.top + b.height / 2 - H() * 0.55), 150);
    actT = setTimeout(() => {
      if (doing !== 'inspect') return;
      root.classList.add('inspecting'); row.classList.add('pip-peek');
      let verdict = 'hmm, about usual.';
      if (med) { const q = now / med;
        verdict = q <= 0.85 ? 'that’s cheap!' : q <= 0.97 ? 'a touch under usual.' : q >= 1.25 ? 'pricey tonight…' : q >= 1.08 ? 'a bit dear.' : 'about usual.'; }
      talk(`${esc(name)} at ${fmt(now)}${med ? ` (usually ${fmt(med)})` : ''}… ${verdict}`, true);
      actT = setTimeout(() => { if (doing === 'inspect') { hush(); goHome(); } }, 4200);
    }, t * 1000 + 150);
  }
  function nap() {
    doing = 'nap'; root.classList.add('sitting', 'resting');
    actT = setTimeout(() => { if (doing === 'nap') { stopAct(); next(2500 + Math.random() * 3000); } }, 9000 + Math.random() * 7000);
  }
  function read() {
    doing = 'read'; root.classList.add('sitting', 'reading');
    talk(pick(READS), true);
    setTimeout(() => { if (doing === 'read') hush(); }, 4500);
    actT = setTimeout(() => { if (doing === 'read') { stopAct(); hush(); next(2500 + Math.random() * 3000); } }, 14000 + Math.random() * 8000);
  }
  function poke() {
    clearTimeout(idleT); idleT = setTimeout(() => { if (!busy && !off() && !document.hidden) tip(false); }, D.idle * 1000);
  }
  function wake() {   // the visitor is back: if Pip is pointing, finish the sentence, then stroll home
    poke(); if (busy && spot && !asking) { clearTimeout(homeT); homeT = setTimeout(goHome, 2500); }
  }
  ['mousemove', 'keydown', 'wheel', 'touchstart'].forEach(e => window.addEventListener(e, wake, { passive: true }));
  window.addEventListener('scroll', () => { poke(); if (spot && !asking) goHome(); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden && doing === 'inspect') goHome(); });
  window.addEventListener('resize', () => { if (!busy) place(Math.min(x, window.innerWidth - W() - 8), floorY(), 400); });
  window.addEventListener('hashchange', () => { if (spot && !asking) goHome(); });
  root.querySelector('.pip-body').addEventListener('click', () => {
    if (asking) { const ta = say.querySelector('textarea'); if (ta) ta.focus(); return; }
    if (doing === 'nap') { stopAct(); talk('Huh? Oh! I was just… resting my eyes. Here’s a tip:', true);
      setTimeout(() => tip(true), 1300); return; }
    tip(true); });
  root.querySelector('.pip-x').addEventListener('click', () => { goHome(); root.hidden = true; call.hidden = false; store('foreverah-pip-off', '1'); });
  call.addEventListener('click', () => { store('foreverah-pip-off'); call.hidden = true; start(); talk('Back on my rounds!'); busy = true; homeT = setTimeout(goHome, 3000); });
  document.addEventListener('click', e => {   // "Tell Pip an idea" in the What's new intro
    if (!D.req || !e.target.closest('[data-pip-idea]')) return;
    if (root.hidden) { store('foreverah-pip-off'); call.hidden = true; start(); }
    setTimeout(openForm, root.classList.contains('ready') ? 600 : 1700);   // after the intro has closed and Pip has walked in
  });
  say.addEventListener('click', e => {
    const b = e.target.closest('[data-show]'); if (b) return show(b.dataset.show);
    if (e.target.closest('[data-idea]')) return openForm();
    if (e.target.closest('[data-play-game]')) return goHome();
    if (e.target.closest('[data-cancel]')) return closeForm();
  });
  function start() {
    root.hidden = false;
    x = -80; y = floorY(); root.style.transform = `translate(${x}px, ${y}px)`;
    requestAnimationFrame(() => { root.classList.add('ready'); place(24 + Math.random() * 120, floorY(), 80); });
    next(4000 + Math.random() * 3000); poke(); offerGame();
  }
  if (off()) call.hidden = false; else setTimeout(start, 1500);
})();
"""
