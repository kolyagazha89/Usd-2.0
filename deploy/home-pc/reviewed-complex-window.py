#!/usr/bin/python3 -I
"""Reusable supervised complex release lifecycle. Disposable fixtures only.

No production adapter is supplied or installed. This is intentionally not an
entry point for live SQL, owner approval creation or schema pin modification.
A reviewed host adapter must bind the existing protocol-3 intent/guard and lock.
"""
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import time

HEX = re.compile(r"[0-9a-f]{64}")
NONCE = re.compile(r"[0-9a-f]{32}")
PURPOSE = "usd.reviewed-complex-window.fixture.v1"
MAX_WINDOW = 3600
MAX_VALIDITY = 86400


class Refused(RuntimeError):
    pass


def require(condition, reason):
    if not condition:
        raise Refused(reason)


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True,
                                     allow_nan=False).encode("ascii")).hexdigest()


def exact_hash(value):
    return isinstance(value, str) and bool(HEX.fullmatch(value))


def validate_permit(permit, plan, profile, now):
    """Call only after an independently trusted signature verification."""
    fields = {"version", "purpose", "nonce", "plan_sha", "profile_sha", "backup_policy",
              "not_before", "expires", "window_seconds"}
    require(type(permit) is dict and set(permit) == fields and type(permit["version"]) is int
            and permit["version"] == 1 and permit["purpose"] == PURPOSE,
            "INVALID_PERMIT")
    require(isinstance(permit["nonce"], str) and NONCE.fullmatch(permit["nonce"])
            and permit["plan_sha"] == digest(plan) and permit["profile_sha"] == profile
            and exact_hash(profile) and permit["backup_policy"] == "disposable-fixture",
            "PERMIT_SCOPE_MISMATCH")
    start, end, window = (permit[k] for k in ("not_before", "expires", "window_seconds"))
    require(all(type(v) is int for v in (start, end, window)) and 0 < start <= now < end
            and 0 < end-start <= MAX_VALIDITY and 0 < window <= MAX_WINDOW,
            "PERMIT_EXPIRED_OR_WINDOW_INVALID")


