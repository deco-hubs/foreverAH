"""Pip, the night-market fox: a small original mascot that wanders along the bottom of the page.

When the visitor goes idle, Pip walks up to an item that is trading well below its
7-day average and points at it (or, if the row isn't on screen, offers to show it).
Click Pip for the next tip. The × in the speech bubble sends Pip home (remembered per
browser in localStorage `foreverah-pip-off`); the lantern button brings Pip back.

Settings under [mascot] in config.toml. Original art only (CSS + inline SVG).
Like intro.py, CSS and JS are plain strings (no doubled braces).
"""
import html
import json
import statistics as st
from datetime import timedelta

from .stats import gold

DEFAULTS = {
    "enabled": True,
    "idle_seconds": 25,     # how long without mouse/keys/scroll before Pip points at a deal
    "min_discount": 15,     # % under the 7-day median market value to count as a deal
    "min_listed": 10,       # ignore items with fewer units listed right now
}


def settings(cfg):
    s = dict(DEFAULTS)
    s.update(cfg.get("mascot", {}))
    return s


def _slug(text):
    return "".join(ch if ch.isalnum() else "-" for ch in text.lower()).strip("-")


def deals(cfg, hist, now, tr, whale_events=()):
    """Items listed now at least `min_discount`% under their 7-day median market value, best first."""
    s = settings(cfg)
    watch = {i["id"] for i in cfg.get("investment", [])}
    avoid = {i["id"] for i in cfg.get("avoid", [])}
    dumped = {e["id"] for e in whale_events if e["kind"] == "dump" and e["t"] >= now - timedelta(days=3)}
    out = []
    for item in cfg["items"]:
        iid, rows = item["id"], hist.get(item["id"], [])
        if not rows or rows[-1][0] != now or rows[-1][3] < s["min_listed"]:
            continue
        if tr.get(iid, {}).get("erratic"):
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
        out.append({"id": iid, "name": item["name"], "tab": _slug(item.get("category", "Other")),
                    "price": gold(price), "avg": gold(avg), "off": round(off), "note": note})
    out.sort(key=lambda d: -d["off"])
    return out[:10]


_FOX = """<svg viewBox="0 0 64 76" class="pip-svg" aria-hidden="true">
<ellipse cx="32" cy="73" rx="16" ry="2.5" fill="#000" opacity=".35"/>
<path class="pip-tail" d="M18 54C4 52 2 34 10 28C11 38 16 44 24 46Z" fill="#e0782c"/>
<path d="M10 28C7 31 6 35 7 38C9 34 11 32 13 31Z" fill="#f6efe2"/>
<g class="pip-leg l1"><rect x="23" y="60" width="6" height="11" rx="2.5" fill="#3a2a1e"/></g>
<g class="pip-leg l2"><rect x="35" y="60" width="6" height="11" rx="2.5" fill="#3a2a1e"/></g>
<path d="M20 42h24l4 21H16z" fill="#2f6b5a" stroke="#e2b048" stroke-width="1.2"/>
<path d="M32 42v21" stroke="#e2b048" stroke-width="1"/>
<circle cx="35" cy="49" r="1.3" fill="#e2b048"/><circle cx="35" cy="55" r="1.3" fill="#e2b048"/>
<path d="M22 42q10 6 20 0" fill="none" stroke="#e2b048" stroke-width="2.4" stroke-linecap="round"/>
<g class="pip-arm"><path d="M44 45l8 6" stroke="#2f6b5a" stroke-width="5" stroke-linecap="round"/>
  <circle cx="53" cy="52" r="2.6" fill="#e0782c"/>
  <g class="pip-lantern"><path d="M53 54v3" stroke="#e2b048" stroke-width="1"/>
  <rect x="49.5" y="57" width="7" height="9" rx="2" fill="#ffd36a" stroke="#9c6d16" stroke-width="1"/>
  <circle cx="53" cy="61.5" r="6" fill="#ffd36a" opacity=".25" class="pip-glow-ball"/></g></g>
<path d="M20 45l-6 7" stroke="#2f6b5a" stroke-width="5" stroke-linecap="round"/><circle cx="13.5" cy="52.5" r="2.6" fill="#e0782c"/>
<path d="M16 9l9 9h14l9-9 1 14c2 10-6 20-17 20S14 33 15 23z" fill="#e0782c"/>
<path d="M18 12l5 6M46 12l-5 6" stroke="#7a3412" stroke-width="2.4" stroke-linecap="round"/>
<path d="M21 31c3 7 8 10 11 10s8-3 11-10c-4 2-7 2-11 2s-7 0-11-2z" fill="#f6efe2"/>
<g class="pip-eyes"><ellipse cx="25.5" cy="26" rx="2" ry="2.6" fill="#1a1410"/><ellipse cx="38.5" cy="26" rx="2" ry="2.6" fill="#1a1410"/>
<circle cx="26.2" cy="25" r=".7" fill="#fff"/><circle cx="39.2" cy="25" r=".7" fill="#fff"/></g>
<path d="M30 33h4l-2 2.4z" fill="#1a1410"/>
<path d="M29 37q3 2 6 0" fill="none" stroke="#1a1410" stroke-width="1" stroke-linecap="round"/>
<path d="M20 30q-3 1-5 0M44 30q3 1 5 0" stroke="#f6efe2" stroke-width=".8"/>
</svg>"""


