# Roadmap status (updated 2026-12-02)

Legend: ✅ done and tested · 🟡 partial (what exists is real; gaps listed) · ⬜ not started.
Phase 1 of the roadmap (sections 1, 9 verification/scoring, 10 secure reports) is the focus of this pass.

## 1. Foundation

| Item | Status | Notes |
|---|---|---|
| 1.1 Engagement record (client, scope in/out, window, intensity, letter, contact) | ✅ | `models/Engagement.js`; letter PDF verified by bytes, GridFS, versions kept |
| 1.1 Per-engagement allowlist replaces private-IP denylist | ✅ | domains, wildcards, URL prefixes, IPv4/IPv6 CIDRs |
| 1.1 Hard blocks (metadata, link-local, loopback, own infra) | ✅ | `services/scope/hardBlocks.js` |
| 1.1 Rebinding-safe fetch, pinned IP, per-hop re-validation, IPv6 | ✅ | `services/http/guardedClient.js` |
| 1.1 Intensity levels | ✅ | intrusive needs confirmation; destructive off by default (no destructive checks exist yet) |
| 1.1 Kill switch, pause/resume, cancel | ✅ | |
| 1.1 Rate caps, per-host concurrency, back-off, degradation abort | ✅ | |
| 1.1 Immutable audit log; optional HAR | ✅ | hash chain; also make the DB user insert-only for AuditEvent in production |
| 1.1 API protection (key / IP allowlist) | ✅ | |
| 1.2 Plugin check framework | ✅ | 13 checks ported/added |
| 1.2 API/worker split, priorities, per-check timeouts, retries, resumable scans | ✅ | resume skips completed checks after a crash/retry |
| 1.2 Shared HTTP client: cookies, headers, recording, throttling, UA | 🟡 | no HTTP/2, no upstream proxy yet |
| 1.2 Live phase progress streamed to UI | ✅ | SSE `/scan/:id/events` (server polls Mongo at 1 s) |
| 1.2 Distributed scan nodes, internal agent | ⬜ | |
| 1.2 Data model (Engagement, Scan, Finding+fingerprint, Evidence, Audit) | ✅ | Mongo kept; Postgres decision deferred |
| 1.3 Empty files filled; structured logging | ✅ | metrics endpoint not yet |
| 1.3 Rotate secrets in `.env` | ⬜ **action for you** | `.env` was never committed, but rotate the Mongo/Redis credentials anyway and move to a secrets manager |
| 1.3 CI with lab containers | 🟡 | CI runs unit, lab-regression and Mongo integration tests; Juice Shop/DVWA compose file exists but is not wired into CI yet |
| 1.3 Known bugs (report XSS, export base URL, `_id`/`id`, port, swallowed DB error) | ✅ | |

## 9. Finding quality

| Item | Status |
|---|---|
| Verification replay (confirmed vs suspected) | ✅ sensitive files, SQLi, open redirect, XSS (stays "firm" until browser confirmation) |
| Confidence, CWE, OWASP on every finding | ✅ (CVSS vectors ⬜) |
| Evidence: masked request/response | ✅ (screenshots ⬜) |
| Dedup/grouping by root cause | ✅ |
| Fingerprints: new / persisting / fixed / regressed | ✅ |
| Triage with reason, owner, expiry; carried across scans | ✅ |
| Retest only failed checks | ✅ `POST /scan/:id/retest` |
| Fair scoring model | ✅ `posture-v2` |
| Attack-path chaining | ⬜ |

## 10. Reporting

| Item | Status |
|---|---|
| Server-side PDF | ✅ pdfkit; optional password (encrypted) |
| HTML escaping + no-script CSP; share links with expiry; secret redaction | ✅ |
| JSON, CSV (formula-safe) exports | ✅ — SARIF, JUnit, Jira/GitHub ⬜ |
| Executive / technical split, white-label branding, compliance mapping, trend views | ⬜ |

## Sections 2–8, 11–13

| Section | Status | What exists today |
|---|---|---|
| 2 Recon & attack surface | ⬜ | top-40 TCP port discovery + banner service detection only |
| 3 Web vulnerability testing | 🟡 | headers + CSP quality, cookies, HTTPS, sensitive files (content-verified, soft-404 aware), directory listing, reflected XSS candidates, differential error-based SQLi, open redirect. No crawler, no Nuclei/ZAP integration, no OOB service |
| 4 Authenticated testing | ⬜ | cookie jar exists in the client; no login handling |
| 5 API testing | ⬜ | |
| 6 Network | 🟡 | top-port TCP connect scan, unauthenticated Redis/Memcached detection, risky-service exposure. No full-range/UDP/nmap |
| 7 TLS | 🟡 | trust, expiry, hostname, key size, TLS 1.0/1.1 probe. No cipher enumeration or known-attack tests (planned via sslyze/testssl.sh) |
| 8 Vulnerability intelligence | 🟡 | exact-version lookup in a 4-entry local file, findings marked tentative; snapshot id recorded per report. NVD/OSV/KEV/EPSS mirror ⬜ |
| 11 Workflow & automation | 🟡 | priority queue, pause/resume/cancel, retest. Scheduling, profiles, notifications, CLI/CI integration ⬜ |
| 12 Platform & operations | 🟡 | health endpoint, graceful shutdown, job recovery, Dockerfile, compose network split. Encryption at rest, metrics, tracing, retention jobs ⬜ |
| 13 Differentiators | ⬜ | |

## Suggested next steps (roadmap Phase 2)

1. Wire Nuclei and sslyze as worker-side engines behind the scope guard (Nuclei is told the pinned IP via `-resolvers` or run against a scope-checking proxy).
2. Headless crawler (Playwright) feeding discovered URLs and parameters into the existing checks.
3. NVD/OSV/KEV/EPSS local mirror with versioned snapshots, replacing `data/cves.json`.
4. Benchmark harness against `docker-compose.labs.yml`, published precision/recall table.

## Accepted risks

| Date | Risk | Decision | Conditions / revisit |
|---|---|---|---|
| 2026-12-02 | Frontend bundle embeds one shared API key (`VITE_API_KEY`): anyone on the allowed network can read it, and the audit log cannot tell users apart (security review H4) | Accepted by the project owner for the internal, pre-launch phase | Frontend served only on the VPN; `API_IP_ALLOWLIST` is mandatory whenever the API binds beyond loopback. Replace with an SSO proxy or per-user keys before any wider rollout or when user accounts are added |

## Open security findings (non-blocking)

* Medium: audit hash chain has no secret key and no external anchor (add an HMAC key, export the latest hash off-database, use an insert-only DB user).
* Medium: share links cannot be revoked before expiry, and closing an engagement does not cancel them.
* Low: PDF owner and user passwords are the same; caller headers are resent on redirect hops; full target URLs appear in error logs.
