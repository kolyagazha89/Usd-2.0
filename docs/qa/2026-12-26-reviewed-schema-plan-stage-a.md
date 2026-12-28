# Stage A: read-only проверка плана сложной миграции Studio #841

**Не выпуск и не допуск на live apply.** Новый `deploy/home-pc/reviewed-schema-plan.py` реализует только самостоятельный inspectable review checklist, а не production admission. Он не подключается к БД, не выполняет SQL, не создаёт approval/receipt, не продвигает pin, не меняет quarantine/deploy state, не гидратирует Git и не скачивает/тегирует образы. Никаких команд из manifest, произвольных путей или проверки signature на доверии к самому кандидатному репозиторию.

## Граница профиля

Только `studio-841-dormant-v1`: old `3a920f8b85b9fc7368bdfc96a31d57e5484f7b69`, new `fc80a81e9aadf204efd586481d784e51c527bb7e`. Immutable commit/tree/Prisma trees, 118→125 full ordered SQL manifests (SHA-256 каждого SQL), schema/config/lock/seed SHA-256, exact candidate API/frontend OCI digests закреплены в code-reviewed profile. Новая ревизия main требует нового независимого review, не автоматической подстановки подписи.

Planner сверяет существующие local Git objects без lazy fetch: перечисляет доступные локальные объекты, отказывается от отсутствующих, проверяет Git SHA-1 object identity из raw bytes и отдельно SHA-256 каждого SQL, не доверяя working tree. Direct HTTPS `ls-remote` на точный repo/main, без redirects, candidate-controlled config/helpers и без записи в Git. Проверяет обе локальные digest reference и SHA tag image labels к NEW через исключительно `docker --host unix:///var/run/docker.sock image inspect`; найденные ID должны совпадать и сохраняться при повторной сверке. Это **не** Cosign signature verification: trusted image verifier может изменять свой cache, поэтому planner не вызывает его и честно сообщает `candidate_image_signature_verified:false`. Независимое доказательство Cosign и CI остаётся обязательным для будущего release.

Classification (диагностическая, не SQL safety predicate): `COUNT_GT_3`, dollar SQL, trigger/function, backfill. Нельзя использовать её как общий parser bypass. Штатный additive gate не изменён.

## Предполагаемый root-supervised вход

После **отдельной** установки независимо проверенного файла по фиксированному `/usr/local/libexec/usd-reviewed-schema-plan` (root-owned, не symlink, executable, Python isolated mode) доверенный будущий controller может вызвать:

```text
/usr/local/libexec/usd-reviewed-schema-plan inspect studio-841-dormant-v1
```

Контроллер обязан уже владеть существующим exclusive FD9 deployment lock; planner не создаёт файл lock. Из незащищённого checkout/под non-root/без lock вход отказывает. В текущем PR installer/systemd/auto-deploy не изменяются; фактически на host не устанавливался и не запускался. Нельзя создавать lock/approval/permit вручную ради «успешной проверки».

Результат canonical JSON содержит полный public source plan, manifest SHA-256, проверку exact main и локальных OCI metadata. Всегда: `outcome=REVIEW_PLAN_ONLY_NO_ADMISSION`, `live_apply_allowed=false`, `production_evidence_verified=false`, `real_backup_rehearsed=false`, `nonce_consumed=false`; без подписи `permit_status=NOT_PROVIDED`. Успешный exit code означает выполнение read-only проверки, не допуск для каких-либо deployer branches.

### Необязательная проверка отдельного подписанного *plan-only* документа

`inspect studio-841-dormant-v1 --verify-plan-signature` читает только заранее определённые trust inputs:

- pinned Ed25519 SPKI public key: `/etc/usd-deployer/reviewed-signers/bundle-plan-ed25519.pem`, root-controlled immutable trust path (нет ключа из manifest/репозитория).
- private `permit.json` и detached raw 64-byte `permit.sig` в фиксированном `/var/lib/usd-deployer/reviewed/plans/studio-841/` (root 0700 / 0600, trusted parents, O_NOFOLLOW, fd metadata and repeated content comparisons).

Здесь не создаются эти файлы, не выдаётся настоящая подпись и не устанавливается trust key. Только отдельный доверенный reviewer вправе сформировать/подписать plan review. Canonical ASCII JSON (sorted keys, compact separators, без newline, duplicate/unknown fields запрещены) строго содержит:

| Field | Typed value |
|---|---|
| protocol | integer 1 (не bool) |
| purpose | `usd.reviewed-schema.plan-only.v1` |
| profile | `studio-841-dormant-v1` |
| manifest_sha256 | exact SHA-256 canonical plan |
| key_id | SHA-256 pinned DER SPKI key |
| nonce | 32 lowercase hex |
| issued_at, not_before, expires | exact integer Unix seconds; valid now; total issue-to-expiry ≤2h |

Проверка фактической Ed25519 подписи через абсолютный `/usr/bin/openssl pkeyutl -verify`, anonymous sealed Linux memfd inputs, no disk temp files/output logs. Root pinned public key обязателен. После успешной проверки `SIGNATURE_CHECKED_PLAN_ONLY_NO_ADMISSION`, никаких live grants. Это протокол **review plan**, не release permit: nonce намеренно не расходуется и replay resistance для будущего apply отсутствует. Будущий durable controller должен принимать отдельное live-authorization purpose/nonce и bind fresh immutable evidence, не переиспользовать этот документ как admission. Настоящего операторского ключа/подписанного документа нет.

## Тесты и ограничения

`python3 -B deploy/home-pc/test-reviewed-schema-plan.py -v` — тесты exact local Git objects (OLD/NEW tree objects должны быть заранее доступны), negative source/ordered checks, real detached Ed25519 на ephemeral fixture keys, подпись wrong/stale/future/scope/digest/key/noncanonical/duplicate, local Docker metadata mocked, exact main response mocked, trusted root/FD input, bounded output/timeouts, CLI refusal arbitrary/mutating args и no-admission contract. Локально не использованы реальный Docker/Ubuntu/SSH/production archive или настоящий доверенный ключ.

Практические предпосылки: на host должны уже существовать все нужные Git objects (partial clone может требовать отдельной штатной подготовки; planner hydration не выполняет), exact main должен быть доступен без небезопасного auth/proxy override, Docker локально содержит pinned image digests, Linux OpenSSL поддерживает Ed25519/sealed memfd. Любое отсутствие — fail closed.

Даже успешно проверенный план не заменяет staged real evidence: exact main CI/Cosign, runtime DB identity and full migration history, writer quiescence на проверенной topology, independent off-host PG18/RustFS backup + реальное отдельное восстановление exact archive, rollback reader/writer+ACL proof, explicit controlled maintenance/live authorization and durable mutation/recovery controller. Эти части не реализованы здесь; ordinary auto-deploy не получает bypass и не должен автоматически интерпретировать inspect result как разрешение.
