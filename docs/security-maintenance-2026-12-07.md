# Verified frontend dependency rollout — 7 December 2026

The owner authorized rollout and required rebuilds after the Dependabot review.
Source `f6882eb0e75f3c806726d310b9c0e6e2cee964ed` contains only the reviewed
frontend minimatch lockfile update relative to the prior baseline. GitHub now
reports alert #185 fixed; no backend runtime package or application source changed.

The existing native daily frontend adapter rebuilt that exact source with its
pinned Node24 image: clean npm install, lint (0 errors/34 existing warnings),
type-check, all 126 tests and production build passed. It retained the previous
dist privately, published static assets with the established ownership/SELinux
checks and verified public entry and asset bytes against the build.

Deployed entry SHA-256:
`2162b6e12534783500cba339b90e75ab428585f0243577c7af1e32c838cf8d64`.
The backend container identity and image stayed unchanged and healthy:
`sha256:f45ce8b4f295231ff064eac4054576b7810ad99cc7cde849fd111852a38067b8`.
No backend or database rebuild/recreation was required.

Protected frontend build log, receipt and previous dist are under
`/root/dependabot-rollout-20261207/tracker-build/`. Source baseline f6882eb was
adopted only after public asset verification. Markdown-only evidence followups
need no frontend rebuild when the source diff and published bytes remain unchanged;
adopt their reviewed head only after that comparison.

The sibling Bewerbungstracker source 5dcef3c was natively rebuilt and deployed
on all five roles with preserved environment, data, identity and runtime limits.
Its database backup, rollback image and verification are documented in
[the sibling maintenance record](https://github.com/haraldweiss/Bewerbungstracker/blob/master/docs/security-maintenance-2026-12-07.md).
The other nine repository baselines were already current and needed no rebuild.
