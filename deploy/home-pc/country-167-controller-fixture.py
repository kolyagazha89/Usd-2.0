"""Pure synthetic state model for the exact country167 reviewed release.

No CLI, live adapter, durable persistence, shell, DB or host operations. Never
provides a live permit. Current Market controller remains inadmissible.
"""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import re
import stat
import types

HERE = Path(__file__).parent
PROFILE = "country-167-controller-fixture-v1"
CANDIDATE = "f9187bd1c71f392ea99d7b95298eead5e5261091"
CANDIDATE_TREE = "345a5173401c4ef3e3e54580f3e8645fd4af7f1a"
PREDECESSOR = "fd55dcd12ff86f65c33d6a2e320f6f05627fffed"
SOURCES = {
    "country-167-release-evidence.py": "3abb7d239b7246b1c4b47eadbc379e343617ff84e03d5ee68bac79c4901d6e3a",
    "country-167-restored-semantic.py": "03ea1eaf8e5a6771404aaee941a3981fed776d2103b12c2bcd833a992b5e9a66",
    "reviewed-complex-host.py": "ee693017447389155c06ef304add0356e3f23d324df8eeffa679a0d01d5bc5b2",
    "reviewed-complex-window.py": "71e61e45762a2510a7e686ceafc7c0efbacdb297dbb05d786317cf5a61bb67c3",
    "reviewed-market-archive.py": "982d7f5f5ecb9bfedd00f501eceb43df5566e0337880cef4c1c2e3a18dda4ad0",
    "reviewed-market-profile.py": "b9cee7e8dbd8b4287e9042c93c061e0dc4424521463d88bf4580e4a906e438f7",
    "backup-attempt-budget.py": "dff42c063ca6af1aa7eccf999fa2752b7b0554355283a04acf9d697eb6201bb8",
    "public-maintenance-flag.py": "afe2ada679de61d1001360e16ccb1063cd068880630a497a721dd3c92ddf85b0",
    "reviewed-app-recovery.py": "14b341f7f67f7912205e1614bdb2f2893c62196509458b0a88b7d917fe5d54e2",
    "rehearse-schema-data-check.py": "b2c373d1b11f5948deedeae13e7486a9be081c5b1a8ee2fe3e9c1cf8859310f8",
}
PREP_PURPOSE = "usd.country-167.fixture-preparation-confirmation.v1"
APPLY_PURPOSE = "usd.country-167.fixture-apply-confirmation.v1"
FIXTURE_AUTHORITY = "synthetic-test-operator-only"
SHA = re.compile(r"[a-f0-9]{40}")
HEX = re.compile(r"[a-f0-9]{64}")
NONCE = re.compile(r"[a-f0-9]{32}")
WINDOW = 86400
LIMIT = 3
MAX_MAINTENANCE = 5400
APPLY_RESERVE = 660
APPROVAL_TTL = 600
FLAGS = {"fixture_only": True, "durably_persisted": False,
         "production_evidence_authenticated": False,
         "release_authorized": False, "admit_release": False,
         "live_apply": False, "feature_activation": False}

class Refused(ValueError):
    pass

class InjectedStop(RuntimeError):
    """Synthetic crash boundary after an already consumed reservation/approval."""


def require(value, reason):
    if not value:
        raise Refused(reason)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True,
                      allow_nan=False).encode("ascii")


def digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def matches(pattern, value):
    return type(value) is str and pattern.fullmatch(value) is not None


def seconds(value, lo=1, hi=2**53):
    return type(value) is int and lo <= value <= hi


def exact(record, fields, reason):
    require(type(record) is dict and set(record) == set(fields), reason)


