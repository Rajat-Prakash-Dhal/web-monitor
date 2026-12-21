# Pulse 2.6 — Monitoring, Incident Logging & API Assertions

A lightweight operations console for provider-reported service health, independent HTTP observations, incident lifecycle, logs, and availability reports. The original Pulse V1/V2-preview dashboard design is preserved. V2 replaces the old Node HTTP/SQLite application with Cloudflare Workers and D1; local development uses the same Worker logic and a persistent D1 emulator.

**No Cloudflare account is needed to develop or test locally. No production resources were created or paid services enabled by this update.**

## Upgrade from V2.5 — frontend and monitoring Worker

This update ZIP layers onto the V2.5 project. Both V2.4 and V2.5 updates must already be applied if starting from the V2.3 full ZIP. Stop the dev server (Ctrl+C). Download the update ZIP into Downloads. On macOS, use Terminal rather than replacing whole folders in Finder. Change the project path below if necessary:

```bash
cd "$HOME/Downloads/pulse 2" &&
test -f package.json && test -f src/history.mjs && test -f cloud/wrangler.monitor.toml &&
unzip -l "$HOME/Downloads/pulse-v2.6-update.zip"
```

Verify the listed files and your project location. Back up the project first (or commit your existing changes locally). V2.6 does not replace your configured targets or Wrangler TOMLs.

```bash
unzip -o "$HOME/Downloads/pulse-v2.6-update.zip"
npm ci
npm test
npm run build
npm run dev
```

Keep the existing `src/` and `cloud/` folders, Wrangler TOMLs, environment files, `.git/`, and `.pulse-local/` data. This archive contains only changed/new files, not entire directories to replace. If you customized the sidebar footer, reapply your wording in `src/main.tsx`.

### Redeploy your existing Cloudflare project (only when ready)

No D1 migration or API Worker redeployment is needed. Stop the local dev server and verify the actual database binding/ID in your existing monitor TOML. Stay on the Free plan. For the existing `web-monitor` Pages project, use:

```bash
npx wrangler deploy --config cloud/wrangler.monitor.toml
npm run build
npx wrangler pages deploy dist --project-name web-monitor --branch main
```

Before building, ensure your existing production Vite environment specifies the correct `VITE_API_URL` (your deployed API Worker HTTPS origin, without /api). If the production environment is not configured, set it first. These are instructions for you; this release has not deployed anything or pushed to GitHub.

### V2.6 API health assertions

- Reuses each of the six existing official provider summary requests: expected HTTP 200, response-header time at most 1,500 ms, and a JSON contract requiring a recognized `status.indicator` plus a string `status.description`.
- Results are PASS, FAIL or SKIPPED. No response fails the status check and skips latency/body; a non-2xx skips the body check. Malformed JSON or missing/invalid required fields fail the body check. A body above the existing 512,000-byte cap or unavailable body is skipped. The response-time measurement ends when headers reach the Worker, not after body download.
- Assertion outcomes are independent from official service health: a valid feed reporting an outage can pass all API assertions. A slow feed or invalid required description does not itself open a service incident.
- Test reports shows the latest execution per provider with timestamp, expected/actual values, outcome, summary counts, provider search and result filters. JSON export uses the currently loaded snapshot; no further request. Reports are not historical test suites. Old/missing executions are labelled and excluded from fresh totals. Results may be delayed by the existing scheduled interval and snapshot refresh.
- The latest assertion metadata lives inside the existing provider JSON payload and dashboard snapshot. No raw response body, new table, schema migration, additional scheduled requests or increased maximum SQL statement budget. System logs record changed failure sets or clearance, sharing the existing single log slot per provider. Log retention remains seven days.
- Manual Test your site still uses HEAD checks and no JSON assertions. Independent portfolio website probes and their analytics are unchanged; the Test reports page is for official JSON feeds only. Existing provider uptime, incident sandbox, visitor data and demo are preserved.
- Six feeds checked every five minutes imply approximately 1,728 feed requests/day and 5,184 logical assertions/day at normal cadence: **zero incremental scheduled requests**. The same query/write reservation limits apply; assertion transitions can use the previously reserved log slot more often. Actual Worker CPU and D1 storage/write metrics must be checked on your Free-plan account after deployment; local tests don't prove production quota compliance.

