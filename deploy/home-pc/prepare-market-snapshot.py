#!/usr/bin/env python3
"""Supervised Ubuntu snapshot-only upgrade. No Docker or systemd mutation."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import runpy
import signal
import stat
import subprocess
import sys
import tempfile


D = Path("/etc/usd-deployer/compose")
P = Path("/home/usd/usd-deploy/deploy/home-pc")
LOCK = "/run/lock/usd-home-deploy.lock"
BASE = "compose.yaml"
LOCAL = "compose.local.yaml"
EDGE = "market-edge.conf"
NEW = {BASE: "f44154ecac21f45da1bd815c14af638f9ac1ed06c5c1e45a8ea1ff05b96af25f",
       EDGE: "55f2786452def04193a50c15307ff3a35de53c2ce0b0c0a2e2506ac528051954"}
OLD_BASE = {NEW[BASE], "304d0ab0b19236cafc8e0ae6006c9a289571f007af382b4dc342c2f55b29935e",
            "54583fc6b60d087f20750d3e13636a56327114b896d146dac14b1644f02756a8"}


def trusted(path, directory=False):
    for entry in [*reversed(path.parents), path]:
        info = entry.lstat()
        expected = stat.S_ISDIR if entry != path or directory else stat.S_ISREG
        if not expected(info.st_mode) or info.st_uid != 0 or info.st_gid != 0 or info.st_mode & 0o022:
            raise ValueError(f"untrusted file or directory: {entry}")


def run(args):
    # No inherited DOCKER_HOST/COMPOSE_FILE/COMPOSE_PROFILES or command output in errors.
    env = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "HOME": "/root"}
    result = subprocess.run(args, cwd="/", env=env, capture_output=True, timeout=30)
    if result.returncode:
        raise ValueError(f"{Path(args[0]).name} read-only probe failed; no diagnostic secrets printed")
    return result.stdout.decode()


def labels(read=run):
    def containers(service):
        return read(["docker", "ps", "-aq", "--filter", "label=com.docker.compose.project=usd-home",
                     "--filter", "label=com.docker.compose.service=" + service]).split()

    if containers("market-edge") or read(["ss", "-H", "-ltn", "sport = :18081"]).strip():
        raise ValueError("existing Market container or 18081 listener; refusing snapshot changes")
    expected = ",".join(str(D / name) for name in (BASE, LOCAL))
    for service in ("api", "frontend", "db"):
        ids = containers(service)
        if len(ids) != 1:
            raise ValueError(f"expected exactly one {service}")
        def inspect(template):
            return read(["docker", "inspect", "-f", template, ids[0]]).strip()
        if (inspect("{{.State.Running}}") != "true" or
                inspect('{{index .Config.Labels "com.docker.compose.project.working_dir"}}') != str(P) or
                inspect('{{index .Config.Labels "com.docker.compose.project.config_files"}}') != expected):
            raise ValueError(f"{service}: current working directory/Compose sequence is not the trusted pair; "
                             "stop for a supervised provenance review, never restart it here")


def model(base, read=run, active=False):
    cmd = ["docker", "compose", "--project-name", "usd-home", "--project-directory", str(P),
           "--env-file", str(P / ".env"), "-f", str(base), "-f", str(D / LOCAL)]
    if active:
        if "market-edge" not in read([*cmd, "config", "--profiles"]).splitlines():
            raise ValueError("missing market-edge profile")
        cmd.extend(["--profile", "market-edge"])
    return json.loads(read([*cmd, "config", "--format", "json"]))


def verify_candidate(candidate, original, validate):
    default = model(candidate)
    if (default != original or "market-edge" in default.get("services", {}) or
            not {"db", "api", "frontend"} <= default.get("services", {}).keys()):
        raise ValueError("candidate changes ordinary service configuration")
    validate(model(candidate, active=True))


def sync_dir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def atomic_bytes(dest, data, mode):
    fd, temp = tempfile.mkstemp(prefix=".market-swap-", dir=dest.parent)
    temp = Path(temp)
    try:
        with os.fdopen(fd, "wb") as file:
            file.write(data)
            os.fchmod(file.fileno(), mode)
            file.flush()
            os.fsync(file.fileno())
        os.replace(temp, dest)
        sync_dir(dest.parent)
    finally:
        temp.unlink(missing_ok=True)


def transaction(dest, candidate, before, verify, checkpoint=lambda _: None):
    # Caller holds the same release lock through final verify AND rollback.
    # Allocate BOTH new files and restore copies before touching live snapshots.
    # Rollback then needs just renames/unlinks, not additional space to write copies.
    with tempfile.TemporaryDirectory(prefix=".market-txn-", dir=dest) as stage_name:
        stage = Path(stage_name)
        for name in (EDGE, BASE):
            atomic_bytes(stage / ("new-" + name), candidate[name], 0o644)
            if before[name] is not None:
                atomic_bytes(stage / ("old-" + name), *before[name])
        installed = []
        try:
            for name in (EDGE, BASE):
                os.replace(stage / ("new-" + name), dest / name)
                installed.append(name)
                sync_dir(dest)
                checkpoint(name)
            verify()
        except BaseException:
            failed = []
            for name in reversed(installed):
                try:
                    if before[name] is None:
                        (dest / name).unlink(missing_ok=True)
                    else:
                        os.replace(stage / ("old-" + name), dest / name)
                    sync_dir(dest)
                except OSError:
                    failed.append(name)
            if failed:
                # The separate protected rollback copy made by prepare() is never consumed.
                raise OSError("rollback I/O failure: " + ", ".join(failed) + "; inspect protected backup") from None
            raise


def prepare():
    if os.geteuid() != 0:
        raise ValueError("root and a reviewed root-owned staging directory required")
    source = Path(__file__).absolute().parent
    for name in ("prepare-market-snapshot.py", "verify-market-profile.py", BASE, EDGE):
        trusted(source / name)
    validate = runpy.run_path(str(source / "verify-market-profile.py"))["validate"]
    trusted(D, directory=True)
    for name in (BASE, LOCAL):
        trusted(D / name)
    # This file is also used by the installed release helpers; do not replace its inode.
    fd = os.open(LOCK, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "rb+") as lock:
        info = os.fstat(lock.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
            raise ValueError("untrusted deployment lock")
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for name in (BASE, LOCAL):
            trusted(D / name)
        labels()
        digest = lambda b: hashlib.sha256(b).hexdigest()
        candidate = {name: (source / name).read_bytes() for name in NEW}
        if any(digest(candidate[n]) != NEW[n] for n in NEW):
            raise ValueError("candidate differs from approved narrow snapshot")
        before = {}
        for name in (BASE, EDGE):
            path = D / name
            if name == EDGE and not os.path.lexists(path):
                before[name] = None
                continue
            trusted(path)
            raw = path.read_bytes()
            if digest(raw) not in (OLD_BASE if name == BASE else {NEW[EDGE]}):
                raise ValueError("customized snapshot: no overwrite")
            before[name] = raw, stat.S_IMODE(path.stat().st_mode)
        original = model(D / BASE)
        # Evaluate the exact staged model in the same project dir with the active overlay.
        # Its fixed bind points at D/EDGE; check staged bytes now and installed trust later.
        verify_candidate(source / BASE, original, validate)
        def after():
            for n in (BASE, EDGE, LOCAL):
                trusted(D / n)
            for n in NEW:
                if (D / n).read_bytes() != candidate[n]:
                    raise ValueError("snapshot readback mismatch")
            verify_candidate(D / BASE, original, validate)
        if all(before[n] and before[n][0] == candidate[n] for n in NEW):
            after()
            return "Reviewed snapshots already installed; no services started"
        backup = Path(tempfile.mkdtemp(prefix=".before-market.", dir=D))
        for n in (BASE, EDGE):
            if before[n] is not None:
                atomic_bytes(backup / n, *before[n])
        sync_dir(D)
        print(f"Protected rollback copy: {backup}", flush=True)
        # A normal cancellation cannot interrupt a swap or its rollback.
        pending = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGHUP, signal.SIGTERM, signal.SIGINT})
        try:
            transaction(D, candidate, before, after)
        finally:
            signal.pthread_sigmask(signal.SIG_SETMASK, pending)
        return "Dormant snapshots verified; no listener or services started"


if __name__ == "__main__":
    try:
        if len(sys.argv) != 1:
            raise ValueError("no arguments expected")
        print(prepare())
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as exc:
        sys.exit(f"Market preparation stopped: {exc}")
