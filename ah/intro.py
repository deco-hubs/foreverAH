"""One-time "what's new" intro animation for the dashboard.

Shown automatically the first time a browser opens the page after a new
VERSION (remembered in localStorage), and replayable from the "What's new"
button in the header. Original artwork only: CSS coins, an SVG ring and
sparks drawn here, no Blizzard art. Respects prefers-reduced-motion.

To announce a future release, add a dict to RELEASES (newest last). A release with `needs`
is only announced once that setting is on (so friends aren't told about a button they can't
see yet); until then the page keeps showing the previous release.
This module returns plain strings (no f-string braces to escape) that
site.py drops into the page.
"""
import html

RELEASES = [
    {"version": "2.1",
     "title": "Meet Pip, and watch out for whales",
     "subtitle": "The Night Market has a new helper and a new lookout.",
     "features": [
        ("✦", "Meet Pip", "A little fox merchant now wanders the market. Stop scrolling for a moment and Pip will point you to items trading well under their usual weekly price. Click Pip for a tip."),
        ("❖", "Whale watch", "Big buyouts and dumps are spotted automatically. A whale swims into a banner and spouts gold when one happens."),
        ("✧", "Whale badges", "Items a whale just moved get a badge, and the Trends tab lists every sighting from the last 30 days."),
        ("◈", "Pip on or off", "Click the × in Pip's speech bubble to send Pip home; the lantern in the corner brings Pip back."),
     ],
     "cta_tab": "trends", "cta_label": "Open the Trends tab"},
    {"version": "2.2", "date": "15 Dec",
     "title": "Search the whole market",
     "title_requests": "Pip takes requests",
     "subtitle": "Every item on the auction house now has a price history and its own page.",
     "features": [
        # `needs = "requests"`: only shown once Pip's request box is switched on (and then the intro plays once more)
        {"needs": "requests", "ico": "✦", "t": "Suggest a feature", "d": "Click Pip and choose “Suggest a feature”. Write your idea, add your name if you like, and Pip carries it to the market keeper."},
        {"ico": "❖", "t": "Search everything", "d": "Press / to search every item on the auction house, about 2 000 of them, not only the ones on the tabs."},
        {"ico": "✧", "t": "Item pages", "d": "Click any item name for a big chart, its cheapest and dearest hours, its vendor price and what it's used for."},
        {"ico": "◈", "t": "BoE gear and books", "d": "Rare and epic armour and weapons, and the Dire Maul books, are priced hourly, with each random-suffix variant listed."},
        {"ico": "✦", "t": "Today's moves", "d": "The Investments tab now opens with a short list of what to sell, buy or wait on today."},
        {"ico": "❖", "t": "Pip keeps busy", "d": "Between tips Pip strolls, checks prices with a magnifying glass, naps and reads. Click a napping Pip to wake him."},
        {"unless": "requests", "ico": "✧", "t": "Buying rushes", "d": "When lots of buyers clear the market at once, typically on raid night, Whale watch shows it as one rush, not as whales."},
     ],
     "cta_tab": "investments", "cta_label": "Take a look",
     "cta_requests": "Tell Pip an idea",
     # the full log since v2.0, shown folded under the cards
     "log": [
        ("requests", "Pip takes feature requests: click Pip and choose “Suggest a feature”."),
        (None, "Search box (press /) for every item on the auction house, with arrow keys and Enter."),
        (None, "Item pages: price, lowest buyout, listings, a large chart, trend and supply, the item's cheapest and dearest hours, vendor price (and whether the vendor beats the auction house) and common uses. Ctrl-click a name to open Wowhead instead."),
        (None, "Every commodity on the auction house is recorded hourly, not just the ones on the tabs."),
        (None, "Rare, epic and legendary BoE armour and weapons are recorded, with a Variants table on each item page."),
        (None, "Dire Maul class books, Foror's Compendium and the librams are recorded too."),
        (None, "Item icons next to item names."),
        (None, "Whale watch and Pip's deals cover every material on the auction house."),
        (None, "Buying rushes are grouped as one row, and the Whale watch table is shorter."),
        (None, "Investments: a Today's moves table at the top, and items changed by the Dec 11 flask hotfix are priced from the hotfix on."),
        (None, "Crafting: shopping lists priced live, with buy now and wait flags."),
        (None, "Pip strolls, inspects prices, naps and reads between tips."),
        (None, "A coin-stack icon for the browser tab and phone home screens."),
        (None, "Shorter pages: columns without enough history and long lists are folded away, and a misaligned table on phones is fixed."),
     ]},
    {"version": "2.3", "date": "15 Dec",
     "title": "Pip's Adventure",
     "subtitle": "A little pixel-art game: help Pip carry his gold home.",
     "features": [
        {"ico": "✦", "t": "Porridge duel", "d": "Out-eat a shaggy forest troll: 100 spoonfuls, as fast as you can."},
        {"ico": "❖", "t": "Ice fishing", "d": "Tug-of-war with Stonescale Eels while the Santa elves throw snowballs and sneak eels from your bucket."},
        {"ico": "✧", "t": "Goblin bonk", "d": "Bonk greedy goblins with Pip's magnifying glass. Leave the wooden decoys alone!"},
        {"ico": "◈", "t": "High scores", "d": "The fastest total time wins. Rumour has it there are five secret coins along the way…"},
     ],
     "cta_game": True, "cta_label": "Play Pip's Adventure",
     "log": [
        (None, "Pip's Adventure: a pixel-art side-scroller with three levels, an ending and chiptune music. Start it from Pip or the Play button at the top."),
        (None, "Level 1: a porridge-eating duel against a forest troll."),
        (None, "Level 2: ice fishing against the Santa elves, with tug-of-war reeling, snowballs, eel thieves and tangled lines."),
        (None, "Level 3: goblin whack-a-mole with eight holes and wooden decoys."),
        (None, "Walk, jump and explore between the levels. Five secret coins are hidden along the way."),
        (None, "Shared high scores: the fastest time wins. Works with keyboard, mouse and touch."),
        (None, "Pip asks if you want to play when you open the page."),
     ]},
    {"version": "2.4", "date": "16 Dec",
     "title": "Troll's Porridge Feast",
     "subtitle": "The troll is back, and this time he wants a billion spoonfuls of Christmas rice porridge.",
     "features": [
        {"ico": "✦", "t": "A billion spoonfuls", "d": "Race the troll to 1,000,000,000 spoonfuls from one giant shared bowl of rice porridge with cinnamon, sugar and butter, carrying it over to your own community bowl. Click to scoop, then hire helpers who scoop for you."},
        {"ico": "❖", "t": "Twelve helpers", "d": "From Helpful Spoons and Small elves up through Brunost Barons, Waffle Wizards, the Bestemor Brigade and the Umami Excavator… to God Santa himself."},
        {"ico": "✧", "t": "Things to click", "d": "Butter pats, elf sleds, magpies, lumpy porridge to stir, northern lights, and a hidden almond for the marzipan pig. And stop the troll's tricks: elf raids, bowl grabs and flying lutefisk."},
        {"ico": "◈", "t": "Feast board", "d": "The fastest time to a billion wins. Your feast saves itself, so you can come back to it later."},
     ],
     "cta_game": True, "cta_label": "Start the feast",
     "log": [
        (None, "Troll's Porridge Feast: level 1 is now a Christmas Eve race against the troll to eat a billion spoonfuls of rice porridge, with helpers to buy and the troll buying his own."),
        (None, "Twelve helpers for Pip: Helpful Spoon, Small elf, Lunch Warrior, Cantina Champion, Brunost Baron, Destined Cuisine, Waffle Wizard, Fjordland Production Facility, Bestemor Brigade, Umami Excavator, Xtreme Cinnamon Shaker and God Santa."),
        (None, "Eleven for the troll: Devils, Keto-Enjoyers, Komle-Haters, Porridge Deniers, Smoothie Snobs, Poke-Bowl Demons, Avocado Toasters, Juice Cleansers, Gluten Ghosts, Oat-Milk Overlords and the Lutefisk Kraken."),
        (None, "Every helper is shown running, flying or floating scoops from the shared bowl to its side's community bowl. Each one costs a bit more than the last, and spending porridge never sets you back."),
        (None, "Pip's painted Fjordland bowl and the troll's mossy stone bowl fill up as each side eats, heaped high with butter at the end, and the shared bowl runs dry as the race ends."),
        (None, "Two upgrades per helper double how fast they eat. Helpful Spoon upgrades make your own spoon bigger, and every spoonful you eat by hand grows with your helpers."),
        (None, "Something happens every 20 seconds or so: catch a butter pat (spoon ×7), click the elf sled for a present, shoo the magpie, stir the lumps out of your bowl for a big helping, catch falling stars under the northern lights, and find the hidden almond to win the marzipan pig (miss it and the troll gets it)."),
        (None, "The troll plays dirty: click his sneaky elves before they steal your porridge, pull the bowl back when he grabs it, and fling his lutefisk back into his bowl. Fall too far behind and he gets a second wind."),
        (None, "A snowy Christmas Eve in the clearing: snow falls and the pines and peaks are dusted white."),
        (None, "Pip's tips: now and then Pip names the helper or upgrade that pays for itself soonest. Buy Pip's pick while it glows for a bonus."),
        (None, "A golden bowl pops up now and then: click it for a lucky lump of porridge or a porridge frenzy."),
        (None, "Buy God Santa and the God Santa Investor joins the feast in person."),
        (None, "The feast saves itself and pauses when you leave the game, so it can be finished over several visits."),
        (None, "A new title screen: play the feast, the full adventure, or jump straight to ice fishing or goblin bonk."),
        (None, "The feast board ranks the fastest time to a billion. The old adventure high scores are retired."),
        (None, "Keys 1 to 9, 0, - and = buy helpers and G grabs the golden bowl, and on phones the shop sits under the game."),
     ]},
    {"version": "2.5", "date": "20 Dec",
     "title": "The Tier 0.5 tab",
     "subtitle": "The whole dungeon set 2 quest chain, priced live from the auction house.",
     "features": [
        {"ico": "✦", "t": "Total from scratch", "d": "See what the full Tier 0.5 chain costs at today's prices: every material plus the raw gold you hand in, stage by stage."},
        {"ico": "❖", "t": "Every quest listed", "d": "All 29 quests in order, with each material's price now, its usual price, a buy-now or wait hint, and what to farm instead of buy."},
        {"ico": "✧", "t": "What's left", "d": "Finished quests are ticked off, so you can also see what's still to pay and which quest is next."},
        {"ico": "◈", "t": "Cost over time", "d": "A 14-day chart shows whether the chain is getting cheaper or dearer."},
     ],
     "cta_tab": "tier-0-5", "cta_label": "Open the Tier 0.5 tab",
     "log": [
        (None, "New Tier 0.5 tab: the dungeon set 2 quest chain with every material and raw gold hand-in, the total from scratch, what's left to pay, and a 14-day cost chart."),
        (None, "The Blacksmithing tab is gone to make room. Its items are still searchable and keep their item pages."),
        (None, "Investment signals reworked: buys are judged against the last two weeks' going rate, and falling items say wait."),
        (None, "Grey (poor quality) items are left out of search and the price history."),
        (None, "Fel Hide, the new Forever leather, has a row on the Cloth/Leather tab."),
     ]},
    {"version": "2.6", "date": "21 Dec",
     "title": "Pip's Adventure, redrawn",
     "subtitle": "The same game in a proper Christmas coat: every place Pip visits has new pixel art.",
     "features": [
        {"ico": "✦", "t": "A snowy Christmas Eve", "d": "The forest, the frozen lake, the goblin tunnel and the Night Market have new skies, mountains, pines and falling snow."},
        {"ico": "❖", "t": "Northern lights", "d": "Shimmering curtains of light over the lake, mirrored in the ice, and over the feast when they appear."},
        {"ico": "✧", "t": "Light in the dark", "d": "Lanterns, crystals, windows and the fireplace glow, and Pip's own lantern lights his way through the tunnel."},
        {"ico": "◈", "t": "Home for Christmas", "d": "Pip's family has hung up stockings and decorated the tree."},
     ],
     "cta_game": True, "cta_label": "Play Pip's Adventure",
     "log": [
        (None, "Pip's Adventure: new backgrounds for all three levels, the Night Market street, Pip's home and the feast clearing."),
        (None, "Logs, boulders, the climbing tree, igloo, snowman, crates, stalagmites and cracks in the ice are redrawn and easier to spot."),
        (None, "Pip blinks, wags his tail and kicks up snow as he walks, and everyone has a shadow."),
        (None, "The troll has a full head of hair again, and a furrier arm when he grabs the bowl."),
        (None, "Speech bubbles no longer slide out of the picture."),
        (None, "The level layouts, rules and feast board are unchanged, and saved feasts carry on."),
     ]},
    {"version": "2.7", "date": "27 Dec",
     "title": "The winter-spring plan",
     "subtitle": "Herbs crashed, Hardcore has a date, and the Investments tab has a new plan.",
     "features": [
        {"ico": "✦", "t": "A plan until spring", "d": "Five phases from now to the spring update, with what to buy, when to wait and when to sell."},
        {"ico": "❖", "t": "Live price limits", "d": "The most to pay for each item worth holding, checked against the auction house on every update."},
        {"ico": "✧", "t": "Herbs priced afresh", "d": "Nodes give twice as many herbs since 17 December, so Dreamfoil, Gromsblood and Black Lotus are now judged by prices since then."},
        {"ico": "◈", "t": "New dates", "d": "Hardcore opens on 4 February. The roadmap also has the January podcast, the update preview and the end of squid season."},
     ],
     "cta_tab": "investments", "cta_label": "See the plan",
     "log": [
        (None, "Investments tab: a winter-spring plan with five phases and live price limits."),
        (None, "Watchlist: Greater Eternal Essence and Nexus Crystal are in. Death Lotus, Golden Sansam, Mountain Silversage, Icecap, Elemental Fire and Large Raw Mightfish moved to Not a bet right now, with Felcloth and Arcane Crystal added there and Golden Pearl dropped."),
        (None, "Winter Squid is now watched for the end of its fishing season instead of as something to sell."),
        (None, "Roadmap: Hardcore's confirmed date, the 17 December herb change, the January podcast, the spring preview and squid season."),
        (None, "Correction: the buy signal was re-tested on more data and is much weaker than first stated. How the signals work has the new numbers."),
     ]},
]
# Earlier releases' changes, for the folded log (the 2.1 cards above stay as they were announced).
EARLIER_LOG = [
    ("2.1", "13 Dec", [
        "Pip the market fox points at deals when you sit idle; click him for a tip.",
        "Whale watch: big buyouts and dumps, with an alert banner, item badges and a table on the Trends tab.",
        "Trends tab: switch between 1, 7, 14 and 30-day windows.",
        "The site is now The Night Market. Investments opens first with Trends beside it, the tab bar scrolls sideways, and trend rows open their price chart.",
        "Price updates retry when Blizzard's servers hiccup.",
    ]),
]


