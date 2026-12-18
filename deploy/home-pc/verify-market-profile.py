#!/usr/bin/env python3
"""Read only rendered Compose JSON on stdin. Never print it (it can contain secrets)."""
import argparse
import json
from pathlib import Path
import stat
import sys


NGINX = Path("/etc/usd-deployer/compose/market-edge.conf")
TARGET = "/etc/nginx/conf.d/default.conf"


def trusted_file(path):
    for entry in [*reversed(path.parents), path]:
        info = entry.lstat()  # deliberately do not follow symlinks
        expected = stat.S_ISREG if entry == path else stat.S_ISDIR
        if not expected(info.st_mode) or info.st_uid != 0 or info.st_gid != 0 or info.st_mode & 0o022:
            raise ValueError("untrusted snapshot or ancestor: " + str(entry))


def validate(model):
    edge = model.get("services", {}).get("market-edge", {})
    if model.get("name") != "usd-home" or edge.get("profiles") != ["market-edge"]:
        raise ValueError("expected usd-home and explicit market-edge service/profile")
    ports = edge.get("ports", [])
    if len(ports) != 1 or (ports[0].get("host_ip"), str(ports[0].get("published")),
                            ports[0].get("target"), ports[0].get("protocol")) != ("127.0.0.1", "18081", 8080, "tcp"):
        raise ValueError("expected only 127.0.0.1:18081 -> 8080/tcp")
    volumes = edge.get("volumes", [])
    if len(volumes) != 1:
        raise ValueError("expected exactly one bind")
    bind = volumes[0]
    if (bind.get("type"), bind.get("source"), bind.get("target"), bind.get("read_only")) != (
            "bind", str(NGINX), TARGET, True) or bind.get("bind", {}).get("create_host_path", False) is not False:
        raise ValueError("expected read-only trusted Nginx file; auto-creation forbidden")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--check-files", action="store_true", help="also check actual production snapshots and every ancestor")
    args = cli.parse_args()
    try:
        if args.check_files:
            for name in ("compose.yaml", "compose.local.yaml", "market-edge.conf"):
                trusted_file(NGINX.with_name(name))
        validate(json.load(sys.stdin))
    except (ValueError, KeyError, TypeError, AttributeError, OSError) as exc:
        # Never echo the rendered input or Compose environment.
        sys.exit("Market ingress preflight failed: " + str(exc))
    print("Market profile, source and loopback mapping verified; no listener started")