def load_fixed_helpers():
    """Check exact source bytes; only load the existing pure evidence helper.

    This is not root-installed package trust or authenticated host evidence.
    No caller-controlled module path, CLI, adapter or arbitrary callback.
    """
    checked = {}
    for name, expected in SOURCES.items():
        path = HERE / name
        before = path.lstat()
        require(stat.S_ISREG(before.st_mode) and not path.is_symlink() and
                0 < before.st_size <= 256 * 1024, "FIXTURE_SOURCE_UNTRUSTED")
        raw = path.read_bytes()
        identity = lambda st: (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
        require(identity(path.lstat()) == identity(before) and hashlib.sha256(raw).hexdigest() == expected,
                "FIXTURE_SOURCE_MISMATCH")
        checked[name] = raw
    name = "country-167-release-evidence.py"
    module = types.ModuleType("country_167_release_evidence_fixed")
    module.__file__ = str(HERE / name)
    exec(compile(checked[name], module.__file__, "exec"), module.__dict__)
    profile, _ = module.load_modules()
    return module, profile


def validate_marker(marker, now):
    exact(marker, ("version", "candidate", "previous", "schema_pin", "attempt", "started_at"),
          "FIXTURE_BUDGET_MARKER_INVALID")
    require(type(marker["version"]) is int and marker["version"] == 1 and
            all(matches(SHA, marker[k]) for k in ("candidate", "previous", "schema_pin")) and
            marker["candidate"] != marker["previous"] and seconds(marker["attempt"], 1, 2) and
            seconds(marker["started_at"], 1, now), "FIXTURE_BUDGET_MARKER_INVALID")


class FixtureLedger:
    """Shared in-memory marker/spent model. NOT durable or trusted state."""
    def __init__(self, existing_markers=()):
        self._markers = deepcopy(list(existing_markers))
        self._spent_attempts = set()
        self._spent_approvals = set()
        self._spent_preparation_receipts = set()
        self._spent_approval_receipts = set()
        self._renewed = set()
        self._finished = {}
        self._active = None
        self._events = []
        self._last_now = 0

    def snapshot(self):
        return deepcopy({"profile": PROFILE, **FLAGS, "markers": self._markers,
                         "spent_attempts": sorted(self._spent_attempts),
                         "spent_approvals": sorted(self._spent_approvals),
                         "spent_preparation_receipts": sorted(self._spent_preparation_receipts),
                         "spent_approval_receipts": sorted(self._spent_approval_receipts),
                         "renewed": sorted(self._renewed), "finished": self._finished,
                         "active_guard": self._active, "events": self._events})

    def observe(self, now):
        require(seconds(now) and now >= self._last_now, "FIXTURE_CLOCK_ROLLBACK")
        self._last_now = now

    def records(self, now):
        rows = {}
        for marker in self._markers:
            validate_marker(marker, now)
            key = (marker["candidate"], marker["attempt"])
            require(key not in rows, "FIXTURE_BUDGET_DUPLICATE")
            rows[key] = marker
        for (sha, number), marker in rows.items():
            if number == 2:
                first = rows.get((sha, 1))
                require(first is not None and all(marker[k] == first[k] for k in
                        ("previous", "schema_pin")) and marker["started_at"] >= first["started_at"],
                        "FIXTURE_RETRY_MARKER_LINEAGE_INVALID")
        return rows


class FixtureOnlyController:
    """Models country-specific ordering; every transition remains HOLD.

    Inputs are synthetic receipt shapes. No method authenticates a real operator
    or invokes a real backup, maintenance, migration, rollback or pin promotion.
    """
    def __init__(self, plan, ledger):
        require(type(ledger) is FixtureLedger, "FIXTURE_LEDGER_REQUIRED")
        self._m, self._profile = load_fixed_helpers()
        self._m.validate_plan_shape(self._profile, plan)
        require(plan["mode"] == "154-to-167" and len(plan["old_rows"]) == 154 and
                len(plan["new_rows"]) == 167 and plan["old"]["commit"] == PREDECESSOR and
                plan["new"]["commit"] == CANDIDATE and plan["new"]["tree"] == CANDIDATE_TREE,
                "EXACT_COUNTRY_167_SOURCE_REQUIRED")
        self._plan = deepcopy(plan)
        self._plan_sha = digest(plan)
        self._ledger = ledger

    def snapshot(self):
        return self._ledger.snapshot()

    def _active(self, phases, now, *, window=True):
        self._ledger.observe(now)
        g = self._ledger._active
        require(g is not None and g["plan_sha"] == self._plan_sha and g["phase"] in phases,
                "FIXTURE_PHASE_OR_GUARD_MISMATCH")
        if window:
            require(now < g["expires_at"], "FIXTURE_MAINTENANCE_EXPIRED")
        return g

    def begin(self, preparation, now, *, inject_after_reservation=False):
        l = self._ledger
        l.observe(now)
        exact(preparation, ("version", "purpose", "authority", "nonce", "plan_sha", "package_sha",
                           "baseline_sha", "database_identity_sha", "not_before", "expires_at",
                           "window_seconds", "retry_of", "confirmation_receipt_sha"),
              "FIXTURE_PREPARATION_FIELDS_INVALID")
        p = preparation
        require(type(p["version"]) is int and p["version"] == 1 and p["purpose"] == PREP_PURPOSE and
                p["authority"] == FIXTURE_AUTHORITY and matches(NONCE, p["nonce"]) and
                p["plan_sha"] == self._plan_sha and all(matches(HEX, p[k]) for k in
                ("package_sha", "baseline_sha", "database_identity_sha", "confirmation_receipt_sha")),
                "FIXTURE_PREPARATION_SCOPE_INVALID")
        require(seconds(p["not_before"], 1, now) and seconds(p["expires_at"], now+1,
                p["not_before"]+WINDOW) and seconds(p["window_seconds"], 1, MAX_MAINTENANCE) and
                now+p["window_seconds"] <= p["expires_at"], "FIXTURE_PREPARATION_EXPIRED")
        nonce = p["nonce"]
        require(l._active is None and nonce not in l._spent_attempts and nonce not in l._spent_approvals and
                p["confirmation_receipt_sha"] not in l._spent_preparation_receipts and
                p["confirmation_receipt_sha"] not in l._spent_approval_receipts,
                "FIXTURE_RECOVERY_OR_ATTEMPT_CONSUMED")
        rows = l.records(now)
        recent = sum(x["started_at"] >= now-WINDOW for x in rows.values())
        require(recent < LIMIT, "FIXTURE_BACKUP_DAILY_BUDGET")
        first = rows.get((CANDIDATE, 1)); retry = p["retry_of"]
        prior = None; abort_sha = None; attempt = 1
        if retry is None:
            require(first is None, "FIXTURE_BACKUP_ATTEMPT_CONSUMED")
        else:
            require(matches(NONCE, retry) and retry != nonce and retry not in l._renewed and
                    first is not None and (CANDIDATE, 2) not in rows,
                    "FIXTURE_SAFE_RETRY_UNAVAILABLE")
            finished = l._finished.get(retry)
            require(finished is not None and finished["phase"] == "ABORTED_SAFE" and
                    finished["plan_sha"] == self._plan_sha and finished["package_sha"] == p["package_sha"] and
                    finished["budget"]["marker"] == first and finished["budget"]["marker"]["attempt"] == 1 and
                    matches(HEX, finished["safe_abort_receipt_sha"]) and first["started_at"] >= now-WINDOW,
                    "FIXTURE_EXACT_SAFE_ABORT_REQUIRED")
            require(recent >= 1, "FIXTURE_RETRY_BUDGET_MISMATCH")
            prior = deepcopy(first); abort_sha = finished["safe_abort_receipt_sha"]; attempt = 2
        marker = {"version": 1, "candidate": CANDIDATE, "previous": PREDECESSOR,
                  "schema_pin": self._plan["predecessor_schema_pin"], "attempt": attempt, "started_at": now}
        budget = {"nonce": nonce, "helper_sha": self._m.BUDGET_SHA, "marker": marker,
                  "marker_sha": digest(marker), "recent_reserved_count": recent+1,
                  "prior_marker": prior, "safe_abort_receipt_sha": abort_sha,
                  "shared_lock_and_fsync_verified": True}
        # Reuse the exact evidence-shape predicates. The True below is a synthetic
        # fixture input only; this in-memory model has no fsync or real root lock.
        self._m.validate_budget(budget, self._plan, nonce, now)
        l._markers.append(deepcopy(marker)); l._spent_attempts.add(nonce)
        l._spent_preparation_receipts.add(p["confirmation_receipt_sha"])
        if retry is not None:
            l._renewed.add(retry)
        l._events.append(("BACKUP_RESERVATION_CONSUMED_FIXTURE", nonce))
        if inject_after_reservation:
            raise InjectedStop("FIXTURE_CRASH_AFTER_BUDGET_BEFORE_GUARD")
        l._active = {"phase": "PREPARING", "nonce": nonce, "plan_sha": self._plan_sha,
                     "package_sha": p["package_sha"], "baseline_sha": p["baseline_sha"],
                     "database_identity_sha": p["database_identity_sha"],
                     "preparation_receipt_sha": p["confirmation_receipt_sha"], "guard_started_at": now,
                     "expires_at": now+p["window_seconds"], "budget": deepcopy(budget),
                     "maintenance": None, "quiesced_at": None, "evidence_sha": None,
                     "approval_request_sha": None, "restore_seen_at": None,
                     "sql_may_have_started": False, "apply_confirmation_sha": None}
        l._events.append(("GUARD_CREATED_FIXTURE", nonce))
        return self.snapshot()

    def maintenance_begun(self, maintenance, now):
        g = self._active(("PREPARING",), now)
        self._m.validate_maintenance(maintenance, g["nonce"], g["guard_started_at"], now)
        g["maintenance"] = deepcopy(maintenance); g["phase"] = "MAINTENANCE_PLANNED"
        self._ledger._events.append(("MAINTENANCE_OBSERVED_FIXTURE", g["nonce"]))
        return self.snapshot()

    def writers_quiesced(self, receipt, now):
        g = self._active(("MAINTENANCE_PLANNED",), now)
        exact(receipt, ("nonce", "baseline_sha", "database_identity_sha", "observed_at", "receipt_sha",
                        "no_active_writers", "no_prepared_transactions"), "FIXTURE_QUIESCE_FIELDS_INVALID")
        require(receipt["nonce"] == g["nonce"] and receipt["baseline_sha"] == g["baseline_sha"] and
                receipt["database_identity_sha"] == g["database_identity_sha"] and
                seconds(receipt["observed_at"], g["maintenance"]["planned_at"], now) and
                matches(HEX, receipt["receipt_sha"]) and receipt["no_active_writers"] is True and
                receipt["no_prepared_transactions"] is True, "FIXTURE_QUIESCE_PROOF_INVALID")
        g["quiesced_at"] = receipt["observed_at"]; g["phase"] = "WRITERS_QUIESCED"
        self._ledger._events.append(("WRITERS_QUIESCED_FIXTURE", g["nonce"]))
        return self.snapshot()

    def _review(self, evidence, g, now):
        report = self._m.evaluate(self._profile, self._plan, evidence, now=now)
        require(report["evidence_shape_valid"] is True and report["live_apply"] is False and
                report["release_authorized"] is False and report["approval_request"]["authorization"] is None,
                "FIXTURE_HOLD_REPORT_REQUIRED")
        # Existing Market controller/archive and generic fixture/recovery library
        # bytes are demonstrably not a country host/lab/recovery adapter. Reject
        # their reuse even in synthetic package claims. The unbuilt real adapter
        # must be independently reviewed; arbitrary synthetic hashes are not proof.
        package = evidence["controllers"]["package_manifest"]
        adapters = [package[k] for k in ("host_adapter", "lab_adapter", "post_sql_app_recovery_adapter")]
        require(len(set(adapters)) == 3 and not set(adapters).intersection(SOURCES.values()),
                "FIXTURE_COUNTRY_ADAPTERS_REQUIRED_NOT_MARKET_OR_GENERIC")
        require(evidence["nonce"] == g["nonce"] and evidence["guard_started_at"] == g["guard_started_at"] and
                evidence["writers_quiesced_at"] == g["quiesced_at"] and evidence["budget"] == g["budget"] and
                evidence["maintenance"] == g["maintenance"] and
                evidence["controllers"]["package_sha"] == g["package_sha"] and
                evidence["database"]["identity_sha"] == g["database_identity_sha"] and
                evidence["expires_at"] <= g["expires_at"], "FIXTURE_EVIDENCE_GUARD_MISMATCH")
        return report

    def restored(self, evidence, now):
        g = self._active(("WRITERS_QUIESCED",), now)
        report = self._review(evidence, g, now)
        g.update(phase="RESTORE_VERIFIED_HOLD", evidence_sha=report["evidence_sha"],
                 approval_request_sha=report["approval_request_sha"], restore_seen_at=now)
        self._ledger._events.append(("RESTORE_VERIFIED_HOLD_FIXTURE", g["nonce"]))
        return deepcopy(report)

    def consume_confirmation(self, evidence, approval, final_recheck, now, *, inject_after_consumption=False):
        g = self._active(("RESTORE_VERIFIED_HOLD",), now)
        report = self._review(evidence, g, now)
        request = report["approval_request"]
        require(report["evidence_sha"] == g["evidence_sha"] and report["approval_request_sha"] ==
                g["approval_request_sha"], "FIXTURE_FROZEN_EVIDENCE_CHANGED")
        exact(approval, ("version", "purpose", "authority", "approval_nonce", "attempt_nonce", "plan_sha",
                         "evidence_sha", "package_sha", "approval_request_sha", "candidate", "predecessor",
                         "schema_pin", "issued_at", "expires_at", "confirmation_receipt_sha", "one_use_required"),
              "FIXTURE_SECOND_CONFIRMATION_FIELDS_INVALID")
        a = approval; l = self._ledger
        require(type(a["version"]) is int and a["version"] == 1 and a["purpose"] == APPLY_PURPOSE and
                a["authority"] == FIXTURE_AUTHORITY and a["one_use_required"] is True and
                matches(NONCE, a["approval_nonce"]) and a["approval_nonce"] != g["nonce"] and
                a["approval_nonce"] not in l._spent_attempts and a["approval_nonce"] not in l._spent_approvals and
                a["attempt_nonce"] == g["nonce"] and a["approval_request_sha"] == g["approval_request_sha"] and
                all(a[k] == request[k] for k in ("plan_sha", "evidence_sha", "package_sha", "candidate",
                                                "predecessor", "schema_pin")) and
                matches(HEX, a["confirmation_receipt_sha"]) and
                a["confirmation_receipt_sha"] not in l._spent_preparation_receipts and
                a["confirmation_receipt_sha"] not in l._spent_approval_receipts, "FIXTURE_SECOND_CONFIRMATION_SCOPE_INVALID")
        require(seconds(a["issued_at"], max(g["restore_seen_at"], evidence["observed_at"]), now) and
                seconds(a["expires_at"], now+1, min(a["issued_at"]+APPROVAL_TTL, request["expires_at"])) and
                now+APPLY_RESERVE <= request["expires_at"], "FIXTURE_SECOND_CONFIRMATION_EXPIRED")
        exact(final_recheck, ("nonce", "plan_sha", "evidence_sha", "package_sha", "schema_pin", "baseline_sha",
                             "database_identity_sha", "checked_at", "receipt_sha", "checks"),
              "FIXTURE_FINAL_RECHECK_FIELDS_INVALID")
        r = final_recheck
        require(all(r[k] == g[k] for k in ("nonce", "plan_sha", "evidence_sha", "package_sha", "baseline_sha",
                                          "database_identity_sha")) and r["schema_pin"] == request["schema_pin"] and
                seconds(r["checked_at"], a["issued_at"], now) and now-r["checked_at"] <= 30 and
                matches(HEX, r["receipt_sha"]), "FIXTURE_FINAL_RECHECK_SCOPE_INVALID")
        self._m.checks(r["checks"], ("exact_main_source_pin_and_package", "same_guard_and_maintenance_nonce",
                                   "writers_still_quiesced", "no_prepared_transactions", "backup_pair_reverified",
                                   "restore_receipts_frozen", "no_sql_or_release_artifacts"), "FIXTURE_FINAL_RECHECK_FAILED")
        l._spent_approvals.add(a["approval_nonce"]); l._spent_approval_receipts.add(a["confirmation_receipt_sha"])
        g["apply_confirmation_sha"] = digest(a)
        g["phase"] = "APPROVAL_CONSUMED_HOLD"
        l._events.append(("SECOND_CONFIRMATION_CONSUMED_FIXTURE", g["nonce"]))
        if inject_after_consumption:
            raise InjectedStop("FIXTURE_CRASH_AFTER_CONFIRMATION_BEFORE_APPLY_INTENT")
        # Conceptual guard write BEFORE a hypothetical mutating call. This is
        # still an in-memory marker only, and no such call exists in this module.
        g["phase"] = "APPLYING_FIXTURE"; g["sql_may_have_started"] = True
        l._events.append(("APPLYING_GUARD_FIXTURE", g["nonce"]))
        return self.snapshot()

    def mark_uncertain(self, now):
        g = self._active(("APPLYING_FIXTURE", "RECOVERY_REQUIRED"), now, window=False)
        require(g["sql_may_have_started"] is True, "FIXTURE_POST_SQL_GUARD_REQUIRED")
        g["phase"] = "RECOVERY_REQUIRED"
        return self.snapshot()

    def safe_abort(self, proof, now):
        g = self._active(("PREPARING", "MAINTENANCE_PLANNED", "WRITERS_QUIESCED", "RESTORE_VERIFIED_HOLD",
                          "APPROVAL_CONSUMED_HOLD", "RECOVERY_REQUIRED"), now, window=False)
        require(g["sql_may_have_started"] is False, "FIXTURE_POST_SQL_RECOVERY_ONLY")
        exact(proof, ("nonce", "plan_sha", "package_sha", "baseline_sha", "database_identity_sha", "old_candidate",
                       "schema_pin", "maintenance_marker_sha", "maintenance_state", "verified_at", "receipt_sha",
                       "checks"), "FIXTURE_PRE_SQL_ABORT_FIELDS_INVALID")
        try:
            require(all(proof[k] == g[k] for k in ("nonce", "plan_sha", "package_sha", "baseline_sha",
                                                  "database_identity_sha")) and proof["old_candidate"] == PREDECESSOR and
                    proof["schema_pin"] == self._plan["predecessor_schema_pin"] and
                    seconds(proof["verified_at"], g["guard_started_at"], now) and
                    now-proof["verified_at"] <= 30 and matches(HEX, proof["receipt_sha"]), "FIXTURE_PRE_SQL_ABORT_SCOPE_INVALID")
            maintenance = g["maintenance"]
            require((proof["maintenance_marker_sha"], proof["maintenance_state"]) ==
                    ((maintenance["marker_sha"], "CLEARED_AFTER_VERIFIED_READINESS") if maintenance is not None else
                     (None, "NO_MARKER_CREATED")), "FIXTURE_ABORT_MAINTENANCE_SCOPE_INVALID")
            self._m.checks(proof["checks"], ("exact_old_app_resumed", "old_public_and_api_ready",
                                            "no_sql_or_release_artifacts", "original_schema_pin_unchanged",
                                            "lab_cleanup_verified", "backups_retained"), "FIXTURE_SAFE_ABORT_PROOF_INCOMPLETE")
        except (ValueError, RuntimeError):
            g["phase"] = "RECOVERY_REQUIRED"
            raise
        g["phase"] = "ABORTED_SAFE"; g["safe_abort_receipt_sha"] = digest(proof)
        l = self._ledger; l._finished[g["nonce"]] = deepcopy(g); l._active = None
        l._events.append(("ABORTED_SAFE_FIXTURE", g["nonce"]))
        return self.snapshot()
