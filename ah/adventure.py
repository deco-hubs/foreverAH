"""Pip's Adventure on the dashboard (v2.3; v2.4 adds the Troll's Porridge Feast).

The game itself lives in ah/game/pip_adventure.js (original pixel art, chiptune, three levels). On every build
`write_asset` copies it to docs/game.js (only when it changed, so git stays quiet), and the page gets:
  - a "Play Pip's Adventure" button in the header (`button_html`),
  - a loader that fetches game.js on first use (prefetched when the browser is idle) and opens the game for any
    element with `data-play-game` (Pip's offer, the What's new button) or the link #play,
  - the shared feast board through Pip's request box (the Cloudflare Worker at [mascot] requests_url + /feast);
    without it the game keeps the board in the browser. (The v2.3 adventure board at /scores is no longer posted to.)
Pip offers a game when the page opens (mascot.py, once per visit). Never mention settings on the page.
"""
import hashlib
import json
from pathlib import Path

SRC = Path(__file__).parent / "game" / "pip_adventure.js"
EEL_ID = 13422   # Stonescale Eel: the game says what ten would fetch at today's price


def write_asset(docs_dir):
    data = SRC.read_bytes()
    out = Path(docs_dir) / "game.js"
    if not out.exists() or out.read_bytes() != data:
        out.write_bytes(data)
    return hashlib.sha1(data).hexdigest()[:10]


def button_html():
    return ('<button type="button" class="play-game" data-play-game aria-haspopup="dialog">'
            '<span aria-hidden="true">🎮</span> Play Pip’s Adventure</button>')


CSS = """
.play-game { margin-top:10px; font:700 13px/1 system-ui, sans-serif; letter-spacing:.03em; color:#1a1408; cursor:pointer;
  padding:10px 16px; border-radius:999px; border:0; background:linear-gradient(180deg, #ffe08a, #e2b048 60%, #b8862a);
  box-shadow:0 3px 0 #7a5410, 0 0 16px #e2b04855; text-shadow:none; }
.play-game:hover, .play-game:focus-visible { box-shadow:0 3px 0 #7a5410, 0 0 24px #e2b048aa; outline:none; filter:brightness(1.06); }
.play-game:active { transform:translateY(2px); box-shadow:0 1px 0 #7a5410; }
@media (max-width:640px) { .play-game { font-size:12px; padding:8px 13px; margin-top:7px; } }
"""


def js(cfg, price_map, version):
    req = str(cfg.get("mascot", {}).get("requests_url") or "").strip().rstrip("/")
    eel = (price_map or {}).get(EEL_ID)
    data = json.dumps({"src": f"game.js?v={version}", "feast": req + "/feast" if req else "",
                       "eel": eel[0] if eel and eel[0] else None}, separators=(",", ":"))
    return """
(() => {   // Pip's Adventure loader
  const C = __DATA__;
  let loading = null;
  function load() {
    if (window.PipAdventure) return Promise.resolve();
    if (!loading) loading = new Promise((ok, no) => { const s = document.createElement('script'); s.src = C.src; s.async = true;
      s.onload = ok; s.onerror = () => { loading = null; no(new Error('load')); }; document.head.appendChild(s); });
    return loading;
  }
  const errText = e => ({ slow_down: 'Lots of scores at once. Try again in a little while.', name: 'Pick another name (2 to 16 letters).',
    odd: 'That feast looks odd, so it wasn’t saved.' }[e] || 'Couldn’t save the score. Try again?');
  const feast = C.feast ? {
    async get() { const r = await fetch(C.feast, { cache: 'no-store' }); const j = await r.json(); if (!r.ok) throw new Error('get'); return j.top || []; },
    async submit(name, ms, extra) {
      const r = await fetch(C.feast, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ name, ms }, extra || {})) });
      const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(errText(j.error)); return j;
    },
  } : undefined;
  window.openPipGame = function () {
    load().then(() => window.PipAdventure.open({ feast, eelPrice: C.eel || undefined }))
      .catch(() => { const b = document.querySelector('.play-game'); if (b) b.textContent = 'Couldn’t load the game. Reload and try again?'; });
  };
  document.addEventListener('click', e => { if (e.target.closest('[data-play-game]')) { e.preventDefault(); window.openPipGame(); } });
  document.addEventListener('pointerover', e => { if (e.target.closest && e.target.closest('[data-play-game]')) load().catch(() => {}); });
  (window.requestIdleCallback || (f => setTimeout(f, 4000)))(() => load().catch(() => {}));
  if (location.hash === '#play') window.openPipGame();
})();
""".replace("__DATA__", data)
