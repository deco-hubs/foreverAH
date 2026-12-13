"""One-time "what's new" intro animation for the dashboard.

Shown automatically the first time a browser opens the page after a new
VERSION (remembered in localStorage), and replayable from the "What's new"
button in the header. Original artwork only: CSS coins, an SVG ring and
sparks drawn here, no Blizzard art. Respects prefers-reduced-motion.

To announce a future release, bump VERSION and edit TITLE / FEATURES.
This module returns plain strings (no f-string braces to escape) that
site.py drops into the page.
"""
import html

VERSION = "2.1"
TITLE = "Meet Pip, and watch out for whales"
SUBTITLE = "The Night Market has a new helper and a new lookout."
FEATURES = [
    ("✦", "Meet Pip", "A little fox merchant now wanders the market. Stop scrolling for a moment and Pip will point you to items trading well under their usual weekly price. Click Pip for a tip."),
    ("❖", "Whale watch", "Big buyouts and dumps are spotted automatically. A whale swims into a banner and spouts gold when one happens."),
    ("✧", "Whale badges", "Items a whale just moved get a badge, and the Trends tab lists every sighting from the last 30 days."),
    ("◈", "Your settings", "Tune both under [mascot] and [whales] in config.toml. Click the × in Pip's speech bubble to send Pip home; the lantern brings Pip back."),
]
CTA_TAB = "trends"   # tab the main button opens
CTA_LABEL = "Open the Trends tab"


def button_html():
    """The small replay button placed in the header."""
    return (f'<button type="button" class="whatsnew" data-intro-open aria-haspopup="dialog">'
            f'<span aria-hidden="true">✦</span> What\'s new in v{html.escape(VERSION)}</button>')


def overlay_html():
    feats = "".join(
        f'<li style="--i:{i}"><span class="ix-ico" aria-hidden="true">{ico}</span>'
        f'<b>{html.escape(t)}</b><span>{html.escape(d)}</span></li>'
        for i, (ico, t, d) in enumerate(FEATURES))
    v = html.escape(VERSION)
    return """
<div id="intro" class="ix" role="dialog" aria-modal="true" aria-labelledby="ix-title" hidden data-version="__V__">
  <div class="ix-backdrop" data-intro-close></div>
  <div class="ix-coins" aria-hidden="true"></div>
  <div class="ix-card">
    <p class="ix-kicker">The night market announces</p>
    <div class="ix-seal">
      <svg class="ix-ring" viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <linearGradient id="ixg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#fff3b8"/><stop offset=".5" stop-color="#e2b048"/><stop offset="1" stop-color="#9c6d16"/>
        </linearGradient>
      </defs>
      <circle class="ix-r1" cx="100" cy="100" r="88"/>
      <circle class="ix-r2" cx="100" cy="100" r="76"/>
      <g class="ix-rays">
        <path d="M100 4v14M100 182v14M4 100h14M182 100h14M32 32l10 10M158 158l10 10M32 168l10-10M158 42l10-10"/>
      </g>
    </svg>
      <h2 id="ix-title" class="ix-ver" aria-label="Version __V__"><span class="ix-shine">v__V__</span></h2>
    </div>
    <p class="ix-title">__TITLE__</p>
    <p class="ix-sub">__SUB__</p>
    <ul class="ix-feats">__FEATS__</ul>
    <div class="ix-actions">
      <a class="ix-go" href="#__TAB__" data-intro-close>__CTA__</a>
      <button type="button" class="ix-skip" data-intro-close>Close</button>
    </div>
  </div>
</div>""".replace("__V__", v).replace("__TITLE__", html.escape(TITLE)).replace(
        "__SUB__", html.escape(SUBTITLE)).replace("__FEATS__", feats).replace("__TAB__", CTA_TAB).replace("__CTA__", html.escape(CTA_LABEL))


