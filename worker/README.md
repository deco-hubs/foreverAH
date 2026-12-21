# Pip's request box

Friends can send feature requests to Pip on The Night Market. Pip passes them to this small
Cloudflare Worker, which keeps them in Cloudflare's KV storage. Only you can read them, behind a password.

- Friends click Pip → **💡 Suggest a feature** (Pip also asks for ideas now and then), type an idea, add an optional name and send.
- You read them at `https://night-market-requests.<your-subdomain>.workers.dev/admin` (any user name, your password). Each request has **Mark done** and **Delete**; `/admin.json` gives the same list as JSON.
- The button stays hidden until `requests_url` is set under `[mascot]` in `config.toml`.
- **Pip's Adventure high scores** live here too: `GET /scores` (top 10) and `POST /scores` from the game. The `/admin` page lists the best 100 runs with a Delete button for anything that looks like cheating.
- **Troll's Porridge Feast board** (v2.4): `GET /feast` (top 10) and `POST /feast` {name, ms, clicks}, the fastest time to a billion spoonfuls (5 minutes to 12 hours of play). It has its own section with Delete on `/admin`. The adventure board above is kept but the game no longer posts to it.

## One-time setup (about 10 minutes)

1. **Cloudflare account.** Sign up free at https://dash.cloudflare.com/sign-up. Then open **Workers & Pages** once: Cloudflare asks you to pick your `workers.dev` subdomain (for example `deco-hubs`).
2. **API token.** Profile icon → **My Profile** → **API Tokens** → **Create Token** → template **Edit Cloudflare Workers** → *Use template*. Under *Account Resources* pick your account; under *Zone Resources* pick *All zones* (you have none, that's fine). **Continue to summary** → **Create Token**, and copy it (it's shown once).
3. **Account ID.** On the **Workers & Pages** page, copy *Account ID* from the right-hand column (or from the address bar: `dash.cloudflare.com/<account id>/…`).
4. **GitHub secrets.** In the repo: **Settings → Secrets and variables → Actions → New repository secret**, three times:
   | Name | Value |
   |---|---|
   | `CLOUDFLARE_API_TOKEN` | the token from step 2 |
   | `CLOUDFLARE_ACCOUNT_ID` | the id from step 3 |
   | `REQUESTS_ADMIN_PASSWORD` | a new password you make up, for reading requests |
5. **Deploy.** **Actions → Deploy Pip's request box → Run workflow.** The first run creates the storage and the Worker. Open the run, then the **Deploy** step: it prints the address, `https://night-market-requests.<your-subdomain>.workers.dev`.
6. **Switch it on.** Put that address in `config.toml`:
   ```toml
   [mascot]
   requests_url = "https://night-market-requests.<your-subdomain>.workers.dev"
   ```
   The next price run (within 20 minutes) adds the button to the page.

Later changes to `worker/` deploy themselves on push.

## Limits and spam protection
- Requests only come from the dashboard's address (`ALLOWED_ORIGINS` in `wrangler.toml`). **After the Cloudflare move, add the new address there.**
- 5 requests per person per hour, 50 a day in total, 500 stored at most (delete old ones to make room), 1 000 characters each.
- A hidden "honeypot" field quietly drops bots. No IP addresses are stored: only a salted hash in counters that expire within the hour.
- Cloudflare's free plan easily covers this (1 000 writes a day).

## Files
- `src/index.js`: the Worker (no dependencies).
- `wrangler.toml`: its settings. The KV id placeholder is filled in by the deploy workflow.
- `../.github/workflows/worker.yml`: the deploy job.

## Price timer
GitHub often skips scheduled runs, so this Worker starts **Update auction prices** at 5, 25 and 45 minutes past every hour. It does nothing until it has a key:

1. On GitHub: **profile picture → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Repository access: **Only select repositories → foreverAH**. Permissions → Repositories → **Actions: Read and write**. Nothing else.
3. In the foreverAH repository: **Settings → Secrets and variables → Actions → New repository secret**, name `PRICE_JOB_TOKEN`, value = the token.
4. **Actions → Deploy Pip's request box → Run workflow**.

`/admin` shows whether the timer works. When the token expires, make a new one, update the secret and repeat step 4.
