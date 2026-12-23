# Equipment at registration: signed venue round-trip (read-only)

This rehearsal answers one question: can a package describe a person who registered
on site without an equipment version and preserve that historical fact on return?
It neither applies the journal nor registers anybody. The normal stage importer
still uses format 1 and the normal central return reader still uses format 1/2.
A separate preflight reads a baseline in format 2 and a return in format 3.

**Sources of trust:** use the central public key installed independently, the
stage ID and digest from the central issuance receipt, and the trusted venue
public key and its separately pinned fingerprint. Do not copy the expected
digest or fingerprint from the USB payload. Both packages must be within their
normal validity windows. A later addition to the configuration remains separately
documented; no garage record or day-of-event configuration is invented.

## Run locally

From the repository or Windows kit directory containing the script, with Node.js:

```text
node pending-equipment-interchange.mjs BASELINE.json CENTRAL_PUBLIC.pem RETURN.json VENUE_PUBLIC.pem STAGE_UUID BASELINE_RECEIPT_SHA256 VENUE_PUBLIC_KEY_FINGERPRINT
```

Provide the return passphrase on standard input using a trusted local input
source; do not include it in arguments, shell history, screenshots, logs or chat.
Success prints READ_ONLY_NOT_APPLIED with stage, digest, document format and counts;
failure returns exit code 1 without printing the package contents.

**Regression checks:** run `node --test deploy/venue-lan/test-*.mjs backend/scripts/venue-sync/*.test.mjs`,
`python3 deploy/venue-lan/build-windows-kit.py --check` and
`python3 -m unittest discover -s deploy/venue-lan -p 'test_distribution.py'`.

**Not a deployment gate by itself:** size-limited synthetic fixtures, actual
signatures and the deterministic Windows download are exercised on Linux.
No live database, Windows host, complete journal apply, schema promotion,
production package issuance or online/offline create operation is tested here.
Use the normal receipts, database rehearsal and independent physical parity
checks before admitting any new production writes.

Независимый аудит: счётчики ожидающих и позднее документированных регистраций относятся только к ACTIVE; отменённые записи по-прежнему проверяются, но не увеличивают рабочую очередь. Повторная регистрация отменённого автомобиля с выбором новой версии пока требует ручной сверки: действующий writer может реактивировать тот же ID, а preflight сознательно отклоняет смену исторического FK. До включения писателя нужны отдельные проверяемые сценарии реактивации null → версия и версия A → B с запретом подмены для обычного ACTIVE.
