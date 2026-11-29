# Durable central login quota

This is a separately reviewed additive migration. Do not merge/deploy until
the existing production schema approval, backup/restore and Ubuntu rehearsal
are complete. Do not modify historical migration checksums or relax deploy gates.

- Central API: at most five reserved login attempts per normalized email and
  15-minute fixed window, regardless of source IP, API process or restart.
  Successful password verification removes only the exact window.
- Quota keys are HMAC-SHA256 using the existing server JWT secret; no submitted
  email or password is retained in the quota table. Rotation of that secret
  also resets effective quotas. Expired rows are removed on login traffic.
- Database outage/missing migration fails closed with a generic 503.
- The LAN API deliberately retains the process-local limiter pending separate
  venue migration and database-role acceptance. The quota is not event data
  and must not enter signed stage packages, journals or return imports.
- No MFA or forced password reset. Minimum eight characters remains unchanged.
- Account-level lockout may temporarily deny a legitimate user under targeted
  attempts; fixed expiry is not extended by denied requests. Password recovery
  remains available. Existing IP quota is still in force.

Run the dedicated PostgreSQL 18 workflow and existing backend/frontend,
venue and Ubuntu safety checks. A green CI is not production migration approval.

## Release path
The shipped SQL is checked by the existing Ubuntu additive-only parser; its
integer CHECK is the supported named nonnegative form. The atomic UPSERT is
the enforcement of the five-attempt upper limit. A dedicated CI job installs
the exact pre-feature Prisma history, inserts a synthetic participant, applies
the new migration with Prisma, verifies the sentinel and then tests concurrency.
The live host uses the existing root-owned auto-release gate and actual fresh
backup/restore receipt; never manually alter its schema pin or migration history.
Existing Windows LAN installations may refuse this new schema fingerprint and
retain their prior image pair until the exact venue schema update is reviewed.
