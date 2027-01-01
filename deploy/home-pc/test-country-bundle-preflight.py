#!/usr/bin/env python3
"""Actual migration tree tests; run with USD_COUNTRY_CANDIDATE_MIGRATIONS path."""
import copy
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from historical_country_fixture import select_historical_fixture

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location("country_bundle", HERE / "country-bundle-preflight.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class HistoricalDefaultFixtureTest(unittest.TestCase):
    def setUp(self):
        self.work = tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.root = Path(self.work.name)
        from historical_country_fixture import _load_review, HISTORICAL_SHA256
        self.review = _load_review()
        self.pin = HISTORICAL_SHA256
        actual = HERE.parent.parent / "backend/prisma/migrations"
        rows, self.lock = m.filesystem_snapshot(actual)
        if len(rows) < self.review.FULL_COUNT:
            self.skipTest("Earlier exact source export has no central-review fixture yet")
        self.expected = rows[:self.review.FULL_COUNT]
        self.review.classify(self.expected[:m.PREDECESSOR_COUNT], self.expected, self.lock, self.lock)
        self.tree = self.root / "current-later-source"
        self.tree.mkdir()
        shutil.copyfile(actual / "migration_lock.toml", self.tree / "migration_lock.toml")
        (self.tree / "migration_lock.toml").chmod(0o644)
        for name, *_ in self.expected:
            directory = self.tree / name
            directory.mkdir()
            shutil.copyfile(actual / name / "migration.sql", directory / "migration.sql")
            (directory / "migration.sql").chmod(0o644)
        # Later files need a separate source proof; they are not historical
        # fixture authority. Exercise this with an intentionally unknown tail.
        tail = self.tree / "20990101000000_unreviewed_fixture_tail"
        tail.mkdir()
        (tail / "migration.sql").write_bytes(b"SELECT 1;")
        (tail / "migration.sql").chmod(0o644)

    def test_default_extracts_only_pinned_source_explicit_never_slices(self):
        full, lock = m.filesystem_snapshot(self.tree)
        self.assertEqual(len(full), self.review.FULL_COUNT + 1)
        self.assertEqual(select_historical_fixture(self.tree, self.root, explicit=True), self.tree)
        with self.assertRaisesRegex(self.review.Refused, "UNREVIEWED_CENTRAL_REVIEW_SUFFIX"):
            self.review.classify(full[:m.PREDECESSOR_COUNT], full, lock, lock)
        result = select_historical_fixture(self.tree, self.root, explicit=False)
        self.assertNotEqual(result, self.tree)
        rows, copied_lock = m.filesystem_snapshot(result)
        self.assertEqual(rows, self.expected)
        self.assertEqual(copied_lock, lock)
        self.assertEqual(m.digest(m.canonical(rows)), self.pin)
        self.assertFalse(self.review.classify(rows[:m.PREDECESSOR_COUNT], rows, lock, lock)["admit_release"])
        self.assertEqual(m.filesystem_snapshot(self.tree), (full, lock))

    def test_default_refuses_mutated_historical_predecessor_and_reviewed_suffix(self):
        for name in (self.expected[0][0], self.expected[-1][0]):
            sql = self.tree / name / "migration.sql"
            original = sql.read_bytes()
            try:
                sql.write_bytes(original + b"\n-- unreviewed historical bytes")
                with self.assertRaisesRegex(ValueError, "UNRECOGNIZED_HISTORICAL_TEST_FIXTURE"):
                    select_historical_fixture(self.tree, self.root, explicit=False)
            finally:
                sql.write_bytes(original)

    def test_default_refuses_changed_historical_lock_or_mode(self):
        lock = self.tree / "migration_lock.toml"
        original = lock.read_bytes()
        try:
            lock.write_bytes(original + b"\n# changed")
            with self.assertRaisesRegex(ValueError, "MIGRATION_LOCK_CHANGED"):
                select_historical_fixture(self.tree, self.root, explicit=False)
        finally:
            lock.write_bytes(original)
        sql = self.tree / self.expected[0][0] / "migration.sql"
        sql.chmod(0o755)
        try:
            with self.assertRaisesRegex(ValueError, "NONREGULAR_OR_CHANGED_SQL_MODE"):
                select_historical_fixture(self.tree, self.root, explicit=False)
        finally:
            sql.chmod(0o644)


class CountryBundleTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.work = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.work.cleanup)
        explicit = os.environ.get("USD_COUNTRY_CANDIDATE_MIGRATIONS")
        source = select_historical_fixture(
            Path(explicit) if explicit is not None else HERE.parent.parent / "backend/prisma/migrations",
            Path(cls.work.name), explicit=explicit is not None,
        )
        rows, cls.lock = m.filesystem_snapshot(source)
        cls.old = rows[:m.PREDECESSOR_COUNT]
        expected_count = m.PREDECESSOR_COUNT + len(m.PINS)
        cls.full_active_rows = None
        if len(rows) == expected_count:
            # Earlier nine-file source export/checkout: still validate all bytes.
            m.classify(cls.old, rows, cls.lock, cls.lock)
            cls.source, cls.new = source, rows
        else:
            # The later 164-migration checkout must first match the dedicated
            # immutable tenth-file profile in its entirety. Do not silently
            # slice unknown appended SQL or pass the full tree to the old gate.
            active_path = HERE / "country-active-read-bundle-preflight.py"
            spec = importlib.util.spec_from_file_location("active_review_for_prefix_fixture",active_path)
            active = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(active)
            if len(rows) == active.FULL_COUNT:
                active.classify(cls.old,rows,cls.lock,cls.lock)
            else:
                judge_spec = importlib.util.spec_from_file_location("judge_review_for_prefix_fixture",HERE / "country-judge-inspection-bundle-preflight.py")
                judge = importlib.util.module_from_spec(judge_spec)
                judge_spec.loader.exec_module(judge)
                if len(rows)==judge.FULL_COUNT:
                    judge.classify(cls.old,rows,cls.lock,cls.lock)
                else:
                    partner_spec=importlib.util.spec_from_file_location("combined_review_for_nine_fixture",HERE/"country-partner-proposal-bundle-preflight.py")
                    partner=importlib.util.module_from_spec(partner_spec)
                    partner_spec.loader.exec_module(partner)
                    if len(rows)==partner.FULL_COUNT:
                        partner.classify(cls.old,rows,cls.lock,cls.lock,mode=partner.MODES[1])
                    else:
                        review_spec=importlib.util.spec_from_file_location("central_review_for_prefix_fixture",HERE/"country-partner-central-review-bundle-preflight.py")
                        review=importlib.util.module_from_spec(review_spec)
                        review_spec.loader.exec_module(review)
                        review.classify(cls.old,rows,cls.lock,cls.lock)
                        with unittest.TestCase().assertRaises(partner.Refused):
                            partner.classify(cls.old,rows,cls.lock,cls.lock,mode=partner.MODES[1])
                    with unittest.TestCase().assertRaises(judge.Refused):
                        judge.classify(cls.old,rows,cls.lock,cls.lock)
                with unittest.TestCase().assertRaises(active.Refused):
                    active.classify(cls.old,rows,cls.lock,cls.lock)
            try:
                m.classify(cls.old,rows,cls.lock,cls.lock)
            except m.Refused:
                pass
            else:
                raise AssertionError("Nine-file verifier accepted a later full tree")
            cls.full_active_rows = rows
            prefix = Path(cls.work.name) / "exact-163-prefix-fixture"
            prefix.mkdir()
            shutil.copyfile(source / "migration_lock.toml", prefix / "migration_lock.toml")
            (prefix / "migration_lock.toml").chmod(0o644)
            for name, *_ in rows[:expected_count]:
                d = prefix / name
                d.mkdir()
                shutil.copyfile(source / name / "migration.sql", d / "migration.sql")
                (d / "migration.sql").chmod(0o644)
            cls.source = prefix
            cls.new, prefix_lock = m.filesystem_snapshot(prefix)
            if prefix_lock != cls.lock or cls.new != rows[:expected_count]:
                raise AssertionError("Exact nine-file prefix fixture changed during copy")
            m.classify(cls.old,cls.new,cls.lock,cls.lock)
        cls.base = Path(cls.work.name) / "baseline"
        cls.base.mkdir()
        shutil.copyfile(cls.source / "migration_lock.toml", cls.base / "migration_lock.toml")
        (cls.base / "migration_lock.toml").chmod(0o644)
        for name, *_ in cls.old:
            d = cls.base / name
            d.mkdir()
            shutil.copyfile(cls.source / name / "migration.sql", d / "migration.sql")
            (d / "migration.sql").chmod(0o644)

    def classify(self, old=None, new=None, old_lock=None, new_lock=None, **options):
        return m.classify(self.old if old is None else old, self.new if new is None else new,
                          self.lock if old_lock is None else old_lock, self.lock if new_lock is None else new_lock, **options)

    def test_exact_actual_tree(self):
        actual_old, actual_lock = m.filesystem_snapshot(self.base)
        report = self.classify(old=actual_old, old_lock=actual_lock)
        self.assertEqual(len(report["added"]), 9)
        self.assertEqual(report["ledger"]["status"], "EXACT_PIN_REVIEW_AND_RELEASE_REQUIRED")
        historical = self.classify(new=self.new[:-1],eight_source_only=True)
        self.assertEqual(len(historical["added"]), 8)
        self.assertFalse(historical["admit_release"])
        with self.assertRaisesRegex(m.Refused,"UNREVIEWED_SUFFIX"):
            self.classify(new=self.new,eight_source_only=True)
        for key in ("live_apply", "admit_release", "feature_activation", "production_history_verified",
                    "restored_backup_rehearsed"):
            self.assertIs(report[key], False)

    def test_full_active_tree_never_admitted_by_nine_file_verifier(self):
        if self.full_active_rows is None:
            self.skipTest("Exact earlier 163-file source export; no tenth SQL")
        self.assertIn(len(self.full_active_rows),(164,165,166,167))
        self.assertEqual(len(self.new),163)
        with self.assertRaisesRegex(m.Refused,"UNREVIEWED_SUFFIX"):
            self.classify(new=self.full_active_rows)
        self.assertFalse(self.classify()["admit_release"])

    def test_historical_both_modified_refused(self):
        mutated = list(self.old)
        mutated[0] = m.row(mutated[0][0], "100644", b"-- both old and new changed")
        with self.assertRaisesRegex(m.Refused, "HISTORICAL_PREFIX"):
            self.classify(old=mutated, new=mutated + self.new[len(self.old):])

    def test_old_mode_blob_or_order_changed(self):
        for mutation in (("100755", self.new[0][2], self.new[0][3]),
                         ("100644", "a" * 40, self.new[0][3]),
                         ("100644", self.new[0][2], "a" * 64)):
            rows = list(self.new)
            rows[0] = (rows[0][0], *mutation)
            with self.assertRaisesRegex(m.Refused, "OLD_SQL"):
                self.classify(new=rows)
        with self.assertRaises(m.Refused):
            self.classify(old=list(reversed(self.old)))

    def test_suffix_variants_refused(self):
        extra = m.row(m.LEDGER_NAME, "100644", b"unreviewed")
        changed = list(self.new)
        changed[-1] = m.row(changed[-1][0], "100644", b"same name different sql")
        for rows in (self.new + [extra], self.new[:-1], changed,
                     self.new[:-2] + list(reversed(self.new[-2:])),
                     self.new + [m.row("20261231102000_drop_season_year_key", "100644", b"DROP INDEX ...")]):
            with self.assertRaisesRegex(m.Refused, "UNREVIEWED_SUFFIX"):
                self.classify(new=rows)

    def test_partial_predecessor_refused(self):
        with self.assertRaises(m.Refused):
            self.classify(old=self.old[:-1])

    def test_changed_lock_refused(self):
        with self.assertRaisesRegex(m.Refused, "LOCK_CHANGED"):
            self.classify(new_lock="a" * 64)

    def test_actual_file_mode_extra_and_symlink_refused(self):
        p = self.base / self.old[0][0] / "migration.sql"
        p.chmod(0o755)
        try:
            with self.assertRaises(m.Refused):
                m.filesystem_snapshot(self.base)
        finally:
            p.chmod(0o644)
        extra = p.parent / "other.sql"
        extra.write_text("extra")
        try:
            with self.assertRaises(m.Refused):
                m.filesystem_snapshot(self.base)
        finally:
            extra.unlink()
        moved = p.with_name("migration-original.sql")
        p.rename(moved)
        try:
            p.symlink_to(moved)
            with self.assertRaises(m.Refused):
                m.filesystem_snapshot(self.base)
            p.unlink()
            p.symlink_to("/dev/null")
            # Remove second directory entry so this exercises O_NOFOLLOW.
            out = self.base.parent / "saved-original.sql"
            moved.rename(out)
            try:
                with self.assertRaises(OSError):
                    m.filesystem_snapshot(self.base)
            finally:
                out.rename(moved)
        finally:
            p.unlink()
            moved.rename(p)

    def test_history_exact_set_checksum_and_state(self):
        def as_row(item):
            return {"name": item[0], "checksum": item[-1], "finished": True, "rolledback": False,
                    "digest": "a" * 64}
        before = {item[0]: as_row(item) for item in self.old}
        # Synthetic normalized audit record: real historic rollback must be
        # validated by existing history() before using this extra exact-set gate.
        before[m.AUDIT_KEY] = copy.deepcopy(m.AUDIT_ROW)
        before[m.AUDIT_NAME]["digest"] = m.AUDIT_SUCCESS_DIGEST
        after = {**copy.deepcopy(before), **{item[0]: as_row(item) for item in m.PINS}}
        self.assertTrue(m.verify_normalized_history(before, after, self.old))
        bad_before=copy.deepcopy(before);bad_before.pop(m.AUDIT_KEY)
        with self.assertRaisesRegex(m.Refused,"AUDIT_RECORD_MISSING"):
            m.verify_normalized_history(bad_before,after,self.old)
        for mutate in (
            lambda d: d.pop(m.PINS[0][0]),
            lambda d: d[m.PINS[0][0]].update(checksum="f" * 64),
            lambda d: d[m.PINS[0][0]].update(finished=False),
            lambda d: d[m.PINS[0][0]].update(rolledback=True),
            lambda d: d[self.old[0][0]].update(digest="f" * 64),
            lambda d: d.pop(m.AUDIT_KEY),
            lambda d: d.update(extra={"checksum": "f" * 64}),
        ):
            candidate = copy.deepcopy(after)
            mutate(candidate)
            with self.assertRaises(m.Refused):
                m.verify_normalized_history(before, candidate, self.old)

    def test_actual_git_objects_verify_modes(self):
        reader_path = Path(os.environ.get("USD_COUNTRY_REVIEWED_GIT_READER", HERE / "reviewed-complex-plan.py"))
        spec = importlib.util.spec_from_file_location("reviewed_git_reader", reader_path)
        reader = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(reader)
        with tempfile.TemporaryDirectory() as work:
            gitdir = Path(work) / "fixture.git"
            env = {"PATH": "/usr/bin:/bin", "HOME": work, "GIT_CONFIG_NOSYSTEM": "1",
                   "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_TERMINAL_PROMPT": "0"}
            def git(*args, data=b""):
                return subprocess.run(["/usr/bin/git", "--git-dir", str(gitdir), *args], input=data,
                                      stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env, check=True).stdout.strip()
            git("init", "--bare", "--quiet")
            lock = git("hash-object", "-w", "--stdin", data=(self.source / "migration_lock.toml").read_bytes())
            dirs = {}
            for name, mode, blob, _ in self.new:
                actual = git("hash-object", "-w", "--stdin", data=(self.source / name / "migration.sql").read_bytes())
                self.assertEqual(actual.decode(), blob)
                dirs[name] = git("mktree", data=f"{mode} blob {blob}\tmigration.sql\n".encode())
            def tree(entries):
                return git("mktree", data=b"".join(mode+b" "+kind+b" "+oid+b"\t"+name+b"\n"
                           for mode,kind,oid,name in entries))
            def commit(rows, flip_mode=False):
                entries = [(b"100644", b"blob", lock, b"migration_lock.toml")]
                for name, _, blob, _ in rows:
                    oid = dirs[name]
                    if flip_mode and name == rows[0][0]:
                        oid = tree([(b"100755", b"blob", blob.encode(), b"migration.sql")])
                    entries.append((b"040000", b"tree", oid, name.encode()))
                migrations = tree(entries)
                prisma = tree([(b"040000",b"tree",migrations,b"migrations")])
                backend = tree([(b"040000",b"tree",prisma,b"prisma")])
                root = tree([(b"040000",b"tree",backend,b"backend")])
                payload = b"tree "+root+b"\nauthor Test <test@example.invalid> 1 +0000\ncommitter Test <test@example.invalid> 1 +0000\n\nFixture\n"
                sha = git("hash-object", "-t", "commit", "-w", "--stdin", data=payload)
                return sha.decode(), root.decode()
            prev, prev_tree = commit(self.old)
            new, new_tree = commit(self.new)
            bad, bad_tree = commit(self.new, True)
            objects = reader.GitObjects(gitdir)
            old, old_lock = m.git_snapshot(objects, prev, prev_tree)
            candidate, new_lock = m.git_snapshot(objects, new, new_tree)
            self.assertEqual(self.classify(old=old,new=candidate,old_lock=old_lock,new_lock=new_lock)["historical_count"],154)
            with self.assertRaises(reader.Refused):
                m.git_snapshot(objects, bad, bad_tree)
            with self.assertRaisesRegex(m.Refused,"COMMIT_TREE"):
                m.git_snapshot(objects,new,prev_tree)

    def test_existing_general_gate_refuses_exact_all_nine(self):
        path = Path(os.environ.get("USD_COUNTRY_GENERAL_GATE", HERE / "safe-schema-migration.py"))
        import sys
        spec = importlib.util.spec_from_file_location("safe_schema_migration_test", path)
        gate = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = gate
        spec.loader.exec_module(gate)
        for name, *_ in m.PINS:
            with self.subTest(name=name), self.assertRaises(ValueError):
                gate.check_additive_sql((self.source / name / "migration.sql").read_text())

    def test_known_companions_and_only_known_test_seed_transition(self):
        old = {"config_sha256":m.CONFIG_SHA256, "lock_sha256":m.LOCK_SHA256,
               "seeds":{"seed.ts":m.SEED_SHA256,"test-seed.ts":m.TEST_SEED_BEFORE},
               "schema_sha256":"a"*64}
        new = copy.deepcopy(old)
        new["seeds"]["test-seed.ts"]=m.TEST_SEED_AFTER
        new["schema_sha256"]="b"*64
        result=m.verify_prisma_companions(old,new)
        self.assertIn("INDEPENDENT_NON_PRODUCTION_REVIEW_REQUIRED",result["test_seed"])
        for mutate in (
            lambda d:d.update(config_sha256="f"*64),
            lambda d:d["seeds"].update({"seed.ts":"f"*64}),
            lambda d:d["seeds"].update({"test-seed.ts":"f"*64}),
            lambda d:d.update(schema_sha256="a"*64),
        ):
            candidate=copy.deepcopy(new);mutate(candidate)
            with self.assertRaises(m.Refused):m.verify_prisma_companions(old,candidate)

    def test_new_git_blob_claim_refused(self):
        with self.assertRaisesRegex(m.Refused, "GIT_BLOB"):
            m.row("example", "100644", b"x", "f" * 40)


if __name__ == "__main__":
    unittest.main()
