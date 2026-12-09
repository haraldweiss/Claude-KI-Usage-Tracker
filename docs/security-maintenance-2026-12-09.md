# Verified dependency maintenance — 9 December 2026

The owner authorized dependency repairs and required runtime regeneration.
Reviewed source `422ad3463f1fc78b1b37eb1441ed92ed6ba0cebc` includes Dependabot
#162 (frontend globals 17.15.0) and #163 (scraper Playwright 1.65.2).
PR #173 removes obsolete `@types/node-cron` because node-cron 4.6.0 exports
its own ESM/CJS declarations; deprecated stub upgrade #168 was closed as
superseded. The backend already had the merged Nodemailer 10.6.3 patch,
while production still ran 10.6.1, so it was regenerated too.

## Validation

Exact PR-head CI and Secret safety passed before merge. Independent code and
TypeScript dependency reviews found no remaining blocker. Clean installs,
backend type-check/lint/build and 41 suites / 322 tests, frontend type-check/
lint/build and 16 files / 126 tests, plus scraper build and 5 tests passed.
Existing lint warnings, bundle-size warning and Jest open-handle warning remain.
All installs audited clean at validation time.

## Oracle backend

A native ARM64 image was built from the reviewed backend source using the
established Dockerfile and cached Node 22 Bookworm base. A no-network canary
with a synthetic database verified health 200, unauthenticated API rejection
401, SQLite integrity `ok`, and zero restarts before production replacement.
A consistent private SQLite backup passed integrity checking; no database
restore occurred.

Live image:
`sha256:12d50b103e2d0dbaf781e16b095f41151c52c5dedc4a414c2de2ea5b291e2789`.
Live Nodemailer is 10.6.3; node-cron 4.6.0 and better-sqlite3 13.2.0 remain.
Container Config and HostConfig match the previous contract except image
identity. Docker reports equivalent `OomKillDisable` defaults as false before
start and null after start; only this field is normalized for equality.
An initial post-start equality guard triggered a successful automatic rollback;
the corrected semantic comparison passed on the final cutover. Environment,
mounts, network, user, resource limits, healthcheck and restart policy were
preserved. Public health returned 200; live container is healthy, zero restarts.

Previous container `ki-usage-tracker-pre-deps-20261209` remains stopped with
restart disabled. Rollback must first stop and verify the replacement stopped,
then restore names/restart policy and start the previous container. Verify health
and public API. Preserve the current database; do not restore the backup for
this dependency-only change.

## Oracle frontend

The established native adapter rebuilt source 422ad346 with its pinned Node 24
image, including lint/type-check/126 tests/production build. It retained the
previous dist and published through the existing root-owned path and SELinux
checks. Public HTML and all referenced asset bytes matched the built files.

Entry SHA-256:
`56d1d5e6d0455a44300cd50710e15ba83ea59a234261d38dceb0bae8fac3bba5`.

## Oracle scraper

Only package manifests and node_modules were exchanged. Live source matches
reviewed source, aggregate SHA-256
`25ce4a95347fb7b6650bcc64751e1b3d6b202c55b985f0cab18015982b5ea3a8`.
Native clean install, 5 tests and build passed; Playwright 1.65.2 launched
Chromium 159.0.8154.6 and read a synthetic HTML title both before and after the
swap. No provider scrape or upload was triggered by this smoke test.

Cookies, environment and service source were preserved. The timer stayed enabled
and was restored active with its original schedule. Since this is a oneshot
service, dependency swaps require explicit inactive/dead state, zero MainPID
and ControlPID, and no queued job after stopping the timer; `is-active` alone
does not exclude an executing oneshot. Previous modules/manifests are retained.

Private build logs, scripts, receipts, prior dist/modules and database backup:
`/root/tracker-dependabot-20261209/`. Markdown-only follow-up revisions need no
new runtime build when their runtime inputs equal reviewed source 422ad346.
Native coordinator baseline adoption is performed separately after final review.