def fsync_dir(path):
    fd = os.open(path, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


class Journal:
    """Single outstanding attempt and durable nonce tombstones. Fixture path only."""
    def __init__(self, path):
        self.path = Path(path)
        st = self.path.lstat()
        require(stat.S_ISDIR(st.st_mode) and st.st_uid == os.geteuid()
                and not st.st_mode & 0o077 and self.path.resolve() == self.path.absolute(),
                "UNTRUSTED_JOURNAL")
        self.active = self.path / "active.json"

    def write(self, name, obj, *, replace=False):
        final = self.path / name
        tmp = self.path / ("." + name + ".tmp")
        data = json.dumps(obj, sort_keys=True, separators=(",", ":")).encode("ascii")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            if replace:
                os.replace(tmp, final)
            else:
                os.link(tmp, final, follow_symlinks=False)
                tmp.unlink()
            fsync_dir(self.path)
        except BaseException:
            if tmp.exists():
                tmp.unlink()
            raise

    @contextlib.contextmanager
    def lock(self):
        fd = os.open(self.path / "lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
        try:
            st = os.fstat(fd)
            require(stat.S_ISREG(st.st_mode) and st.st_uid == os.geteuid()
                    and st.st_nlink == 1 and not st.st_mode & 0o077, "UNTRUSTED_JOURNAL_LOCK")
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            require(not os.path.lexists(self.active), "RECOVERY_REQUIRED")
            yield
        finally:
            os.close(fd)

    def start(self, nonce, plan_sha):
        self.entry = {"version": 1, "nonce": nonce, "plan_sha": plan_sha, "phase": "PERMITTED"}
        self.write("spent-" + nonce + ".json", self.entry)  # No replay even on safe abort.
        self.write("active.json", self.entry)

    def advance(self, phase):
        self.entry = {**self.entry, "phase": phase}
        self.write("active.json", self.entry, replace=True)

    def complete(self, phase):
        self.advance(phase)
        self.write("completed-" + self.entry["nonce"] + ".json", self.entry)
        self.active.unlink()
        fsync_dir(self.path)


def validate_baseline(baseline, plan):
    require(type(baseline) is dict and set(baseline) == {"plan_sha", "db", "history", "rows", "images"}
            and baseline["plan_sha"] == digest(plan)
            and all(exact_hash(baseline[k]) for k in ("db", "history", "rows", "images")),
            "BASELINE_BINDING_INVALID")


def validate_evidence(evidence, baseline, permit, profile):
    fields = {"nonce", "baseline_sha", "archive", "media", "restore", "profile_sha",
              "writers_quiesced", "backup_verified", "restore_verified", "rollback_verified"}
    require(type(evidence) is dict and set(evidence) == fields and evidence["nonce"] == permit["nonce"]
            and evidence["baseline_sha"] == digest(baseline) and evidence["profile_sha"] == profile
            and all(exact_hash(evidence[k]) for k in ("archive", "media", "restore"))
            and all(evidence[k] is True for k in ("writers_quiesced", "backup_verified",
                                                 "restore_verified", "rollback_verified")),
            "EVIDENCE_SCOPE_OR_REHEARSAL_INVALID")


def execute(plan, permit, profile, adapter, journal, verify_signature, *, clock=time.time,
            monotonic=time.monotonic):
    """A fixed disposable-fixture adapter exercises real SQL with failure injection.

    Later trusted host integration must replace this explicit fixture-only gate,
    not make the adapter/profile or arbitrary executable paths user-selectable.
    """
    require(adapter.mode == "disposable-fixture", "NO_PRODUCTION_ADAPTER")
    require(verify_signature(permit) is True, "INVALID_INDEPENDENT_SIGNATURE")
    validate_permit(permit, plan, profile, clock())
    with journal.lock():
        # Outstanding recovery is checked before even expensive preparation.
        # All image/CI/source/lab readiness is still before any downtime.
        baseline = adapter.preflight(plan, profile)
        validate_baseline(baseline, plan)
        require(verify_signature(permit) is True, "INVALID_INDEPENDENT_SIGNATURE")
        validate_permit(permit, plan, profile, clock())
        require(adapter.revalidate_baseline(plan, baseline) is True, "BASELINE_DRIFT")
        journal.start(permit["nonce"], digest(plan))
        mutation = False
        attempted_quiesce = False
        deadline = monotonic() + permit["window_seconds"]
        try:
            attempted_quiesce = True
            adapter.quiesce(baseline)
            journal.advance("WRITERS_QUIESCED")
            evidence = adapter.backup_and_rehearse(plan, baseline, permit, profile)
            validate_evidence(evidence, baseline, permit, profile)
            journal.advance("RESTORE_VERIFIED")
            require(monotonic() < deadline, "MAINTENANCE_EXPIRED")
            validate_permit(permit, plan, profile, clock())
            require(verify_signature(permit) is True and
                    adapter.revalidate_for_mutation(plan, baseline, evidence) is True,
                    "FINAL_EVIDENCE_DRIFT")
            require(monotonic() < deadline, "MAINTENANCE_EXPIRED")
            # Persist before the mutating call (and any uncertain failure).
            journal.advance("APPLYING")
            mutation = True
            adapter.apply(plan, baseline, evidence)
            require(adapter.verify_database(plan, baseline, evidence) is True, "DB_VERIFY_FAILED")
            journal.advance("DB_VERIFIED")
            adapter.promote_pin(plan, evidence)
            journal.advance("PIN_PROMOTED")
            require(adapter.resume_compatible_old(plan, baseline) is True, "OLD_RESUME_FAILED")
            require(adapter.release_and_accept(plan, baseline, evidence) is True, "APP_ACCEPTANCE_FAILED")
            journal.complete("APP_ACCEPTED")
            return "APP_ACCEPTED"
        except BaseException:
            if mutation:
                # The durable outstanding attempt survives. Never replay SQL or
                # erase guard on an uncertain state; recovery is a separate review.
                journal.advance("RECOVERY_REQUIRED")
            else:
                # Quiesce can partially fail, so restore even if it raised.
                if attempted_quiesce:
                    require(adapter.resume_original(baseline) is True, "RESUME_FAILED_RECOVERY_REQUIRED")
                journal.complete("ABORTED_SAFE")
            raise
