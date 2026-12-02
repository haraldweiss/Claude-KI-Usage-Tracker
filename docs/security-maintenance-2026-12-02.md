# Prepared security maintenance — 2 December 2026

Update backend minimatch to 11.0.10 and supported tar 7 copies to 7.5.24; update
frontend ws to 8.23.1. The scraper remains unchanged and audits clean.

A native Linux probe proved that overriding tar to 8.0.5 breaks node-gyp's
header download (`TypeError: extract needs input or file`). sqlite3 also uses
the removed synchronous extraction option. The unsupported override was removed;
keep the tar 7 advisory visible until those consumers migrate. No advisory was
dismissed and no audit threshold was weakened.

Frontend clean install, lint, type-check, 126 tests and production build pass.
Native Linux backend validation passed: SQLite compiled from source, lint and
type-check clean, all 315 tests pass and production compilation succeeds. macOS source
compilation encounters the known case-insensitive VERSION/<version> collision.
Production deployment requires the final CI result and a verified native image;
this document does not claim that a candidate is live.
