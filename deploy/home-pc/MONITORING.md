# USD technical center
The ordinary API release requires no host changes. It exposes per-core CPU, Linux memory, API cgroup memory, root filesystem capacity as visible inside the container, anonymous HTTP aggregates, and sampled charts for one hour, day and week. The process retains at most 10,080 minute samples in RAM. Data collection starts at API startup, is independent of page visits, and is reset on an API restart. Missing history is shown as missing, not zero. Active accounts are distinct successfully authenticated accounts seen in the last five minutes, not visitors or simultaneous connections.

## Optional host snapshot
Other containers and actual host filesystems require a root-owned sanitized export. Never mount the Docker socket or /var/lib/usd-deployer into the API. This collector reads only fixed USD container names, disk capacities, and the existing daily backup success receipt. It exports no credentials, paths, private logs, participant data or backup destinations. Docker CPU percentage is in core units (100% = one fully busy CPU); Docker memory excludes reclaimable cache per Docker stats, unlike raw API cgroup memory.

On the authorized Ubuntu machine, after reviewing the code, install the collector and units as root:
```bash
install -d -o root -g root -m 0755 /var/lib/usd-monitoring
install -o root -g root -m 0750 monitoring-snapshot.py /usr/local/sbin/usd-monitoring-snapshot
install -o root -g root -m 0644 usd-monitoring.service usd-monitoring.timer /etc/systemd/system/
systemctl daemon-reload
systemctl start usd-monitoring.service
```
Review the allowlisted status.json. The optional compose.monitoring.yaml overlay must be included in the actual **reviewed deployer's compose invocation** on every subsequent release. Do not manually recreate production containers or change the root-installed deployer outside its reviewed release process. The default compose/deploy policy is deliberately unchanged. After the overlay is approved and installed, enable the collector timer explicitly with systemctl enable --now usd-monitoring.timer. The PR does not enable any service or timer on the host.

A report older than three minutes or unsafe/unreadable data is rejected. Backup success comes only from the existing root-private daily-backup-last-success.json, committed after off-host verification and full isolated restore. A receipt older than 36 hours is flagged, not treated as fresh. This does not prove that the latest attempt succeeded, nor replace actual restore acceptance. No backup timer/gate/policy is changed here.