def html_block(cfg, deal_list):
    s = settings(cfg)
    if not s["enabled"]:
        return ""
    data = json.dumps({"deals": deal_list, "idle": int(s["idle_seconds"]), "min": s["min_discount"]},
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
}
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
  let x = 0, y = 0, busy = false, idleT = null, wanderT = null, homeT = null, nth = 0, spot = null;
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
  function clearSpot() { if (spot) { spot.classList.remove('pip-spot'); spot = null; } root.classList.remove('pointing'); }
  function talk(htmlText) { say.innerHTML = htmlText; bubble.hidden = false; }
  function hush() { bubble.hidden = true; }
  function goHome() { clearSpot(); hush(); busy = false;
    place(Math.max(8, Math.min(x, window.innerWidth - W() - 8)), floorY(), 160); }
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
  function pointAt(row, d) {
    clearSpot(); spot = row; row.classList.add('pip-spot');
    const b = row.getBoundingClientRect();
    const nx = Math.max(8, Math.min(window.innerWidth - W() - 8, b.left + Math.min(b.width * 0.42, 330)));
    const ny = Math.max(8, Math.min(floorY(), b.top - H() + 6));
    const t = place(nx, ny, 220);
    setTimeout(() => { root.classList.add('pointing'); talk(dealText(d, false)); }, t * 1000);
  }
  function tip(fromClick) {
    if (!D.deals.length) { busy = true; talk(fromClick ? 'No bargains right now. Prices look fair tonight, so keep your gold in your pouch.'
        : 'Quiet night at the market. Nothing ' + D.min + '% under its usual weekly price yet.'); homeT = setTimeout(goHome, 7000); return; }
    const d = D.deals[nth++ % D.deals.length];
    busy = true; clearTimeout(homeT);
    const row = visibleRow(d.id);
    if (row) pointAt(row, d); else { clearSpot(); talk(dealText(d, true)); }
    homeT = setTimeout(goHome, 11000);
  }
  function show(id) {
    const d = D.deals.find(z => String(z.id) === String(id)); if (!d) return;
    if (location.hash.slice(1) !== d.tab) location.hash = d.tab;
    setTimeout(() => {
      const r = document.querySelector(`section.tab:not([hidden]) tr.item[data-id="${d.id}"]`); if (!r) return;
      r.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
      setTimeout(() => { busy = true; pointAt(r, d); clearTimeout(homeT); homeT = setTimeout(goHome, 12000); }, calm ? 50 : 650);
    }, 120);
  }
  function wander() {
    clearTimeout(wanderT);
    wanderT = setTimeout(() => { if (!busy && !document.hidden) place(8 + Math.random() * (window.innerWidth - W() - 16), floorY(), 70); wander(); },
      calm ? 1e9 : 7000 + Math.random() * 9000);
  }
  function poke() {
    clearTimeout(idleT); idleT = setTimeout(() => { if (!busy && !off() && !document.hidden) tip(false); }, D.idle * 1000);
  }
  function wake() {   // the visitor is back: if Pip is pointing, finish the sentence, then stroll home
    poke(); if (busy && spot) { clearTimeout(homeT); homeT = setTimeout(goHome, 2500); }
  }
  ['mousemove', 'keydown', 'wheel', 'touchstart'].forEach(e => window.addEventListener(e, wake, { passive: true }));
  window.addEventListener('scroll', () => { poke(); if (spot) goHome(); }, { passive: true });
  window.addEventListener('resize', () => { if (!busy) place(Math.min(x, window.innerWidth - W() - 8), floorY(), 400); });
  window.addEventListener('hashchange', () => { if (spot) goHome(); });
  root.querySelector('.pip-body').addEventListener('click', () => tip(true));
  root.querySelector('.pip-x').addEventListener('click', () => { goHome(); root.hidden = true; call.hidden = false; store('foreverah-pip-off', '1'); });
  call.addEventListener('click', () => { store('foreverah-pip-off'); call.hidden = true; start(); talk('Back on my rounds!'); busy = true; homeT = setTimeout(goHome, 3000); });
  say.addEventListener('click', e => { const b = e.target.closest('[data-show]'); if (b) show(b.dataset.show); });
  function start() {
    root.hidden = false;
    x = -80; y = floorY(); root.style.transform = `translate(${x}px, ${y}px)`;
    requestAnimationFrame(() => { root.classList.add('ready'); place(24 + Math.random() * 120, floorY(), 80); });
    wander(); poke();
  }
  if (off()) call.hidden = false; else setTimeout(start, 1500);
})();
"""
