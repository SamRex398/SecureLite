# SecureLite backend

Internal security-testing platform for consented client engagements. Two processes from one codebase:

| Process | Command | Role |
|---|---|---|
| API | `npm run start:api` | Engagements, scans, findings, reports, controls, audit |
| Worker | `npm run start:worker` | Executes scans from the Redis queue; scale independently |

Requires Node 20.10+, MongoDB and Redis. `docker compose up` starts all four locally (`.env` required).

## Setup

```powershell
cd backend
copy .env.example .env   # fill in MONGO_URL, API_KEYS, SHARE_LINK_SECRET
npm ci
npm run start:api
npm run start:worker
```

## Safety model

* **Engagement first.** Every scan belongs to an engagement: client, in-scope and out-of-scope assets
  (domains, `*.wildcards`, URL prefixes, IPv4/IPv6 CIDRs), testing window (UTC), maximum intensity,
  rate limits, and a signed authorization letter (PDF, checked by content, stored privately in GridFS).
  No letter, closed engagement, or outside the window → the scan is refused, both at the API and again
  when the worker starts it.
* **Scope guard on every connection.** `services/scope/scopeGuard.js` decides per URL and per resolved
  address. DNS is resolved once and the connection is pinned to that address; each redirect hop is
  re-validated. Private ranges are allowed only when the engagement lists them.
* **Permanent blocks** whatever the engagement says: cloud metadata (169.254.0.0/16, `fd00:ec2::254`,
  `metadata.google.internal`, Alibaba `100.100.100.200`), loopback, link-local, multicast, and
  SecureLite's own MongoDB/Redis/API hosts (resolved at worker start; add more via `INFRA_BLOCKED_HOSTS`).
  A name that resolves to any blocked address is refused entirely (rebinding defence).
* **Intensity levels:** `passive` < `safe-active` < `intrusive` (needs `confirmIntrusive: true`) <
  `destructive` (off unless `ALLOW_DESTRUCTIVE=true`). Checks declare their level; anything above the
  scan's level is skipped and reported as skipped.
* **Politeness:** per-host concurrency and rate caps, exponential back-off honouring `Retry-After`,
  per-scan request budget, and auto-abort when a target keeps returning 429/502/503/504 or timing out.
* **Controls:** global kill switch (`POST /control/kill-switch` or `KILL_SWITCH=true`), per-scan
  pause/resume/cancel. Workers check before every request.
* **Audit:** append-only, SHA-256 hash-chained `AuditEvent` log of every engagement, scan, check, triage
  and export action; `GET /audit/verify` walks the chain. Optional HAR capture per scan (masked).
* **API protection:** `X-API-Key` (keys from `API_KEYS`, constant-time compare) plus
  `API_IP_ALLOWLIST`, which is mandatory whenever `HOST` is not loopback (default `127.0.0.1`).
  Only `/health` and signed `/shared/:token` report links are public. The frontend currently embeds
  one shared key (`VITE_API_KEY`), so serve it only on the allowlisted network.

## Checks (plugin framework)

Each check in `services/checks/{web,network}` declares id, CWE, OWASP category, phase, intensity and
target kinds, implements `run(ctx)` and optionally `verify(ctx, finding)` (replay to confirm). Register
it in `services/checks/registry.js`. `GET /checks` lists them.

Findings carry severity, confidence (confirmed / firm / tentative), CWE, OWASP, evidence (masked) and a
stable fingerprint. They are grouped by root cause, tracked across scans (new / persisting / fixed /
regressed) and triaged (false positive / accepted risk / won't fix, with reason, owner and expiry).

Scoring model `posture-v2`: the band comes from the most severe open finding (tentative counts one
level lower), so header hygiene alone can never produce High or Critical.

## API summary

| Method | Path | |
|---|---|---|
| POST/GET/PATCH | `/engagements[/:id]` | create, list, update |
| POST | `/engagements/:id/close` | close |
| POST/GET | `/engagements/:id/authorization` | upload (body `application/pdf`) / download letter |
| GET | `/engagements/:id/findings` | cross-scan findings (`state`, `triage`, `severity` filters) |
| POST | `/scan` | `{engagementId, target, intensity?, confirmIntrusive?, captureHar?, priority?}` |
| GET | `/scan/history`, `/scan/:id`, `/scan/:id/events` (SSE) | |
| POST | `/scan/:id/pause`, `/resume`, `/cancel`, `/retest` | |
| GET | `/scan/:id/report.{json,html,csv,pdf}`, `/scan/:id/har` | exports (audited) |
| POST | `/scan/:id/report.pdf` | `{password}` → encrypted PDF |
| POST | `/scan/:id/share` | `{format, ttlMinutes}` → expiring signed link |
| PATCH | `/findings/:id/triage` | `{state, reason, owner, expiresAt}` |
| GET/POST | `/control/kill-switch` | |
| GET | `/audit`, `/audit/verify` | |

## Tests

```powershell
npm test                                                     # unit + lab regression (no services needed)
$env:MONGO_TEST_URL="mongodb://127.0.0.1:27017"; npm run test:integration
```

The lab regression test scans a deliberately vulnerable local app and asserts the exact findings, then
scans a hardened app and asserts no false positives. `docker-compose.labs.yml` starts Juice Shop, DVWA
and VAmPI for wider benchmark runs. CI: `.github/workflows/backend-ci.yml`.

Roadmap progress: [`ROADMAP_STATUS.md`](ROADMAP_STATUS.md).
