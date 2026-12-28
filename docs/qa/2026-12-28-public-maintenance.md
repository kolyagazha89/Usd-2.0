# Planned USD maintenance notice, no false outage attribution

## What the visitor sees

Known sports web/Market routes show USD's own dark, responsive «Идёт обновление / Пожалуйста, подождите» page with a neutral indeterminate progress line. It is an HTTP 503 with Retry-After 10, Cache-Control no-store and normal security headers **only when a trusted root operator has opened the planned window**. A generic API outage (502/503, network error, offline) does not activate this state. Unknown paths still return 404. The notice never says how long remains, shows deployment SHA, stage, attempt ID, internal infrastructure, credentials or logs.

- A fresh page load gets standalone HTML; it needs no React, API, authentication or third-party assets. It probes anonymous same-origin status every ten seconds and reloads the same original URL only when the marker is idle, /prisma/ready actually returns 204 after a database SELECT 1, and marker idle is reconfirmed.
- An already-open online site/PWA gets the same full-screen accessible dialog without destroying the mounted app. After actual recovery the dialog goes away automatically. The optional «Обновить страницу» button avoids forcing a reload that could lose the visitor's unsaved editor, form or checkout changes.
- If an already confirmed window can no longer be confirmed, the notice neutrally says «Проверяем доступность», not a new unverified planned update. The dedicated offline-event desk and local venue display remain autonomous. Push worker has no fetch/cache; offline desk worker only precaches ordinary /index.html, manifest and build assets, never the notice or status/ready responses. Those endpoints are no-store, anonymous and do not send cookies or bearer tokens.
- The readiness route returns only HTTP 204 or generic failure. Existing administrator-only technical health diagnostics remain protected. Concurrent readiness probes share a bounded in-flight query; a timeout cannot spawn a new connection check per visitor.

## Deployment wiring and limits

The UI ships separately from the active Market reviewed controller. The first ordinary reviewed release installs the root-owned helper, tmpfiles directory /run/usd-public-maintenance (mode 0755), and trusted Compose snapshot mounting **only that directory** read-only into frontend Nginx. Never mount /var/lib/usd-deployer, internal status, credentials or backups. The directory is recreated at boot; the ephemeral marker cannot survive a host reboot and mislabel an unplanned outage. This deployment itself must not use a planned marker until the new frontend/API and exact local ports 18080/13000 are both confirmed working. The optional separate Market edge proxies only the fixed public status/ready paths and its existing shell; no API/auth wildcard is introduced.

The helper is not a new scheduler, does not stop or start anything, and has no SQL. The future **reviewed** deployment controller calls it while already holding its existing exclusive fd9 lock, after exact owner-authorized release scope is established:

    # In the already reviewed, authorized root controller, using its same lock
    # and nonce (not a manual second confirmation or parallel controller):
    export USD_DEPLOY_LOCK_HELD=1
    /usr/local/libexec/usd-public-maintenance begin "$nonce"
    # Begin must actually observe the existing frontend idle, API ready, then
    # planned 503 after atomically creating the private scoped marker.
    # Only then stop writers / begin the approved window.
    # ... existing backup, isolated restore, guards, migration/app switch ...
    # After internal selected API/DB readiness and all existing semantic checks,
    # before the public HTTP acceptance test (which intentionally needs 200):
    /usr/local/libexec/usd-public-maintenance clear "$nonce"
    # clear independently verifies actual local API and proxied readiness (204),
    # reestablishes same marker if the public readiness proof fails.
    # ... existing public exact-revision acceptance, guard finalization ...

If pre-SQL abort resumes the original app, clear only after the actual original API/database is ready, and preserve the original controller's safe-abort proofs. If a release fails after the marker is cleared but before public acceptance, reenter the marker only if the existing controller can prove/readopt the exact same still-authorized recovery scope; never bypass the guard or create a new live mutation. Continued uncertain database/recovery state requires the existing independent operator review; do not clear a marker by age or blind retry. Marker helpers require root, actual existing lock inode, fresh nonce, private regular file and root-owned non-writable directory, and cannot overwrite active scope. No automatic backup/deletion or service restart is implied.

**Current #854 is deliberately unchanged.** Its installed artifact cannot silently call this future helper; it needs one separate reviewed hook at writer quiescence / internal app health, with rollback and safe-abort paths verified. No update is shown for the already-running Market window because this feature has not been installed. The external CloudPub ingress is not in this checkout, so while the frontend container itself is recreated or the host/network is unavailable, the upstream may still return its generic error. Covering that brief interval requires a separately reviewed static fallback at the real ingress, keyed to the same explicit flag (never to arbitrary 502). Do not promise this before inspecting and accepting actual ingress.

## Tests

- Backend public readiness authorization, 204/no private payload, failure recovery, coalescing and bounded timeout.
- Root-marker synthetic tests: scope, no overwrite/symlink, no start without actual frontend/backend protocol, local and proxied readiness, rollback on failed flag observation.
- Actual Nginx Docker fixture in existing Home PC safety workflow: 503/no-store/Retry-After for known routes and Market shell; generic broken API, 404, offline routes, worker assets, readiness and recovery isolation.
- Browser QA in existing Public browser QA workflow: Chromium and WebKit at 375, 390, 430, 768, 1024, 1440, 1920; static 503, geometry, genuine recovery, generic failure, draft-preserving modal, offline desk and anonymous probes. This is a local synthetic server fixture, not a production ingress test.
