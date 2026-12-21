# Pulse 2.2 — verification record

Verified 21 December 2026. No deployment, Cloudflare account changes or paid services were activated.

## Automated tests
- `npm test`: **27 passed, 0 failed, 0 skipped**. Includes all 24 previous V2.1 test cases (adapted for the new explicit partial-chain result) and 3 additional redirect regression tests.
- `node --test tests/quick.test.mjs`: **7 passed, 0 failed** after strengthening the bundled-Worker test to assert an actual 301 → 200 redirect through the local service binding.
- `npm run build`: **passed** (TypeScript and Vite).

Coverage includes existing scheduler persistence, reporting, idempotence, incidents and recovery, unknown/stale state, budget/retention, provider-feed redirect compatibility, API CORS, retired monitors, and the sandbox. New coverage exercises absolute and relative redirects, HTTPS-only public destinations, private/IP destinations, credentials, ports, self-targets, missing Location, loops and the five-redirect limit. Tests verify per-hop atomic D1 accounting, exhausted quota stopping before the next request, no mutation of scheduled monitoring records, and query value omission in result URLs. Local Node tests demonstrate re-resolution on each hop, rejecting non-public/mixed DNS answers and passing a vetted IP, path and bounded timeout to the pinned TLS transport.

## Browser verification
Desktop 1440×900 and mobile 390×844 browser smoke test passed using the actual React UI with deterministic API fixtures. Verified a simulated Flipkart 301 → 200 chain, final destination, 420 ms sample total, individual response codes/timings, quota consumption, interrupted loop with no final status/destination, the existing notifications panel, Escape interaction, no mobile overflow, and no browser page errors. Screenshots were inspected. The sample measurements are illustrative fixtures, not live Flipkart observations.

## Limitations
Live successful website responses were not verified in this restricted network environment. Automated tests used deterministic HTTP/DNS fixtures and the real local D1/Worker emulator. The production Worker relies on Cloudflare public outbound IP protections and must be validated in staging before public use. Local DNS pinning supports IPv4 only. HTTPS HEAD may be refused by sites that work with GET. Redirect destinations must remain public HTTPS and no more than five redirects are followed. Global request/cost guarantees cannot be made: the per-hop shared 100-attempt/day guard does not eliminate incoming API invocation, rejected-attempt reads or account-level quotas. No deployment was performed.
