// Pip's request box: a tiny Cloudflare Worker that takes feature requests from The Night Market.
//
//   POST /request   {text, name?, page?, hp?}  from the dashboard (only from ALLOWED_ORIGINS)
//   GET  /admin     the list of requests, behind a password (browser login box; any user name)
//   POST /admin     mark a request done / not done, or delete it (same password)
//   GET  /admin.json  the same list as JSON
//   GET  /scores    Pip's Adventure high scores {top: [{name, ms, coins}]} (v2.3 board; the game no longer posts here)
//   POST /scores    {name, ms, splits: [3 level times], coins}  → {ok, rank, top}
//   GET  /feast     Troll's Porridge Feast board (v2.4): fastest to a billion spoonfuls {top: [{name, ms}]}
//   POST /feast     {name, ms, clicks?}  → {ok, rank, top}
//
// Storage: one KV namespace (binding REQUESTS). Keys: r:<ISO time>:<random> = the request,
// rl:<hashed IP>:<hour> and day:<date> = spam counters that expire on their own.
// No IP addresses are stored, only a salted hash inside the short-lived counter keys.

const MAX_TEXT = 1000, MIN_TEXT = 5, MAX_NAME = 40, MAX_PAGE = 60;
const PER_IP_PER_HOUR = 5, PER_DAY = 50, MAX_STORED = 500, MAX_BODY = 4096;

export default {
  // Price timer (cron in wrangler.toml): GitHub often skips its own scheduled runs, so this starts the price job instead.
  async scheduled(event, env) { await startPriceJob(env); },
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname === '/request') return await handleRequest(req, env);
      if (url.pathname === '/scores') return await handleScores(req, env, 'board');
      if (url.pathname === '/feast') return await handleScores(req, env, 'feast');
      if (url.pathname === '/admin' || url.pathname === '/admin.json') return await handleAdmin(req, env, url);
      if (url.pathname === '/') return new Response("Pip's request box is open.\n", { headers: { 'content-type': 'text/plain; charset=utf-8' } });
      return new Response('Not found\n', { status: 404 });
    } catch (e) {
      console.error(e);
      return json({ ok: false, error: 'server' }, 500, cors(req, env));
    }
  },
};

// ---------- price timer ----------

const PRICE_JOB = 'https://api.github.com/repos/deco-hubs/foreverAH/actions/workflows/update.yml/dispatches';

async function startPriceJob(env) {
  const token = String(env.PRICE_JOB_TOKEN || '').trim();
  if (!token) { console.log('Price timer: no key yet, nothing started.'); return; }
  let result;
  try {
    const r = await fetch(PRICE_JOB, { method: 'POST', body: JSON.stringify({ ref: 'main', inputs: { command: 'fetch' } }),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
                 'Content-Type': 'application/json', 'User-Agent': 'night-market-timer' } });
    result = { ok: r.ok, status: r.status };
  } catch { result = { ok: false, status: 0 }; }
  await env.REQUESTS.put('timer', JSON.stringify({ t: new Date().toISOString(), ...result }));   // shown on /admin
  if (!result.ok) throw new Error(`Price timer: GitHub answered ${result.status}`);   // marks the run as failed in Cloudflare
}

async function timerLine(env) {
  if (!String(env.PRICE_JOB_TOKEN || '').trim()) return 'Price timer: off, waiting for its key (see worker/README.md).';
  const v = JSON.parse((await env.REQUESTS.get('timer')) || 'null');
  if (!v) return 'Price timer: on, first run within 20 minutes.';
  const when = `${v.t.slice(0, 16).replace('T', ' ')} UTC`;
  if (v.ok) return `Price timer: on. Last started the price job ${when}.`;
  return `Price timer: PROBLEM at ${when}, GitHub answered ${v.status || 'nothing'}.${[401, 403, 404].includes(v.status) ? ' The key has probably expired or lacks access: make a new one.' : ''}`;
}

// ---------- public endpoint ----------

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
}

function cors(req, env) {
  const origin = req.headers.get('Origin');
  if (!origin || !allowedOrigins(env).includes(origin)) return {};
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
           'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', 'Vary': 'Origin' };
}