After redeploying the monitor Worker, wait until all six existing feeds have refreshed and the dashboard snapshot has updated. The existing API Worker returns the snapshot JSON transparently; do not redeploy it solely for this update. Verify the new reports and logs before relying on them. Roll back by restoring the old source files and redeploying the monitor/frontend; no schema rollback is required.

### New visitor experience

- Test your site is the landing page (including old Overview bookmarks). Sidebar order: Test your site, Analytics, Popular Sites Uptime, Test reports, Incidents, System logs. Incident sandbox remains under Test Environment. No automatic www prefix. Redirect chain, final status and per-hop quota accounting are unchanged. Popular Sites Uptime shows official provider-reported health, not independently measured uptime.
- The GitHub link in the shared header opens the source repository in a new tab. It defaults to https://github.com/Rajat-Prakash-Dhal/web-monitor. To customize it, set the public build-time variable `VITE_REPOSITORY_URL` in your existing Vite environment file (e.g. `.env.production`) to an HTTPS github.com URL and rebuild. Do not replace your existing environment file with the example.
- Browser-local summaries record successful API returns, including inconclusive network/redirect results. Rejected requests (validation/cooldown/quota/API errors) are not observations. Only summary data is persisted, not full redirect chains. Switch saved domains without sending a request. The last full request chain is shown for the current check.
- History uses localStorage, restricted to 10 domains and 100 recent observations per domain, at most 30 days old. Oldest domains/samples are evicted; storage access errors fall back to memory. History is per browser/origin, not synced, and can be cleared in Analytics. Browser data clearing removes it.
- Analytics: My websites reports only the actual retained manual observations, without date filters, daily uptime charts or historical uptime percentages. It shows latest status/HTTP code, counts, response statistics, response-time observations by check number, HTTP status and latency distributions, expandable sample table, CSV and browser Print/Save as PDF. A single completed check is shown directly instead of a historical chart. 2xx/3xx are reachable, 5xx are HTTP failures, other 4xx and incomplete checks are inconclusive. No uptime is calculated. Completed latency includes the end-to-end redirect chain; P95 uses nearest rank.
- Portfolio (live), when configured, retains the existing bounded on-demand server reports, including raw/hourly/daily history, date filters and JSON page export. No new network activity is triggered by local charts, exports or switching local websites. Normal dashboard snapshot polling remains unchanged.
- Portfolio Demo displays a separately labelled, simulated UTC 30-day dataset with five charts, 7/14/30-day date filters and exports; it never writes into browser history or D1 and does not check the expired domain. CSV and printable reports identify simulated data.

### Replace the demo with your future live portfolio

When your actual portfolio is deployed and you own or have permission to monitor the exact HTTPS endpoint, edit `cloud/targets.mjs`: add or replace a trusted entry with stable ID `portfolio`, descriptive name, and the real URL. The ID matches `PORTFOLIO_MONITOR_ID` in `src/history.mjs`; change both if using a different ID. The independent target list is empty by default; add the portfolio as the only target unless you intentionally configure others. The old GitHub target is retired. Verify target URL and current Cloudflare quota headroom first. Redeploy the monitor Worker yourself; the existing dashboard will detect the active portfolio target and show Portfolio (live), using the existing scheduled report API on demand. If the target is absent or paused, the offline demo is shown instead. A stale live target is not silently replaced with simulated data.

No new DB tables, scheduled loops, background visitor probes, dependencies or paid features were added. The existing 100 shared outbound attempts/day interactive quota, 10-second cooldown, five-redirect cap, scheduling and provider feeds remain unchanged. Incoming API invocations and the normal dashboard refresh still use account quotas.

## Historical upgrade from Pulse V2.0 or V2.1

Stop the old dev server with Ctrl+C. Extract the new ZIP into a new directory and keep your old project as a backup. V2.5 retires the previously configured independent GitHub Status API target; the official GitHub feed remains. To preserve other approved monitors, copy their entries from your old cloud/targets.mjs before starting. To preserve local monitoring history, copy the **entire hidden .pulse-local directory** from the old project into the new pulse folder while both servers are stopped. On macOS, Finder Cmd+Shift+. shows hidden files. The default development script applies both idempotent migrations automatically; no database reset is necessary. Do not copy node_modules, dist or stale build artifacts. For an existing cloud installation, apply the D1 migration before updating both Workers and the frontend (see deployment steps). No deployment was performed.

