# Local release-media duplicate retention

The original local RustFS copy gate created snapshot directories but no durable completion manifest. The older 661 snapshots and duplicate candidates from an external inventory therefore cannot be assumed complete or interchangeable. The new helper leaves all such unsealed folders, PostgreSQL dumps, coordinated paired archives and remote backups untouched. It never uses an external CSV as proof or permission.

New canonical release-media snapshots get a root-private sidecar in /srv/usd-s3/backups/rustfs-manifests after original copy/checksum verification. The original captured file modification time is retained; the fingerprint covers regular-file paths, contents, size, mode, owner/group, xattrs and stored file mtime, plus directory structure and metadata (not generated directory capture timestamps). A noncanonical label is never eligible for automatic deletion. Backup and rotation share the deployment lock. A durable unresolved schema mutation guard (including a dangling symlink) blocks destructive retention. The reviewed complex controller stores coordinated pairs under distinct `reviewed/<nonce>` directories on both disks, and its permit/tombstone ledger under `/var/lib/usd-deployer/reviewed`; none are in the canonical retention namespace.

After installation, run `sudo python3 /usr/local/libexec/local-media-retention.py` for a dry-run. It checks the dedicated mount, root/private directories, receipt identity, data and two retained copies per group, and reports candidate count/bytes, free bytes, and unknown/invalid counts. It only considers duplicates at least seven days old and limits one UTC calendar day to 20 copies or 20 GiB. A durable root-private marker spends the daily allowance before the first deletion, including on an interrupted pass; repeated manual starts or timer catch-up cannot exceed it. A pass stops before initiating another retirement after UTC midnight. Unknown and unique data are never removed. Any invalid receipt blocks application.

Only after the owner separately approves the **exact retention policy** below may an operator create the root-owned 0600 /etc/usd-deployer/local-media-retention.json. Then `sudo python3 /usr/local/libexec/local-media-retention.py --apply` reruns validation before each deletion. The installer copies a root-owned systemd oneshot and **inactive** calendar timer, never starts/enables either, and refuses upgrades while the retention timer is active/enabled or service running. The service requires the dedicated mount, invokes the same policy and shared deployment lock checks, limits runtime to 90 minutes and CPU to 50%, and has a private network and write access limited to the two managed media backup directories. An interruption leaves a private retirement directory and invalid receipt for review; mount inventory is checked before every snapshot traversal and retirement, including the quarantined path. Exact systemd write-mount aliases are accepted only if their device and filesystem root match the dedicated backup disk and managed subpath. The failed-copy cleanup uses the same mount and target identity checks; do not remove or bypass those blindly.

```json
{"version":1,"allow_delete_verified_local_duplicates":true,"keep_newest_per_group":2,"minimum_age_days":7,"max_delete_count":20,"max_delete_bytes":21474836480}
```

For legacy inventory, independently review exact three snapshot basenames with `--review-legacy VICTIM KEEP1 KEEP2`; the helper rehashes each full stored tree including file metadata, rejects symlinks/hardlinks/mount crossings (including same-device nested bind mounts via kernel mountinfo; unavailable/malformed mount inventory fails closed) and never deletes, even when equal. Legacy copy mtimes may differ because the previous creator did not retain source mtime; the comparison intentionally refuses differing stored metadata. A matching fingerprint alone is not evidence that any legacy backup was completed or restored. Review an independent restore before a separately approved supervised cleanup; no legacy automatic import or deletion is authorized. The previously reported 216 candidates (76.25 GiB) are the maximum review pool, not verified safe deletion candidates.

Same-disk copies do not survive failure of that disk; this policy does not alter independent backup/restore or paired recovery points.

## Explicit activation (only with separate owner approval)

First inspect the dry-run, approve the exact policy and save it privately as above. The operator may then run `sudo systemctl start usd-local-media-retention.service` to execute one approved pass, inspect its journal and confirm the surviving copies. Enable recurring deletion separately only if the owner approved the policy for repeated use:

```bash
sudo systemctl enable --now usd-local-media-retention.timer
systemctl list-timers usd-local-media-retention.timer
```

The calendar schedule is 04:45 UTC daily plus up to ten minutes jitter, with missed-run catch-up. Lock contention fails closed rather than retrying immediately. To suspend, disable/stop the timer and stop the service with operator supervision; removing the private policy prevents the next invocation and the service cannot delete when no exact policy exists. Do not edit or clear a quarantine/invalid receipt to make rotation run. The timer never touches legacy copies or coordinated paired backup archives.