async function handleRequest(req, env) {
  const h = cors(req, env);
  if (!h['Access-Control-Allow-Origin']) return json({ ok: false, error: 'origin' }, 403);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405, h);

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ ok: false, error: 'too_long' }, 413, h);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad_json' }, 400, h); }
  if (!body || typeof body !== 'object') return json({ ok: false, error: 'bad_json' }, 400, h);

  // Honeypot: a hidden field people never see. Bots that fill it get a polite "ok" and nothing is saved.
  if (body.hp) return json({ ok: true }, 200, h);

  const text = clean(body.text, MAX_TEXT + 1, true);
  const name = clean(body.name, MAX_NAME, false);
  const page = clean(body.page, MAX_PAGE, false);
  if (text.length < MIN_TEXT) return json({ ok: false, error: 'too_short' }, 400, h);
  if (text.length > MAX_TEXT) return json({ ok: false, error: 'too_long' }, 400, h);

  const now = new Date(), iso = now.toISOString();
  const day = iso.slice(0, 10), hour = iso.slice(0, 13);
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  const who = (await sha256(`${ip}|${day}|${env.ADMIN_PASSWORD || ''}`)).slice(0, 24);
  const ipKey = `rl:${who}:${hour}`, dayKey = `day:${day}`;
  const [ipCount, dayCount] = (await Promise.all([env.REQUESTS.get(ipKey), env.REQUESTS.get(dayKey)])).map(v => +v || 0);
  if (ipCount >= PER_IP_PER_HOUR) return json({ ok: false, error: 'slow_down' }, 429, h);
  if (dayCount >= PER_DAY) return json({ ok: false, error: 'full' }, 429, h);

  const stored = await env.REQUESTS.list({ prefix: 'r:', limit: MAX_STORED });
  if (stored.keys.length >= MAX_STORED) return json({ ok: false, error: 'full' }, 429, h);

  const key = `r:${iso}:${randomId()}`;
  await env.REQUESTS.put(key, JSON.stringify({ t: iso, text, name, page, done: false }));
  await Promise.all([
    env.REQUESTS.put(ipKey, String(ipCount + 1), { expirationTtl: 3700 }),
    env.REQUESTS.put(dayKey, String(dayCount + 1), { expirationTtl: 2 * 86400 }),
  ]);
  return json({ ok: true }, 200, h);
}

function clean(v, max, multiline) {
  if (typeof v !== 'string') return '';
  let s = v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  if (!multiline) s = s.replace(/\s+/g, ' ');
  s = s.replace(/\n{3,}/g, '\n\n').trim();
  return s.slice(0, max);
}

// ---------- high scores (Pip's Adventure) ----------
// One KV value, "board": the best 100 runs, fastest first. One read per view, one read + write per new score.
// The feast board is the KV value "feast": a feast takes at least 5 minutes and the clock only runs while playing (saved runs resume).
const BOARD_MAX = 100, SCORES_PER_IP_PER_HOUR = 12, MIN_SPLIT = [5000, 30000, 10000], MAX_MS = 3600000;
const FEAST_MIN_MS = 300000, FEAST_MAX_MS = 12 * 3600000, FEAST_MAX_CLICKS_PER_S = 16;

// A failed read throws (and answers "server error") on purpose: treating it as an empty board would let the next score overwrite everyone's.
async function loadBoard(env, key = 'board') { return JSON.parse((await env.REQUESTS.get(key)) || '[]'); }
const publicRow = r => (r.splits ? { name: r.name, ms: r.ms, coins: r.coins } : { name: r.name, ms: r.ms });