## 1. Run on your Mac (offline from Cloudflare)

Requirements: Node **22.19+** (Node 24 LTS recommended), npm, and internet for dependencies and real HTTP checks.

1. Extract the archive into a NEW folder. Keep your old Pulse V1/V2 preview as a backup. Do not copy old node_modules or data into V2.
2. Open the extracted `pulse` folder in VS Code.
3. Stop any old Pulse server occupying port 5173 or 4174.
4. In VS Code terminal:

```bash
node -v
npm ci
npm run dev
```

5. Open **http://127.0.0.1:5173**.

The dev script bundles the Worker into Miniflare (the local Workers runtime), initializes the real D1 schema, starts the API on 4174, runs the scheduled handler immediately and then each minute, and starts Vite on 5173. No Wrangler login, D1 cloud ID or API token is needed. The local database resides under `.pulse-local/` and persists across restarts. Stop with Ctrl+C. Restart after editing cloud logic or target settings; Vite hot reloads UI changes. Keep `VITE_API_URL` blank (or omit .env) locally; the Vite proxy forwards /api to port 4174.

At first, feeds may show Pending/Unknown. The scheduler deliberately checks up to two feeds per minute; allow up to three minutes for their initial observations, plus dashboard refresh time. External connectivity problems appear as Unknown or Suspected, not fabricated downtime. Test the browser sandbox immediately, even when offline.

