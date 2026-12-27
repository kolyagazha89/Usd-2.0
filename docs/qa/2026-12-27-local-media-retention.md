# Local release-media duplicate retention

The original local RustFS copy gate created snapshot directories but no durable completion manifest. The older 661 snapshots and duplicate candidates from an external inventory therefore cannot be assumed complete or interchangeable. The new helper leaves all such unsealed folders, PostgreSQL dumps, coordinated paired archives and remote backups untouched. It never uses an external CSV as proof or permission.

New canonical release-media snapshots get a root-private sidecar in /srv/usd-s3/backups/rustfs-manifests after original copy/checksum verification. The original captured file modification time is retained; the fingerprint covers regular-file paths, contents, size, mode, owner/group, xattrs and stored file mtime, plus directory structure and metadata (not generated directory capture timestamps). A noncanonical label is never eligible for automatic deletion. Backup and rotation share the deployment lock.

After installation, run `sudo python3 /usr/local/libexec/local-media-retention.py` for a dry-run. It checks the dedicated mount, root/private directories, receipt identity, data and two retained copies per group, and reports candidate count/bytes, free bytes, and unknown/invalid counts. It only considers duplicates at least seven days old and limits one run to 20 copies or 20 GiB. Unknown and unique data are never removed. Any invalid receipt blocks application.

Only after the owner separately approves the **exact retention policy** below may an operator create the root-owned 0600 /etc/usd-deployer/local-media-retention.json. Then `sudo python3 /usr/local/libexec/local-media-retention.py --apply` reruns validation before each deletion. No timer is installed or enabled by this PR. An interruption leaves a private retirement directory and invalid receipt for review; do not remove or bypass those blindly.

```json
{"version":1,"allow_delete_verified_local_duplicates":true,"keep_newest_per_group":2,"minimum_age_days":7,"max_delete_count":20,"max_delete_bytes":21474836480}
```

For legacy inventory, independently review exact three snapshot basenames with `--review-legacy VICTIM KEEP1 KEEP2`; the helper rehashes each full stored tree including file metadata, rejects symlinks/hardlinks/mount crossings and never deletes, even when equal. Legacy copy mtimes may differ because the previous creator did not retain source mtime; the comparison intentionally refuses differing stored metadata. A matching fingerprint alone is not evidence that any legacy backup was completed or restored. Review an independent restore before a separately approved supervised cleanup; no legacy automatic import or deletion is authorized. The previously reported 216 candidates (76.25 GiB) are the maximum review pool, not verified safe deletion candidates.

Same-disk copies do not survive failure of that disk; this policy does not alter independent backup/restore or paired recovery points.