CSS = """
.whatsnew { position:absolute; top:14px; right:16px; z-index:2; font:600 12px/1 system-ui, sans-serif; letter-spacing:.04em;
  color:#ffe08a; background:#1c1a14cc; border:1px solid #6a5426; border-radius:999px; padding:7px 12px; cursor:pointer;
  box-shadow:0 0 14px #e2b04833; backdrop-filter:blur(3px); }
.whatsnew:hover, .whatsnew:focus-visible { border-color:var(--accent); box-shadow:0 0 18px #e2b04877; outline:none; }
.ix { position:fixed; inset:0; z-index:1000; display:grid; place-items:center; padding:18px; }
.ix[hidden] { display:none; }
.ix-backdrop { position:absolute; inset:0; background:radial-gradient(800px 520px at 50% 40%, #2a2312f2, #0a0d12f7 70%); }
.ix-coins { position:absolute; inset:0; overflow:hidden; pointer-events:none; }
.ix-coin { position:absolute; top:-40px; border-radius:50%;
  background:radial-gradient(circle at 35% 30%, #fff3b8, #e2b048 55%, #9c6d16); box-shadow:inset 0 -2px 0 rgba(0,0,0,.35), 0 0 10px #e2b04866; }
.ix-coin.s { background:radial-gradient(circle at 35% 30%, #ffffff, #c2c8d2 55%, #7d8592); box-shadow:inset 0 -2px 0 rgba(0,0,0,.35); }
.ix-coin.c { background:radial-gradient(circle at 35% 30%, #ffd1a8, #c27a45 55%, #7c4422); box-shadow:inset 0 -2px 0 rgba(0,0,0,.35); }
.ix-spark { position:absolute; color:#ffe08a; font-size:14px; pointer-events:none; text-shadow:0 0 8px #e2b048; }
.ix-card { position:relative; width:min(560px, 100%); max-height:calc(100vh - 36px); overflow:auto; text-align:center;
  padding:34px 28px 24px; border-radius:20px; border:1px solid #6a5426;
  background:linear-gradient(180deg, #1d1a12, #141820 60%); box-shadow:0 0 0 1px #00000088, 0 30px 80px #000c, 0 0 60px #e2b04833; }
.ix-seal { position:relative; width:210px; height:210px; margin:6px auto 4px; display:grid; place-items:center; }
.ix-ring { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; opacity:.9; overflow:visible; }
.ix-r1, .ix-r2 { fill:none; stroke:url(#ixg); }
.ix-r1 { stroke-width:2; stroke-dasharray:553; } .ix-r2 { stroke-width:1; stroke-dasharray:3 6; opacity:.6; }
.ix-rays path { stroke:#e2b048; stroke-width:2; stroke-linecap:round; fill:none; }
.ix-kicker { position:relative; margin:0; font:600 11px/1 system-ui, sans-serif; letter-spacing:.32em; text-transform:uppercase; color:#b9a77a; }
.ix-ver { position:relative; margin:0; display:block; font-family:var(--serif); font-size:84px; line-height:1; font-weight:700;
  color:#f6e6b4; text-shadow:0 0 30px #e2b04866; }
.ix-shine { background:linear-gradient(100deg, #b8862a 20%, #fff6cf 45%, #e2b048 55%, #b8862a 80%); background-size:250% 100%;
  -webkit-background-clip:text; background-clip:text; color:transparent; }
.ix-title { position:relative; margin:4px 0 0; font-family:var(--serif); font-size:24px; color:#f1dfae; font-variant:small-caps; letter-spacing:.03em; }
.ix-sub { position:relative; margin:6px auto 18px; max-width:420px; color:#cfc5ae; font-size:14px; }
.ix-feats { position:relative; list-style:none; margin:0; padding:0; display:grid; grid-template-columns:1fr 1fr; gap:10px; text-align:left; }
.ix-feats li { background:#11151c; border:1px solid var(--line); border-radius:12px; padding:10px 12px; display:grid; grid-template-columns:auto 1fr; column-gap:8px; }
.ix-feats li b { font-family:var(--serif); color:#f6e6b4; font-size:15px; }
.ix-feats li span:last-child { grid-column:2; font-size:12px; color:var(--muted); line-height:1.4; }
.ix-ico { color:var(--accent); grid-row:span 2; font-size:16px; line-height:1.3; }
.ix-actions { position:relative; display:flex; gap:10px; justify-content:center; margin-top:20px; flex-wrap:wrap; }
.ix-go { text-decoration:none; font-weight:700; color:#1a1408; padding:10px 18px; border-radius:999px;
  background:linear-gradient(180deg, #ffe08a, #e2b048 60%, #b8862a); box-shadow:0 4px 18px #e2b04855, inset 0 1px 0 #fff6; }
.ix-go:hover, .ix-go:focus-visible { box-shadow:0 4px 26px #e2b048aa, inset 0 1px 0 #fff6; outline:none; }
.ix-skip { font:inherit; color:var(--muted); background:transparent; border:1px solid var(--line); border-radius:999px; padding:10px 16px; cursor:pointer; }
.ix-skip:hover, .ix-skip:focus-visible { color:var(--fg); border-color:#6a5426; outline:none; }
@media (max-width:560px) { .ix-card { padding:24px 18px 18px; } .ix-feats { grid-template-columns:1fr; } .ix-ver { font-size:56px; } .ix-seal { width:160px; height:160px; } .ix-title { font-size:20px; } .ix-kicker { letter-spacing:.2em; } }
@media (prefers-reduced-motion: no-preference) {
  .ix.play .ix-backdrop { animation:ixFade .5s ease both; }
  .ix.play .ix-card { animation:ixRise .9s cubic-bezier(.2,1.25,.35,1) .15s both; }
  .ix.play .ix-r1 { animation:ixDraw 1.6s ease-out .35s both; }
  .ix.play .ix-r2 { animation:ixSpin 24s linear infinite; transform-origin:100px 100px; }
  .ix.play .ix-rays { animation:ixRays 1.2s ease-out 1.1s both; transform-origin:100px 100px; }
  .ix.play .ix-kicker { animation:ixUp .6s ease .7s both; }
  .ix.play .ix-ver { animation:ixStamp .9s cubic-bezier(.2,1.6,.4,1) .9s both; }
  .ix.play .ix-shine { animation:ixShine 2.8s ease-in-out 1.6s infinite; }
  .ix.play .ix-title { animation:ixUp .6s ease 1.35s both; }
  .ix.play .ix-sub { animation:ixUp .6s ease 1.5s both; }
  .ix.play .ix-feats li { animation:ixUp .55s ease both; animation-delay:calc(1.7s + var(--i) * .12s); }
  .ix.play .ix-actions { animation:ixUp .6s ease 2.3s both; }
  .ix.play .ix-go { animation:ixUp .6s ease 2.3s both, ixGlow 2.4s ease-in-out 3s infinite; }
  .ix-coin { animation:ixFall var(--d) cubic-bezier(.45,0,.75,1) var(--w) both; }
  .ix-spark { animation:ixBurst .9s ease-out both; }
  .ix.closing { animation:ixOut .35s ease forwards; }
  .whatsnew span { display:inline-block; animation:twinkle 1.6s ease-in-out infinite; }
}
@keyframes ixFade { from { opacity:0; } }
@keyframes ixRise { from { opacity:0; transform:translateY(40px) scale(.9); } }
@keyframes ixDraw { from { stroke-dashoffset:553; } to { stroke-dashoffset:0; } }
@keyframes ixSpin { to { transform:rotate(360deg); } }
@keyframes ixRays { from { opacity:0; transform:scale(.6) rotate(-30deg); } }
@keyframes ixUp { from { opacity:0; transform:translateY(12px); } }
@keyframes ixStamp { 0% { opacity:0; transform:scale(2.4); filter:blur(8px); } 60% { opacity:1; filter:blur(0); } 100% { transform:scale(1); } }
@keyframes ixShine { 0% { background-position:120% 0; } 60%, 100% { background-position:-120% 0; } }
@keyframes ixGlow { 50% { box-shadow:0 4px 30px #e2b048cc, inset 0 1px 0 #fff6; } }
@keyframes ixFall { 0% { opacity:0; transform:translate(0,0) rotateY(0) rotate(0); } 8% { opacity:1; }
  90% { opacity:1; } 100% { opacity:0; transform:translate(var(--x), 110vh) rotateY(900deg) rotate(var(--r)); } }
@keyframes ixBurst { from { opacity:1; transform:translate(0,0) scale(1.2); } to { opacity:0; transform:translate(var(--x), var(--y)) scale(.3) rotate(180deg); } }
@keyframes ixOut { to { opacity:0; transform:scale(1.02); } }
"""