def release(cfg=None):
    """The newest release, with the parts that depend on settings filled in.

    `key` is what the browser remembers: it changes when Pip's request box is switched on, so the
    intro plays once more then and friends hear about it."""
    m = (cfg or {}).get("mascot", {})
    have = {"requests"} if m.get("enabled", True) and str(m.get("requests_url") or "").strip() else set()
    r = dict(RELEASES[-1])
    feats = r["features"]
    if feats and isinstance(feats[0], dict):
        feats = [(f["ico"], f["t"], f["d"]) for f in feats
                 if f.get("needs") in (None, *have) and f.get("unless") not in have]
    r["features"] = feats
    req = "requests" in have and any(f.get("needs") == "requests" for f in RELEASES[-1]["features"] if isinstance(f, dict))
    r["key"] = r["version"] + ("+requests" if req else "")
    if req:
        r["title"] = r.get("title_requests", r["title"])
        r["cta_pip"], r["cta_label"] = True, r.get("cta_requests", r["cta_label"])
    log = [("v" + x["version"], x.get("date", ""), [t for need, t in x.get("log", []) if need in (None, *have)]) for x in reversed(RELEASES)]
    log += [("v" + v, d, lines) for v, d, lines in EARLIER_LOG]
    r["log_html"] = "".join(
        f'<h4>{html.escape(v)}<span>{html.escape(d)}</span></h4><ul>' + "".join(f"<li>{html.escape(t)}</li>" for t in lines) + "</ul>"
        for v, d, lines in log if lines)
    return r