async function handleScores(req, env, key) {
  const h = cors(req, env);
  if (req.method === 'OPTIONS') return h['Access-Control-Allow-Origin'] ? new Response(null, { status: 204, headers: h }) : json({ ok: false, error: 'origin' }, 403);
  if (req.method === 'GET') {
    const board = await loadBoard(env, key);
    return json({ top: board.slice(0, 10).map(publicRow) }, 200, { ...h, 'Cache-Control': 'no-store' });
  }
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405, h);
  if (!h['Access-Control-Allow-Origin']) return json({ ok: false, error: 'origin' }, 403);
  const raw = await req.text();
  if (raw.length > 1024) return json({ ok: false, error: 'odd' }, 413, h);
  let b; try { b = JSON.parse(raw); } catch { return json({ ok: false, error: 'odd' }, 400, h); }
  const name = clean(b && b.name, 16, false).replace(/[^\p{L}\p{N} ._'!-]/gu, '').trim();
  if (name.length < 2) return json({ ok: false, error: 'name' }, 400, h);
  const ms = Math.round(+b.ms), splits = Array.isArray(b.splits) ? b.splits.slice(0, 3).map(x => Math.round(+x)) : [];
  const coins = Math.max(0, Math.min(5, Math.round(+b.coins) || 0)), clicks = Math.max(0, Math.round(+b.clicks) || 0);
  if (key === 'feast') {
    // plausibility: at least 5 minutes, under 12 hours of play, and no faster clicking than the game allows
    if (!(ms >= FEAST_MIN_MS && ms <= FEAST_MAX_MS) || clicks > ms / 1000 * FEAST_MAX_CLICKS_PER_S) return json({ ok: false, error: 'odd' }, 400, h);
  } else {
    // plausibility: three level times that add up to the total, each at least what a perfect run needs
    const sum = splits.reduce((a, x) => a + x, 0);
    if (!(ms > 0 && ms <= MAX_MS) || splits.length !== 3 || splits.some((x, i) => !(x >= MIN_SPLIT[i])) || Math.abs(sum - ms) > 2000) return json({ ok: false, error: 'odd' }, 400, h);
  }

  const iso = new Date().toISOString(), hour = iso.slice(0, 13);
  const who = (await sha256(`${req.headers.get('CF-Connecting-IP') || 'unknown'}|${iso.slice(0, 10)}|${env.ADMIN_PASSWORD || ''}`)).slice(0, 24);
  const rlKey = `srl:${who}:${hour}`, n = +(await env.REQUESTS.get(rlKey)) || 0;
  if (n >= SCORES_PER_IP_PER_HOUR) return json({ ok: false, error: 'slow_down' }, 429, h);
  await env.REQUESTS.put(rlKey, String(n + 1), { expirationTtl: 3700 });

  const board = await loadBoard(env, key);
  const row = key === 'feast' ? { id: randomId(), name, ms, clicks, t: iso } : { id: randomId(), name, ms, coins, splits, t: iso };
  board.push(row); board.sort((a, c) => a.ms - c.ms || a.t.localeCompare(c.t));
  const rank = board.indexOf(row) + 1;
  if (rank <= BOARD_MAX) await env.REQUESTS.put(key, JSON.stringify(board.slice(0, BOARD_MAX)));
  return json({ ok: true, rank, top: board.slice(0, 10).map(publicRow) }, 200, h);
}

// ---------- admin ----------

async function handleAdmin(req, env, url) {
  if (!env.ADMIN_PASSWORD || !(await authorised(req, env))) {
    return new Response('Password needed.\n', { status: 401,
      headers: { 'WWW-Authenticate': 'Basic realm="Pip\'s request box", charset="UTF-8"', 'content-type': 'text/plain; charset=utf-8' } });
  }
  if (req.method === 'POST') {
    // Only accept form posts from this admin page itself (blocks other sites from posting with your login).
    const origin = req.headers.get('Origin');
    if (origin && origin !== url.origin) return new Response('Forbidden\n', { status: 403 });
    const form = await req.formData();
    const key = String(form.get('key') || ''), action = String(form.get('action') || '');
    if (action === 'delscore') { const board = (await loadBoard(env)).filter(r => r.id !== key); await env.REQUESTS.put('board', JSON.stringify(board)); }
    else if (action === 'delfeast') { const board = (await loadBoard(env, 'feast')).filter(r => r.id !== key); await env.REQUESTS.put('feast', JSON.stringify(board)); }
    else if (key.startsWith('r:')) {
      if (action === 'delete') await env.REQUESTS.delete(key);
      else if (action === 'done' || action === 'undone') {
        const v = await env.REQUESTS.get(key);
        if (v) { const r = JSON.parse(v); r.done = action === 'done'; await env.REQUESTS.put(key, JSON.stringify(r)); }
      }
    }
    return new Response(null, { status: 303, headers: { Location: '/admin' } });
  }
  if (req.method !== 'GET') return new Response('Method not allowed\n', { status: 405 });

  const items = await loadAll(env);
  if (url.pathname === '/admin.json') return json(items, 200, { 'Cache-Control': 'no-store' });
  return new Response(adminPage(items, await loadBoard(env), await loadBoard(env, 'feast'), await timerLine(env)), { headers: { 'content-type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'" } });
}

async function authorised(req, env) {
  const h = req.headers.get('Authorization') || '';
  if (!h.startsWith('Basic ')) return false;
  // Browsers send "user:password" in base64, as UTF-8 (most) or Latin-1 (some, for letters like æ ø å).
  // Spaces or line breaks around the saved password (easy to paste into a GitHub secret) are ignored.
  const tries = [];
  try {
    const raw = atob(h.slice(6).trim());
    const utf8 = new TextDecoder().decode(Uint8Array.from(raw, c => c.charCodeAt(0)));
    for (const s of [utf8, raw]) tries.push(s.slice(s.indexOf(':') + 1).trim());
  } catch { return false; }
  const want = await sha256(String(env.ADMIN_PASSWORD).trim());
  let ok = false;
  for (const p of tries) {
    const got = await sha256(p);
    let diff = 0;
    for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
    ok = ok || diff === 0;
  }
  return ok;
}

async function loadAll(env) {
  const keys = [];
  let cursor;
  do {
    const page = await env.REQUESTS.list({ prefix: 'r:', cursor });
    keys.push(...page.keys.map(k => k.name));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor && keys.length < MAX_STORED);
  const vals = await Promise.all(keys.map(k => env.REQUESTS.get(k)));
  return keys.map((k, i) => (vals[i] ? { key: k, ...JSON.parse(vals[i]) } : null)).filter(Boolean)
    .sort((a, b) => (a.done - b.done) || b.t.localeCompare(a.t));
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fmtMs = ms => { const s = ms / 1000, m = Math.floor(s / 60); return m + ':' + (s - m * 60).toFixed(1).padStart(4, '0'); };
function adminPage(items, board, feast, timer) {
  const open = items.filter(r => !r.done).length;
  const rows = items.map(r => `<li class="${r.done ? 'done' : ''}">
  <div class="meta">${esc(r.t.slice(0, 16).replace('T', ' '))} UTC · ${r.name ? esc(r.name) : '<i>no name</i>'}${r.page ? ` · from <code>${esc(r.page)}</code>` : ''}</div>
  <div class="text">${esc(r.text)}</div>
  <form method="post"><input type="hidden" name="key" value="${esc(r.key)}">
    <button name="action" value="${r.done ? 'undone' : 'done'}">${r.done ? 'Reopen' : 'Mark done'}</button>
    <button name="action" value="delete" class="del">Delete</button></form></li>`).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pip's request box</title><style>
body { font:15px/1.5 system-ui, sans-serif; background:#12110d; color:#ece4d0; margin:0; padding:24px; }
main { max-width:760px; margin:0 auto; } h1 { font-family:Georgia, serif; color:#e2b048; margin:0 0 4px; }
.sub { color:#9a8f78; margin:0 0 20px; } ul { list-style:none; padding:0; margin:0; }
li { background:#1c1a14; border:1px solid #3a3222; border-radius:10px; padding:12px 14px; margin-bottom:10px; }
li.done { opacity:.5; } .meta { color:#9a8f78; font-size:13px; } .text { white-space:pre-wrap; margin:6px 0 8px; }
button { font:inherit; font-size:13px; padding:3px 10px; border-radius:6px; border:1px solid #e2b048; background:#2a2416; color:#ffe08a; cursor:pointer; margin-right:6px; }
button.del { border-color:#7a3a2a; color:#f0a890; background:#24150f; } code { color:#bfe4f7; }
</style></head><body><main><h1>Pip's request box</h1>
<p class="sub">${open} open, ${items.length - open} done. Newest first. <a href="/admin.json" style="color:#bfe4f7">JSON</a></p>
<p class="sub">${esc(timer)}</p>
${items.length ? `<ul>${rows}</ul>` : '<p>No requests yet.</p>'}
<h2 style="font-family:Georgia,serif;color:#e2b048;margin:28px 0 8px">Troll's Porridge Feast board</h2>
<p class="sub">${feast.length} feasts kept (best ${BOARD_MAX}), fastest to a billion spoonfuls. Delete one if it looks like cheating.</p>
${feast.length ? `<ul>${feast.map((r, i) => `<li><div class="meta">#${i + 1} · ${esc(r.t.slice(0, 16).replace('T', ' '))} UTC · ${r.clicks || 0} clicks</div>
  <div class="text"><b>${esc(r.name)}</b> · ${fmtMs(r.ms)}</div>
  <form method="post"><input type="hidden" name="key" value="${esc(r.id)}"><button name="action" value="delfeast" class="del">Delete</button></form></li>`).join('\n')}</ul>` : '<p>No feasts yet.</p>'}
<h2 style="font-family:Georgia,serif;color:#e2b048;margin:28px 0 8px">Pip's Adventure high scores (v2.3, closed)</h2>
<p class="sub">${board.length} runs kept (best ${BOARD_MAX}). The game stopped posting adventure times in v2.4.</p>
${board.length ? `<ul>${board.map((r, i) => `<li><div class="meta">#${i + 1} · ${esc(r.t.slice(0, 16).replace('T', ' '))} UTC · splits ${r.splits.map(fmtMs).join(' / ')}${r.coins ? ` · ★ ${r.coins}` : ''}</div>
  <div class="text"><b>${esc(r.name)}</b> · ${fmtMs(r.ms)}</div>
  <form method="post"><input type="hidden" name="key" value="${esc(r.id)}"><button name="action" value="delscore" class="del">Delete</button></form></li>`).join('\n')}</ul>` : '<p>No scores yet.</p>'}
</main></body></html>`;
}

// ---------- helpers ----------

function json(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
}

async function sha256(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function randomId() {
  const b = new Uint8Array(4); crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}