JS = """
(() => {
  const box = document.getElementById('intro'); if (!box) return;
  const KEY = 'foreverah-intro-seen', ver = box.dataset.version;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const store = { get() { try { return localStorage.getItem(KEY); } catch (e) { return null; } },
                  set(v) { try { localStorage.setItem(KEY, v); } catch (e) {} } };
  let lastFocus = null, timers = [];
  const coins = box.querySelector('.ix-coins');
  function rain() {
    if (calm) return;
    coins.innerHTML = '';
    const n = innerWidth < 600 ? 26 : 46;
    for (let i = 0; i < n; i++) {
      const c = document.createElement('i'), size = 10 + Math.random() * 16, r = Math.random();
      c.className = 'ix-coin' + (r < .18 ? ' s' : r < .3 ? ' c' : '');
      c.style.cssText = `left:${Math.random() * 100}%;width:${size}px;height:${size}px;--d:${2.2 + Math.random() * 2.2}s;` +
        `--w:${Math.random() * 1.6}s;--x:${(Math.random() - .5) * 160}px;--r:${(Math.random() - .5) * 720}deg`;
      coins.appendChild(c);
    }
    // a burst of sparks around the version stamp
    timers.push(setTimeout(() => {
      const v = box.querySelector('.ix-ver').getBoundingClientRect(), cx = v.left + v.width / 2, cy = v.top + v.height / 2;
      for (let i = 0; i < 18; i++) {
        const s = document.createElement('span'), a = i / 18 * Math.PI * 2, d = 70 + Math.random() * 90;
        s.className = 'ix-spark'; s.textContent = i % 3 ? '✦' : '✧';
        s.style.cssText = `left:${cx}px;top:${cy}px;--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d}px;animation-delay:${Math.random() * .15}s`;
        coins.appendChild(s);
      }
    }, 1150));
  }
  function open() {
    lastFocus = document.activeElement;
    box.hidden = false; box.classList.remove('closing'); box.classList.remove('play');
    void box.offsetWidth; box.classList.add('play');
    rain();
    document.body.style.overflow = 'hidden';
    timers.push(setTimeout(() => box.querySelector('.ix-go').focus({ preventScroll: true }), calm ? 0 : 2400));
    store.set(ver);
  }
  function close() {
    if (box.hidden) return;
    timers.forEach(clearTimeout); timers = [];
    const done = () => { box.hidden = true; box.classList.remove('closing', 'play'); coins.innerHTML = '';
      document.body.style.overflow = ''; if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true }); };
    if (calm) return done();
    box.classList.add('closing'); setTimeout(done, 340);
  }
  box.querySelectorAll('[data-intro-close]').forEach(el => el.addEventListener('click', close));
  document.querySelectorAll('[data-intro-open]').forEach(el => el.addEventListener('click', open));
  document.addEventListener('keydown', e => {
    if (box.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Tab') {   // keep focus inside the dialog
      const f = [...box.querySelectorAll('a, button')]; const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });
  // first visit for this version, or ?intro / #intro to replay from a link
  const forced = /[?&]intro\\b/.test(location.search) || location.hash === '#intro';
  if (forced && location.hash === '#intro') history.replaceState(null, '', location.pathname + location.search);
  if (forced || store.get() !== ver) open();
})();
"""