Optional alternative: `npm run db:local`, then `npm run dev:worker` and `npx vite` in separate terminals. The Wrangler emulator uses a separate local persistence directory (`cloud/.wrangler`); its scheduled route is described in [Cloudflare's Cron Trigger guide](https://developers.cloudflare.com/workers/examples/cron-trigger/). Quick checks are disabled in optional standalone Wrangler local mode because it lacks the pinned-DNS Node bridge. Use the default npm run dev for the full local experience. Only use one local backend at a time. The default Miniflare path is tested; Wrangler migration succeeded but its dev server could not start in the build environment due to an OS network-interface permission restriction. Wrangler dev may work normally on your Mac.

## 2. Check websites and configure monitors

### Quick check (redirect support in V2.2)

Open Test your site, type a public DNS domain such as `github.com`, and press Check now. The result includes the original domain, final HTTP status and destination (if verified), total elapsed time, redirect count, individual HTTP responses/timings, requests charged to the shared budget, and a single-observation interpretation. It is **not** continuous monitoring, a global outage report or an uptime calculation. HEAD-only means some sites will refuse it even though their GET page works; up to five redirects are followed manually (six outbound attempts maximum). Initial input remains a domain root: no paths, credentials, query strings, IP addresses or custom ports. Redirect destinations may include paths and query strings supplied by the destination server; query values are omitted from the displayed chain. Every destination must be public HTTPS with no credentials, nonstandard port, or IP literal; HTTP downgrades, self-requests, missing locations, loops and excessive chains stop without claiming a final HTTP result. The per-hop timeout is 8 seconds and the chain deadline is 25 seconds (database/runtime overhead may add a small delay). Scheduled monitor redirects remain unfollowed.

The server atomically reserves a shared slot in D1 before **each outbound attempt**: 100 HTTP attempts per UTC day with one new check start every 10 seconds across visitors. Redirect hops do not wait 10 seconds, but each consumes one slot; when the budget runs out or UTC day changes during a chain, it stops with a partial result. Failed attempts consume a slot; malformed or disallowed-origin requests do not. The existing quota table and database migration are compatible with V2.1. No submitted URL, visitor identifier, sample or incident is stored in the database (diagnostic failures may be printed in server logs). No automatic retries. Local checks resolve IPv4 separately for every hop using Node and connect to a vetted public IP with the original TLS server name and certificate verification, preventing DNS rebinding to local services. IPv6-only sites are unsupported locally. Production uses a deployed Worker with the `global_fetch_strictly_public` compatibility flag and Cloudflare's [outbound IP protections](https://developers.cloudflare.com/workers/runtime-apis/fetch/); do not remove the flag, expose the local emulator to the internet or enable quick checks in an unprotected Worker runtime. The public mode is configured only in wrangler.api.toml; disable it by removing QUICK_CHECK_MODE or setting it to disabled. Public traffic, including rejected attempts, can still consume platform requests and D1 read quota, so free-plan limits and abuse monitoring remain necessary. Do not enable a paid plan. For public production use, verify protections in staging and consider Cloudflare rate limiting or Turnstile if abuse develops.

### Notification panel (new in V2.1)

Click the bell to open recent incidents and system activity from the existing overview snapshot, without extra API calls. Click an entry to open the relevant Incidents or System logs page. Mark all as read is stored locally in the browser, not the server. The dropdown closes on outside click, Escape or navigation.

### Scheduled endpoints

Open `cloud/targets.mjs` only when you want to permanently configure scheduled monitoring. The list is empty by default. For future live portfolio monitoring, add an endpoint you own or have permission to monitor, using the stable ID `portfolio`:

```js
export const targets = [
  {id: 'portfolio', name: 'My portfolio', url: 'https://your-owned-domain.com/'},
];
```

Use a unique stable ID, display name and exact HTTPS URL. Max 20 active targets; start with 1–10. Do not include secrets, query parameters, private hosts, custom ports or redirects. Only trusted administrators edit this file; there is no visitor/admin HTTP mutation endpoint. Removing a target pauses it and hides it from active reports; open incidents close as Discontinued (recovery not verified), and historical records expire according to retention rules. If an endpoint URL changes, use a new ID. Existing local records remain independent of cloud records.

The six recognizable provider feeds (GitHub, Cloudflare, OpenAI, Discord, Vercel, Supabase) are built in. They are separate from custom HTTP monitoring.

## 3. How the architecture works

```
     Cloudflare Cron (* * * * *)
                 |
   private monitor Worker (scheduled only)
       |                         |
       | HTTPS probes            | official status feeds
       v                         v
    Custom endpoints          Provider APIs
                 |
                 v
             D1 database
       raw checks / hourly & daily
       incidents / logs / heartbeat
           one overview snapshot
                 |
       API Worker (read-only monitoring data + bounded quick checks)
       short cache + indexed reports
                 |
       React + TypeScript on Pages
```

Visitors fetch one small precomputed snapshot per minute while the tab is visible. Provider incident details and components are read on expansion; the affected-only filter works on the loaded feed. Website reports fetch an indexed page of raw, hourly or daily records only on demand. Dates use UTC; reports and logs can be exported as JSON pages. Incident/log pagination uses keyset cursors; search/filter operates on the loaded page, avoiding database-wide scans. Recent incident/log summaries are copied into the snapshot. Edge cache on the API overview has 30-second TTL; details have short browser cache TTL.

## 4. Reliability and semantics

- Normal probes every 5 minutes; scheduler wakes every minute, selects oldest due targets, and caps a tick at 5 custom probes + 2 provider feeds, subject to a stricter D1 statement budget (usually 2–4 custom probes per tick). This supports staggered monitoring without sending 26 requests at once. Due work can be deferred under heavy failures or quota pressure.
- First comparable HTTP 5xx or transport error: suspected endpoint issue. Retry at the next one-minute opportunity; third consecutive comparable failure opens one incident. Repeated HTTP 5xx becomes **endpoint failure**, not a confirmed global outage. Repeated transport failures remain suspected. Mixed failure types restart the streak.
- Degraded and open incidents retry every 2 minutes; restricted 401/403/429 checks every 30 minutes. Recovery requires two consecutive reachable non-slow responses once an independent incident is open. Redirects are separately labeled and not followed.
- 404/other client errors and unknown responses are not global downtime. DNS, timeout and TLS errors are insufficient evidence. Provider outages use the provider's published indicator, and provider incident resolution requires a healthy valid feed. Failed feed requests preserve last-known details while marking the source Unknown.
- Sampled availability = reachable valid HTTP observations / valid observations. 2xx/3xx count reachable; HTTP 5xx is a valid failed response. Network uncertainty and restricted access are excluded. This is not an SLA or exact downtime measurement. The scheduled monitor summary sums the current and previous 23 UTC hour buckets; the current bucket is partial. Aggregated history records validity and latency sum/count/min/max.
- Schedule coverage is observed checks / (observed + elapsed due intervals discovered at check time). It is an estimate, not an independent scheduler SLA. An outage that occurs between checks may be missed. The heartbeat detects missed progress after three minutes; late targets and stale provider feeds show Unknown. API failure also makes visible statuses Unknown. Old percentages and timestamps are historical, not current health.
- A single geographic probe cannot prove a global outage; no secondary probe is implemented. A provider-reported incident is explicitly attributed to its provider.
- Browser sandbox uses the same classification/transition logic in memory; run HTTP 500 three times then healthy twice. It is a **simulation**, does not make actual network requests, and never writes real incidents/logs. Reset clears only the browser simulation.

## 5. Database and quota safeguards

Tables: monitors, checks, hourly_stats, daily_stats, providers, incidents, logs, snapshots, engine. Indexed due queries and time/ID ranges. A check and its state, aggregates, incident and transition log are persisted in one atomic D1 batch. A scheduler minute is claimed atomically; duplicate/older invocations are skipped, and a running claim has a two-minute recovery window.

Quick checks use a separate single-row quota table, adding at most 100 accepted counter writes per UTC day; rejected requests still consume API and possibly D1 read units. Routine HTTP success does not create a duplicate INFO log. Raw checks target 30 days, hourly 90 days, daily 365 days, logs 7 days, resolved incidents 365 days. Old records are removed in bounded indexed chunks every other minute, while aggregates are updated incrementally before raw data is removed. Retention is best effort: quota exhaustion can delay cleanup, so review actual storage. Persistent records remain when a monitor is paused. No backup export is automatic.

The scheduler reserves estimated units for each cycle before requests, reconciles the reservation with D1 reported rows-written metadata where available, adds overhead, and stops/defer probes at an internal 80,000 estimated write-unit daily budget. UTC day resets the counter. Scheduler error/budget states mark the snapshot stale, rather than counting missing checks as downtime. The guard applies to this project's background writes, not every account-level read/request or other Workers. The free plan itself enforces limits; never upgrade if avoiding charges.

Expected traffic: 50 daily visitors x (initial dashboard + 10 one-minute refreshes) = about **550 dashboard requests/day** (one API request per refresh). Reports/extra interactions add traffic. Cron adds 1,440 scheduled ticks/day. With 10 endpoints and six providers, normal external observations target 2,880+1,728=4,608/day; at 20 endpoints target 7,488/day before retries. Hard tick maximum: seven external fetches, three simultaneous fetches, and a conservative 48-statement SQL budget for the normal path (including configuration, batches, snapshot, cleanup). At the 20-target configuration ceiling, some checks may be delayed beyond five minutes to stay under the D1 query cap. Normal 10-target workload has more headroom than 20-target worst case. Daily writes depend on indexes, transitions, cleanup and actual D1 metadata; the 80k guard may defer work at 20 targets or prolonged failures. Do not promise exact coverage or cost for arbitrary traffic.

Cloudflare Free limits as documented Dec 2026 (verify again before deployment): Workers 100,000 requests/day, 10 ms CPU per invocation, 50 external subrequests/invocation, 6 simultaneous outgoing connections; D1 50 queries per invocation, 5 million rows read/day, 100,000 rows written/day, 5 GB total account storage, 500 MB/database. Local emulation does not enforce production CPU or billing quotas. A burst of public traffic can exhaust account quotas despite caching. Inspect actual Cloudflare dashboards for request, CPU, D1 reads/writes and storage metrics; reduce targets or frequency if required. Free-plan exhaustion can stop monitoring or public access; it is not an outage of monitored targets.

Official references:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/d1/platform/limits/
- https://developers.cloudflare.com/workers/examples/cron-trigger/
- https://developers.cloudflare.com/workers/wrangler/configuration/

## 6. Cloudflare deployment (optional, when ready)

**These commands create or publish resources. Do not run until you want to deploy.** Stay on the Free plan. No paid add-ons, domains or payment method needed for this design; verify plan before enabling anything. Do not deploy the local emulator entrypoint.

### A. Account and CLI
Sign up at https://dash.cloudflare.com/sign-up and verify email. Skip domain onboarding. Use Workers & Pages.

```bash
npx wrangler login
npx wrangler whoami
```

Wrangler uses browser-based authentication. Do not paste or expose access tokens. The pinned Wrangler CLI is included in npm dependencies.

### B. D1 database

```bash
npx wrangler d1 create pulse
```

Copy the database UUID from Wrangler. In BOTH `cloud/wrangler.monitor.toml` and `cloud/wrangler.api.toml`, replace `REPLACE_WITH_D1_ID` with that UUID. Keep binding name `DB`, database name `pulse`. The local config retains a dummy UUID; do not change it.

```bash
npx wrangler d1 migrations apply pulse --remote --config cloud/wrangler.monitor.toml
```

Check the migration result. Running migrations locally first is safe; `--remote` targets the actual cloud database.

### C. Monitor Worker (cron)

Review `cloud/targets.mjs`. Confirm your trusted URLs and Free plan. Then:

```bash
npx wrangler deploy --config cloud/wrangler.monitor.toml
```

This Worker has no public workers.dev endpoint or preview URL and only a scheduled handler. The config registers a one-minute Cron Trigger. Wait for scheduled execution/trigger propagation, then inspect Cloudflare dashboard logs/metrics and D1 data. If it fails due to CPU limits, reduce the batch sizes in core.mjs AND the matching SQL LIMITs in monitor.mjs (then test/redeploy). Start with the six providers and zero independent targets, or one approved portfolio endpoint later, not 20.

### D. Pages project and API Worker

Create the free Pages project (change name if unavailable):

```bash
npx wrangler pages project create pulse --production-branch main
```

Set `FRONTEND_ORIGIN` in `cloud/wrangler.api.toml` to your actual Pages HTTPS origin, e.g. `https://pulse.pages.dev` (no trailing slash). If you later use Vercel or a custom domain, set its exact origin instead. Then:

```bash
npx wrangler deploy --config cloud/wrangler.api.toml
```

Copy the actual Worker origin printed by Wrangler, e.g. `https://pulse-api.YOUR-SUBDOMAIN.workers.dev`. Verify its `/api/health` and `/api/dashboard` endpoints in your browser. The API Worker exposes read-only monitoring data and a single POST /api/quick-check route for a quota-limited one-off HTTPS HEAD check. It updates only the shared counter, not scheduled monitoring records. CORS is not authentication; any client can read public data.

### E. Connect and deploy frontend

At the project root, copy `.env.example` to `.env`, and edit it:

```dotenv
VITE_API_URL=https://pulse-api.YOUR-SUBDOMAIN.workers.dev
```

This is a public URL, NOT a secret. Do not append /api. Vite embeds it in the compiled browser JavaScript. Build and publish:

```bash
npm run build
npx wrangler pages deploy dist --project-name pulse
```

Open the actual Pages URL and verify the dashboard. If it differs from the origin configured earlier, update FRONTEND_ORIGIN and redeploy the API Worker. For local development clear VITE_API_URL again, or use an .env.local override. For automatic GitHub builds, use Pages Git integration or your existing Vercel static deployment with build command `npm run build`, output directory `dist`, and the public VITE_API_URL environment variable. Add the actual deployment origin to FRONTEND_ORIGIN; comma-separated exact origins are supported. Preview branch URLs are not automatically trusted.

### F. Production checklist

- Free plan remains active; no paid activation.
- Cron executes independently when your Mac is off; snapshots advance.
- All six feeds fetch or explicitly show Unknown.
- Check the stored D1 records and verify a trusted endpoint's report.
- Confirm public POST /api/monitors returns 405; verify /api/quick-check rejects private addresses and accepts only public domains within budget. In production, verify outbound public-IP protections before opening visitor access.
- Check actual CPU, D1 quota, cache behavior, costs and retention after one full day.
- Test stale monitoring by pausing the cron intentionally then restoring it; dashboard must mark statuses Unknown, not Down.
- Run sandbox failure/recovery and confirm no real incident changes.
- Publish only after testing your actual account/network. This package has NOT been deployed or benchmarked on Cloudflare's production network.

## 7. Credentials / environment checklist

| Setting | File/location | Secret? | Local value | Production value |
|---|---|---|---|---|
| VITE_API_URL | root .env | No | blank | Public API Worker origin |
| database_name | Both production Wrangler files | No | — | pulse |
| database_id | Both production Wrangler files | No | dummy only in local config | Actual D1 UUID |
| DB binding | Wrangler config | No | DB | DB, no SQL password |
| FRONTEND_ORIGIN | API Wrangler config | No | localhost origins | Actual HTTPS frontend origin(s) |
| Cloudflare account login | Wrangler OAuth | Yes | not required | npx wrangler login |
| CLOUDFLARE_API_TOKEN | CI repository secret, optional | Yes | not required | Scoped deploy token only if automating |
| CLOUDFLARE_ACCOUNT_ID | CI config/secret, optional | Identifier | not required | Account ID if automating |

No admin secret, connection string, Redis, PostgreSQL or third-party keys needed. Do not put any secret in VITE_* variables. .env and .dev.vars are ignored; use examples for documentation. The scope for CI tokens must be limited to the required deployment resources. No automatic account access or paid actions are included in scripts.

## 8. API

All endpoints are GET and public. Missing D1 returns 503 rather than fictitious statuses. No arbitrary SQL, endpoint URL, or body is accepted.

| Route | Response |
|---|---|
| /api/health | API process availability |
| /api/dashboard | Cached snapshot with heartbeat, summaries and freshness |
| /api/providers/:id | Official feed details, affected components sorted first |
| /api/profile/:id?period=raw | Up to 50 checks, 30-day retention |
| /api/profile/:id?period=hourly | Up to 50 hourly aggregates, 90-day retention |
| /api/profile/:id?period=daily | Up to 50 daily aggregates, one year |
| /api/logs?before=ID | 50 logs and next cursor |
| /api/incidents?before=TS&id=ID | 50 incidents and composite next cursor |

Profile also accepts optional Unix-millisecond `from`, `to` (exclusive), `before` (exclusive); ranges are capped by retention and 50 records per response. Return `next` is null when no older data exists. The local emulator entry has a private loopback-only /__pulse_local_tick route not present in either production entrypoint.

## 9. Test and project structure

```bash
npm test
npm run build
```

Unit tests and D1 tests cover classifications, retries, incident recovery, provider feed errors, duplicate ticks, bounds, snapshots, stale status, budget/reset, retention, persistence across restarts, CORS, read-only monitoring API, quick checks, DNS pinning, atomic quotas, runtime redirect compatibility and discontinued incidents. Network-dependent test observations are mocked deterministically; browser smoke testing uses the actual local Worker/D1 emulator. See TEST_RESULTS.md for verified results and limitations.

```
pulse/
  src/                    Existing dashboard UI and responsive CSS
  cloud/
    core.mjs              Probe policy, classifications and shared sandbox
    targets.mjs           Administrator allowlist (exact URLs)
    monitor.mjs           Scheduled worker, D1 writes and snapshots
    api.mjs               Read-only API worker
    db.mjs                Prepared SQL and aggregation
    local.mjs             Emulator entry only
    migrations/           D1 schema
    wrangler.*.toml        Production and local configuration
  scripts/dev.mjs         Miniflare + Vite startup
  tests/                  Node test runner + actual emulated D1
  .env.example            Public endpoint example
  README.md
  TEST_RESULTS.md
```

### Security boundaries
This is an original single-owner portfolio monitoring system, not an audited multi-tenant probe service. Cloudflare fetch does not grant application-level DNS pinning. Scheduled monitoring uses administrator-approved HTTPS URLs and does not follow redirects. Interactive checks are constrained by public-only production egress, local DNS pinning, validated HTTPS redirect destinations, bounded time, shared quotas, no forwarded user credentials, and HEAD-only requests. Production protection still needs independent validation in staging before exposure to anonymous users. Do not relax this trust model without a security review. No claim of zero false positives or guaranteed uninterrupted service is made.
