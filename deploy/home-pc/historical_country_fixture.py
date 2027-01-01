"""Test-only immutable historical fixture selector; never a candidate release gate.

Historical source exports selected explicitly are preserved intact. When the
default checkout has newer migrations, the test fixture is reconstructed only
from the independently pinned exact 167-file reviewed prefix. The complete
newer candidate remains outside the historical profile and must be verified by
its own ordered source review. No database or production authority.
"""
import hashlib
import os
from pathlib import Path
import stat
import types

HERE = Path(__file__).parent
HISTORICAL_COUNT = 167
HISTORICAL_SHA256 = "f82b8a51ee08399baf0bb17c3bf959f3160dee4656a96e85595e3641313e24c5"
REVIEW_SOURCE_SHA256 = "e9a2422bfe8dc0d1da798d1e182e2cf07bd52d27e2dfd050c84b1470dcee60e4"


def _load_review():
    path = HERE / "country-partner-central-review-bundle-preflight.py"
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        metadata = os.fstat(stream.fileno())
        if not stat.S_ISREG(metadata.st_mode) or metadata.st_size != 5908:
            raise ValueError("UNTRUSTED_HISTORICAL_FIXTURE_REVIEW")
        raw = stream.read(5909)
    if hashlib.sha256(raw).hexdigest() != REVIEW_SOURCE_SHA256:
        raise ValueError("UNTRUSTED_HISTORICAL_FIXTURE_REVIEW")
    module = types.ModuleType("historical_fixture_review")
    module.__file__ = str(path)
    exec(compile(raw, str(path), "exec"), module.__dict__)
    return module


def select_historical_fixture(source: Path, work: Path, *, explicit: bool) -> Path:
    """Return original explicit export, or an exact historical test fixture.

    Explicit paths remain candidates for the original strict test verifiers,
    never silently sliced. Default current checkout may have arbitrary later
    files, whose contents are *not* admitted or reviewed by this selector.
    """
    if type(explicit) is not bool:
        raise TypeError("explicit source selection must be boolean")
    if explicit:
        return source
    review = _load_review()
    base = review.base
    rows, lock = base.filesystem_snapshot(source)
    if len(rows) <= HISTORICAL_COUNT:
        return source  # the individual historical test performs its exact review
    prefix = rows[:HISTORICAL_COUNT]
    if base.digest(base.canonical(prefix)) != HISTORICAL_SHA256:
        raise ValueError("UNRECOGNIZED_HISTORICAL_TEST_FIXTURE")
    report = review.classify(prefix[:base.PREDECESSOR_COUNT], prefix, lock, lock)
    if report["candidate_count"] != HISTORICAL_COUNT or any(
        report[k] is not False for k in (
            "live_apply", "admit_release", "feature_activation",
            "production_history_verified", "restored_backup_rehearsed",
            "legacy_writer_rollback_verified", "production_season_contract_retirement_verified",
        )
    ):
        raise AssertionError("Historical test fixture review is not source-only")
    # Keep the actual later candidate refused by the historical production gate.
    try:
        review.classify(rows[:base.PREDECESSOR_COUNT], rows, lock, lock)
    except review.Refused:
        pass
    else:
        raise AssertionError("Historical profile accepted the full later source tree")

    fixture = work / "exact-167-reviewed-test-fixture"
    fixture.mkdir()
    root = base.open_dir(source)
    try:
        (fixture / "migration_lock.toml").write_bytes(base.read_regular(root, "migration_lock.toml"))
        (fixture / "migration_lock.toml").chmod(0o644)
        for name, *_ in prefix:
            directory = fixture / name
            directory.mkdir()
            entry = base.open_dir(name, root)
            try:
                sql = directory / "migration.sql"
                sql.write_bytes(base.read_regular(entry, "migration.sql"))
                sql.chmod(0o644)
            finally:
                os.close(entry)
    finally:
        os.close(root)
    copied, copied_lock = base.filesystem_snapshot(fixture)
    if copied != prefix or copied_lock != lock:
        raise AssertionError("Historical test fixture changed during copy")
    review.classify(copied[:base.PREDECESSOR_COUNT], copied, copied_lock, copied_lock)
    return fixture