def button_html(cfg=None):
    """The small replay button placed in the header."""
    return (f'<button type="button" class="whatsnew" data-intro-open aria-haspopup="dialog">'
            f'<span aria-hidden="true">✦</span> What\'s new in v{html.escape(release(cfg)["version"])}</button>')


def overlay_html(cfg=None):
    r = release(cfg)
    feats = "".join(
        f'<li style="--i:{i}"><span class="ix-ico" aria-hidden="true">{ico}</span>'
        f'<b>{html.escape(t)}</b><span>{html.escape(d)}</span></li>'
        for i, (ico, t, d) in enumerate(r["features"]))
    v = html.escape(r["version"])
    # The main button opens a tab, or (cta_pip) closes the intro and opens Pip's request form.
    go = (f'<button type="button" class="ix-go" data-intro-close data-play-game>{html.escape(r["cta_label"])}</button>' if r.get("cta_game")
          else f'<button type="button" class="ix-go" data-intro-close data-pip-idea>{html.escape(r["cta_label"])}</button>' if r.get("cta_pip")
          else f'<a class="ix-go" href="#{html.escape(r["cta_tab"])}" data-intro-close>{html.escape(r["cta_label"])}</a>')
    return """
<div id="intro" class="ix" role="dialog" aria-modal="true" aria-labelledby="ix-title" hidden data-version="__KEY__">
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
    __LOG__
    <div class="ix-actions">
      __GO__
      <button type="button" class="ix-skip" data-intro-close>Close</button>
    </div>
  </div>
</div>""".replace("__KEY__", html.escape(r["key"])).replace(
        "__LOG__", f'<details class="ix-log"><summary>Everything new since v2.0</summary>{r["log_html"]}</details>' if r.get("log_html") else "").replace(
        "__V__", v).replace("__TITLE__", html.escape(r["title"])).replace(
        "__SUB__", html.escape(r["subtitle"])).replace("__FEATS__", feats).replace("__GO__", go)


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
.ix-log { position:relative; margin:14px 0 0; text-align:left; border:1px solid var(--line); border-radius:12px; background:#11151c; }
.ix-log summary { cursor:pointer; padding:9px 12px; color:#f6e6b4; font-family:var(--serif); font-size:14px; list-style:none; }
.ix-log summary::-webkit-details-marker { display:none; }
.ix-log summary::before { content:"▸"; display:inline-block; width:14px; color:var(--accent); transition:transform .2s; }
.ix-log[open] summary::before { transform:rotate(90deg); }
.ix-log summary:focus-visible { outline:2px solid var(--accent); border-radius:12px; }
.ix-log h4 { margin:4px 12px 2px; color:var(--accent); font:600 13px/1.4 system-ui, sans-serif; letter-spacing:.04em; }
.ix-log h4 span { color:var(--muted); font-weight:400; margin-left:8px; }
.ix-log ul { margin:0 0 8px; padding:0 14px 0 30px; color:#cfc5ae; font-size:12.5px; line-height:1.45; }
.ix-log li { margin:3px 0; }
.ix-actions { position:relative; display:flex; gap:10px; justify-content:center; margin-top:20px; flex-wrap:wrap; }
.ix-go { font:inherit; border:0; cursor:pointer; text-decoration:none; font-weight:700; color:#1a1408; padding:10px 18px; border-radius:999px;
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
  .ix.play .ix-log { animation:ixUp .6s ease 2.2s both; }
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
      const f = [...box.querySelectorAll('a, button, summary')]; const i = f.indexOf(document.activeElement);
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
