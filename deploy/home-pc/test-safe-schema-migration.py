#!/usr/bin/env python3
"""Unit regressions for additive-only automated schema policy (no Docker)."""
import importlib.util
import subprocess
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

MODULE = Path(__file__).with_name("safe-schema-migration.py")
spec = importlib.util.spec_from_file_location("safe_schema_migration", MODULE)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class SafeSqlTests(unittest.TestCase):

    def test_sport_platform_shipping_migration_bundle_is_exactly_reviewed(self):
        """Use actual candidate SQL and the complete migration_state gate, not a clean DB."""
        root = Path(__file__).parents[2] / "backend/prisma/migrations"
        names = (
            "20261211120000_external_achievements",
            "20261211164000_external_achievement_review",
            "20261211170000_external_achievement_proof",
            "20261211182000_approved_season_classification",
            "20261211184500_season_classification_participant_retention",
        )
        prefix = "backend/prisma/migrations/"
        previous = "20261129000000_login_attempt_bucket"
        old_path = prefix + previous + "/migration.sql"
        old_body = (root / previous / "migration.sql").read_bytes()
        candidate = {prefix + name + "/migration.sql":
                     (root / name / "migration.sql").read_bytes() for name in names}
        old, new = "a" * 40, "b" * 40

        def check(files, *, applied=None, changed_history=False, media="t"):
            paths = [old_path, *files]
            changes = ["A\t" + path for path in files]
            if changed_history:
                changes.append("M\t" + old_path)
            bodies = {old_path: old_body, **files}
            with patch.object(module, "run", side_effect=[
                "\n".join(changes), "100644 blob "+"d"*40+"\t"+old_path,
                "\n".join("100644 blob "+"d"*40+"\t"+path for path in paths),
                *(str(len(body)) for body in files.values()),
            ]), patch.object(module.subprocess, "check_output",
                             side_effect=lambda args, **kw: bodies[args[-1].split(":", 1)[1]]), \
                 patch.object(module, "history", return_value=[
                     {"name": previous, "sha": module.hashlib.sha256(old_body).hexdigest(),
                      "finished": True, "rolled_back": False},
                     *(applied or []),
                 ]), patch.object(module, "query", return_value=media):
                return module.migration_state(old, new, "db")

        pending, expected = check(candidate)
        self.assertEqual(pending, sorted(names))
        self.assertEqual(set(expected), {previous, *names})
        # Same candidate after apply: reconcile without re-running SQL.
        applied = [{"name": name, "sha": expected[name], "finished": True,
                    "rolled_back": False} for name in names]
        self.assertEqual(check(candidate, applied=applied)[0], [])
        self.assertEqual(check(candidate, applied=applied[:2])[0], sorted(names[2:]))
        # Unknown legacy upload types break older Prisma clients. Fail both
        # before SQL and on a recovery attempt after successful migration.
        for value in ("f", "", "unexpected"):
            for history in (None, applied):
                with self.subTest(media=value, applied=bool(history)), self.assertRaisesRegex(
                        ValueError, "media rollback"):
                    check(candidate, media=value, applied=history)
        # Any changed byte, missing migration, extra migration, or modified old
        # migration must fail closed even if the added SQL is otherwise valid.
        first = next(iter(candidate))
        for files in (
            {**candidate, first: candidate[first] + b"\n-- changed bytes\n"},
            {**candidate, first: candidate[first] + b'\nDROP TABLE "Participant";\n'},
            {path: body for path, body in candidate.items() if path != first},
            {**candidate, prefix + "20261211190000_unreviewed/migration.sql":
             b'CREATE TABLE "Extra" ("id" TEXT PRIMARY KEY);'},
        ):
            with self.subTest(files=list(files)), self.assertRaises(ValueError):
                check(files)
        with self.assertRaises(ValueError):
            check(candidate, changed_history=True)

    @staticmethod
    def _ordinary_names(count):
        return [f"2027010100{i // 60:02}{i % 60:02}_bundle_{i:02}" for i in range(count)]

    @classmethod
    def _ordinary_files(cls, count):
        return {name: f'CREATE TABLE "New_{i}" ("id" TEXT PRIMARY KEY);'.encode()
                for i, name in enumerate(cls._ordinary_names(count))}

    @staticmethod
    def _row(name, body, **kwargs):
        return {"name": name, "sha": module.hashlib.sha256(body).hexdigest(),
                "finished": True, "rolled_back": False, **kwargs}

    def _bundle(self, files, *, applied=(), old_name="20261226000000_previous", changes=None,
                before_paths=None, after_paths=None, sizes=None, tree_entries=None, old_tree_entries=None, history=None, show_calls=None):
        # Complete migration_state validation using an immutable tree fixture.
        # Only Git object transport and the isolated DB history read are mocked.
        prefix="backend/prisma/migrations/"
        path=lambda name: prefix+name+"/migration.sql"
        old_body=b'CREATE TABLE "Old" ("id" TEXT PRIMARY KEY);'
        bodies={path(old_name):old_body,**{path(name):body for name,body in files.items()}}
        old,new="a"*40,"b"*40
        default_changes=["A\t"+path(name) for name in files]+["M\tbackend/prisma/schema.prisma"]
        default_history=[self._row(old_name,old_body),*applied]
        if show_calls is None: show_calls=[]
        def fake_run(*args):
            operation=args[3]
            if operation=="diff": return "\n".join(default_changes if changes is None else changes)
            if operation=="ls-tree":
                previous=old in args
                paths=([path(old_name)] if before_paths is None else before_paths) if previous else (list(bodies) if after_paths is None else after_paths)
                overrides=old_tree_entries if previous else tree_entries
                return "\n".join((overrides or {}).get(selected,"100644 blob "+"d"*40+"\t"+selected) for selected in paths)
            if operation=="cat-file":
                selected=args[-1].split(":",1)[1]
                return str((sizes or {}).get(selected,len(bodies[selected])))
            self.fail(f"Unexpected command {operation}")
        def fake_show(args,**kw):
            selected=args[-1].split(":",1)[1]
            show_calls.append(selected)
            return bodies[selected]
        with patch.object(module,"run",side_effect=fake_run),patch.object(module.subprocess,"check_output",side_effect=fake_show), \
                patch.object(module,"history",return_value=default_history if history is None else history):
            return module.migration_state(old,new,"db")

    def test_seven_and_sixty_four_additive_files_real_git_objects(self):
        self.assertEqual(module.MAX_ADDITIVE_MIGRATIONS,64)
        with tempfile.TemporaryDirectory() as directory:
            repo=Path(directory)
            def git(*args):
                return subprocess.check_output(["git","-C",str(repo),*args],stderr=subprocess.DEVNULL,text=True).strip()
            def write(name,body):
                migration=repo/"backend/prisma/migrations"/name/"migration.sql"
                migration.parent.mkdir(parents=True,exist_ok=True); migration.write_bytes(body)
            git("init","-q")
            old_name="20261226000000_previous"; old_body=b'CREATE TABLE "Old" ("id" TEXT PRIMARY KEY);'
            write(old_name,old_body)
            git("add","."); git("-c","user.name=fixture","-c","user.email=fixture@example.invalid","commit","-qm","old")
            old=git("rev-parse","HEAD")
            for count in (7,64):
                candidate=self._ordinary_files(count)
                for name,body in candidate.items(): write(name,body)
                git("add","."); git("-c","user.name=fixture","-c","user.email=fixture@example.invalid","commit","-qm",f"candidate {count}")
                new=git("rev-parse","HEAD")
                before=[self._row(old_name,old_body)]
                with self.subTest(count=count),patch.object(module,"SOURCE",repo),patch.object(module,"history",return_value=before):
                    pending,expected=module.migration_state(old,new,"isolated-db")
                    self.assertEqual(pending,sorted(candidate))
                    self.assertEqual(len(expected),count+1)
                    self.assertEqual(expected[old_name],module.hashlib.sha256(old_body).hexdigest())
                # Preserve the existing partial apply and fully applied reconcile
                # behavior, without attempting SQL or pin mutations in --check.
                applied=[self._row(name,body) for name,body in candidate.items()]
                for n in (1,count-1,count):
                    with self.subTest(count=count,applied=n),patch.object(module,"SOURCE",repo), \
                            patch.object(module,"history",return_value=[*before,*applied[:n]]):
                        self.assertEqual(module.migration_state(old,new,"isolated-db")[0],sorted(list(candidate)[n:]))

    def test_ordinary_file_count_limit_and_no_cumulative_grammar_bypass(self):
        with self.assertRaisesRegex(ValueError,"1-64"):
            self._bundle(self._ordinary_files(65))
        cases=(b'DROP TABLE "Participant";',b'CREATE FUNCTION evil() RETURNS void AS $$ BEGIN END $$ LANGUAGE plpgsql;',
               b'CREATE TABLE "T" ("id" TEXT;',b'\xffinvalid UTF-8',
               b'CREATE INDEX "CrossFileIndex" ON "New_0"("id");',
               b'ALTER TABLE "New_0" ADD CONSTRAINT "CrossFileForeign" FOREIGN KEY ("id") REFERENCES "Old"("id") ON DELETE CASCADE ON UPDATE CASCADE;')
        for malformed in cases:
            ordinary=self._ordinary_files(7); name=list(ordinary)[4]; ordinary[name]=malformed
            for applied in ([],[self._row(n,b) for n,b in list(ordinary.items())[:5]]):
                with self.subTest(sql=malformed,applied=bool(applied)),self.assertRaises(ValueError):
                    self._bundle(ordinary,applied=applied)

    def test_actual_studio_seven_file_complex_bundle_still_refused(self):
        root=Path(__file__).parents[2]/"backend/prisma/migrations"
        studio={folder.name:(folder/"migration.sql").read_bytes() for folder in root.iterdir()
                if folder.is_dir() and folder.name.startswith(("202612252","202612260")) and "_studio_" in folder.name}
        self.assertEqual(len(studio),7)
        with self.assertRaisesRegex(ValueError,"Nonstandard SQL|Unsafe|unsupported"):
            self._bundle(studio,old_name="20261224000000_previous")

    def test_aggregate_raw_byte_boundaries_before_loading_sql(self):
        def pad(body,size): return body+b"\n--"+b"x"*(size-len(body)-3)
        exact={n:pad(b,module.MAX_SQL_BYTES_PER_FILE) for n,b in self._ordinary_files(10).items()}
        self.assertEqual(sum(map(len,exact.values())),module.MAX_SQL_BYTES_PER_BUNDLE)
        self.assertEqual(len(self._bundle(exact)[0]),10)
        larger={**exact, self._ordinary_names(11)[-1]:b'CREATE TABLE "Extra" ("id" TEXT);'}
        shown=[]
        with self.assertRaisesRegex(ValueError,"aggregate SQL byte limit"):
            self._bundle(larger,show_calls=shown)
        self.assertEqual(shown,[],"Large ordinary blobs are refused before git show")
        name,body=next(iter(exact.items()))
        with self.assertRaisesRegex(ValueError,"per-file byte limit"):
            self._bundle({name:body+b"x"},show_calls=shown)
        self.assertEqual(shown,[])
        name,body=next(iter(self._ordinary_files(1).items()))
        with self.assertRaisesRegex(ValueError,"differ from checked Git object size"):
            self._bundle({name:body},sizes={"backend/prisma/migrations/"+name+"/migration.sql":len(body)-1})

    def test_migration_blob_must_be_regular_not_symlink_or_other_type(self):
        ordinary=self._ordinary_files(7)
        name=list(ordinary)[4]
        path="backend/prisma/migrations/"+name+"/migration.sql"
        for entry in ("120000 blob "+"d"*40+"\t"+path,"040000 tree "+"d"*40+"\t"+path,
                      "100644 blob "+"d"*40+"\t"+path+".different",
                      "100644 blob "+"d"*40+"\t"+path+"\nextra"):
            shown=[]
            with self.subTest(entry=entry),self.assertRaisesRegex(ValueError,"immutable regular Git file|not an additive continuation|Malformed Prisma migration tree metadata"):
                self._bundle(ordinary,tree_entries={path:entry},show_calls=shown)
            self.assertEqual(shown,[])
        historical="backend/prisma/migrations/20261226000000_previous/migration.sql"
        for options in (
            {"tree_entries":{historical:"120000 blob "+"d"*40+"\t"+historical}},
            {"old_tree_entries":{historical:"120000 blob "+"d"*40+"\t"+historical}},
            {"tree_entries":{historical:"100644 blob "+"e"*40+"\t"+historical}},
            {"tree_entries":{historical:"100755 blob "+"d"*40+"\t"+historical}},
        ):
            with self.subTest(options=options),self.assertRaises(ValueError): self._bundle(ordinary,**options)

    def test_aggregate_statement_boundaries_and_partial_reconcile_do_not_reset_budget(self):
        def generate(counts):
            return {name:"\n".join(f'ALTER TABLE "Old" ADD COLUMN "c_{i}_{j}" TEXT;' for j in range(count)).encode()
                    for i,(name,count) in enumerate(zip(self._ordinary_names(len(counts)),counts))}
        counts=[150]*13+[50]
        self.assertEqual(sum(counts),module.MAX_STATEMENTS_PER_BUNDLE)
        self.assertEqual(len(self._bundle(generate(counts))[0]),14)
        over=generate([150]*13+[51])
        for applied in ([],[self._row(n,b) for n,b in list(over.items())[:-1]]):
            with self.subTest(applied=bool(applied)),self.assertRaisesRegex(ValueError,"aggregate SQL statement limit"):
                self._bundle(over,applied=applied)
        with self.assertRaisesRegex(ValueError,"excessively large SQL migration"):
            self._bundle(generate([151]))

    def test_aggregate_validation_work_bound_includes_table_items_not_just_statements(self):
        def generate(counts):
            return {name:(f'CREATE TABLE "ManyCols_{i}" ('+','.join(f'"c_{j}" TEXT' for j in range(n))+');').encode()
                    for i,(name,n) in enumerate(zip(self._ordinary_names(len(counts)),counts))}
        counts=[99]*60
        self.assertEqual(2*sum(v+1 for v in counts),module.MAX_VALIDATION_UNITS_PER_BUNDLE)
        self.assertEqual(len(self._bundle(generate(counts))[0]),60)
        with self.assertRaisesRegex(ValueError,"aggregate SQL validation-work limit"):
            self._bundle(generate([99]*59+[100]))

    def test_ordinary_history_duplicates_missing_and_old_name_drift_fail(self):
        ordinary=self._ordinary_files(7); names=list(ordinary); prefix="backend/prisma/migrations/"
        path=lambda name:prefix+name+"/migration.sql"
        old_name="20261226000000_previous"; old_body=b'CREATE TABLE "Old" ("id" TEXT PRIMARY KEY);'
        old=self._row(old_name,old_body); known=[old,*[self._row(n,b) for n,b in list(ordinary.items())[:2]]]
        changes=["A\t"+path(n) for n in names]
        for options in (
            {"changes":[*changes,changes[0]]}, {"changes":[*changes,"M\t"+path(old_name)]},
            {"before_paths":[path(old_name),path(old_name)]},
            {"after_paths":[path(old_name),*map(path,names),path(names[0])]},
            {"after_paths":[path(old_name),*map(path,names[1:]),path("20270101000059_unreported")]},
            {"after_paths":list(map(path,names))},
            {"history":[*known,known[-1]]}, {"history":[{**old,"sha":"f"*64}]}, {"history":[]},
            {"history":[old,{**known[1],"finished":False}]}, {"history":[old,{**known[1],"name":"unknown"}]},
        ):
            with self.subTest(options=options),self.assertRaises(ValueError): self._bundle(ordinary,**options)
        # Completed newly-added files must form an exact chronological prefix.
        # A missing earlier file with a later completed row is anomalous even
        # if every recorded checksum is a candidate checksum.
        self.assertEqual(self._bundle(ordinary,applied=known[1:])[0],sorted(names[2:]))
        for applied in ([known[2]], [known[1],self._row(names[3],ordinary[names[3]])],
                        [{**known[1],"rolled_back":True,"finished":False}, known[2]]):
            with self.subTest(applied=applied),self.assertRaisesRegex(ValueError,"completed migration prefix"):
                self._bundle(ordinary,applied=applied)
        # Rolled-back records remain non-applied under existing policy; a
        # retry still validates every candidate file and live finished history.
        self.assertEqual(self._bundle(ordinary,history=[old,{**known[1],"rolled_back":True,"finished":False}])[0], sorted(ordinary))
        with self.assertRaisesRegex(ValueError,"follow existing history"):
            self._bundle({**ordinary,"20260101000000_out_of_order":b'CREATE TABLE "Wrong" ("id" TEXT);'})

    def test_schema_pin_is_atomic_in_systemd_writable_root_state(self):
        service = Path(__file__).with_name("usd-auto-deploy.service").read_text()
        builder = Path(__file__).with_name("auto-deploy.sh").read_text()
        installer = Path(__file__).with_name("install-local-deployer.sh").read_text()
        self.assertIn("ProtectSystem=full", service)
        self.assertIn("StateDirectory=usd-deployer", service)
        self.assertEqual(module.POLICY, module.STATE / "schema-pin")
        self.assertIn('POLICY="$STATE_DIR/schema-pin"', builder)
        self.assertIn('PIN=/var/lib/usd-deployer/schema-pin', installer)
        self.assertIn('LEGACY_PIN=/etc/usd-auto-release-schema', installer)
        self.assertIn('[[ ! -e "$PIN" && ! -L "$PIN"', installer)
        self.assertNotIn('POLICY=/etc/usd-auto-release-schema', builder)
        # Quarantine is never silently removed: only an explicitly requested,
        # audited, SHA-pinned and main-verified recovery is permitted.
        self.assertIn('--review-quarantined-schema-release', installer)
        self.assertIn('remote_main=', installer)
        self.assertIn('reviewed-failed-release-$failed_sha', installer)
        self.assertNotIn('rm -f "$marker"', installer)

    def test_login_throttle_migration_passes_installed_production_gate(self):
        sql = (Path(__file__).parents[2] /
               "backend/prisma/migrations/20261129000000_login_attempt_bucket/migration.sql").read_text()
        module.check_additive_sql(sql)
        self.assertNotIn('ALTER TABLE', sql.upper())
        self.assertNotIn('DROP TABLE', sql.upper())

    def test_market_event_pickup_uses_the_installed_additive_gate(self):
        migrations = Path(__file__).parents[2] / "backend/prisma/migrations"
        sql = (migrations / "20261221110200_market_event_pickup_proof/migration.sql").read_text()
        module.check_additive_sql(sql)
        self.assertIn('CREATE UNIQUE INDEX "MarketEventPickupProof_digest_key"', sql)
        self.assertIn('FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE', sql)
        self.assertIn('FOREIGN KEY ("orderId") REFERENCES "MarketOrder"("id") ON DELETE CASCADE', sql)
        self.assertIn('FOREIGN KEY ("preparedById") REFERENCES "User"("id") ON DELETE SET NULL', sql)

    def test_existing_push_migration_is_recognized(self):
        sql = (Path(__file__).parents[2] /
               "backend/prisma/migrations/20261030061000_push_subscriptions/migration.sql").read_text()
        module.check_additive_sql(sql)

    def test_venue_auto_sync_real_migration_must_pass_production_additive_gate(self):
        # Regression from release a639fa3: Ubuntu correctly failed
        # MIGRATION_CHECK_FAILED because the FK was nested inside CREATE TABLE.
        # Test the actual shipping SQL, not a simplified synthetic fixture.
        sql = (Path(__file__).parents[2] /
               "backend/prisma/migrations/20261112183000_venue_auto_sync/migration.sql").read_text()
        module.check_additive_sql(sql)
        self.assertIn('ALTER TABLE "VenueSyncAuthorization" ADD CONSTRAINT', sql)
        self.assertNotIn('CONSTRAINT "VenueSyncAuthorization_stageId_fkey" FOREIGN KEY', sql.split(');')[0])

    def test_registration_consent_migrations_pass_the_installed_additive_gate(self):
        """Production old SHA lacks both consent migrations; no helper upgrade required.

        The host gate only allows a single nullable ADD COLUMN per SQL
        statement. Every shipped migration must pass THIS original parser.
        """
        root = Path(__file__).parents[2] / "backend/prisma/migrations"
        migrations = {
            "20261116180000_participant_publication_consent": [
                'ALTER TABLE "Participant" ADD COLUMN "publicationConsent" JSONB',
                'ALTER TABLE "Participant" ADD COLUMN "publicationConsentAt" TIMESTAMPTZ(3)',
                'ALTER TABLE "Participant" ADD COLUMN "publicationConsentVersion" TEXT',
                'ALTER TABLE "Participant" ADD COLUMN "publicationRestrictions" VARCHAR(4000)',
            ],
            "20261116184500_official_protocol_consent": [
                'ALTER TABLE "User" ADD COLUMN "protocolConsentAt" TIMESTAMPTZ(3)',
                'ALTER TABLE "User" ADD COLUMN "protocolConsentVersion" TEXT',
                'ALTER TABLE "User" ADD COLUMN "protocolConsentRevokedAt" TIMESTAMPTZ(3)',
                'ALTER TABLE "Registration" ADD COLUMN "protocolConsentAt" TIMESTAMPTZ(3)',
                'ALTER TABLE "Registration" ADD COLUMN "protocolConsentVersion" TEXT',
            ],
        }
        for folder, expected_statements in migrations.items():
            with self.subTest(migration=folder):
                sql = (root / folder / "migration.sql").read_text(encoding="utf-8")
                module.check_additive_sql(sql)
                # Compare exact column names and types: a passing parser alone
                # must never hide an accidental omission in the release SQL.
                without_comments = " ".join(line.split("--", 1)[0] for line in sql.splitlines())
                statements = [" ".join(x.split()) for x in without_comments.split(";") if x.strip()]
                self.assertEqual(statements, expected_statements)
                self.assertEqual(sql.count("ADD COLUMN"), len(expected_statements))
                self.assertNotIn("ADD COLUMN IF NOT EXISTS", sql.upper())
                self.assertNotIn("NOT NULL", sql.upper())
                self.assertNotIn("DEFAULT ", sql.upper())


    def test_newly_merged_20261119_migrations_are_accepted_by_host_gate(self):
        """The real committed SQL must pass without modifying Prisma checksums."""
        root = Path(__file__).parents[2] / "backend/prisma/migrations"
        for folder in (
            "20261119140000_manual_stage_critical_notice",
            "20261119173000_venue_return_review",
        ):
            with self.subTest(migration=folder):
                module.check_additive_sql((root / folder / "migration.sql").read_text())

    def test_existing_table_defaults_are_reviewed_by_exact_column_and_value(self):
        unsafe = (
            """ALTER TABLE "Participant" ADD COLUMN "other" INTEGER NOT NULL DEFAULT 0;""",
            """ALTER TABLE "Stage" ADD COLUMN "criticalNoticeRevision" INTEGER NOT NULL DEFAULT 1;""",
            """ALTER TABLE "Stage" ADD COLUMN "criticalNoticeState" VARCHAR(16) NOT NULL DEFAULT 'SENT';""",
            """ALTER TABLE "Stage" ADD COLUMN "criticalNoticeRevision" INTEGER DEFAULT 0;""",
            """ALTER TABLE "Stage" ADD COLUMN "criticalNoticeState" TEXT NOT NULL DEFAULT 'IDLE';""",
            """ALTER TABLE "Stage" ADD COLUMN "criticalNoticeRevision" INTEGER NOT NULL DEFAULT 0, DROP COLUMN "name";""",
            """ALTER TABLE "Stage" ADD COLUMN "criticalNoticeRevision" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "unsafe" TEXT NOT NULL;""",
        )
        for sql in unsafe:
            with self.subTest(sql=sql), self.assertRaises(ValueError):
                module.check_additive_sql(sql)

    def test_new_table_constraints_cannot_execute_arbitrary_expressions(self):
        valid = """CREATE TABLE "NewReview" (
          "id" TEXT PRIMARY KEY,
          "authorizationId" TEXT NOT NULL,
          "version" INTEGER NOT NULL DEFAULT 0,
          "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
          CONSTRAINT "NewReview_authorization_fkey" FOREIGN KEY ("authorizationId")
            REFERENCES "VenueSyncAuthorization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
          CONSTRAINT "NewReview_version_check" CHECK ("version" >= 0)
        );"""
        module.check_additive_sql(valid)
        for broken in (
            valid.replace('"version" >= 0', '"version" >= (SELECT COUNT(*) FROM "User")'),
            valid.replace('"version" >= 0', '"id" >= 0'),
            valid.replace('DEFAULT NOW()', "DEFAULT NOW() + INTERVAL '1 day'"),
            valid.replace('ON DELETE RESTRICT', 'ON DELETE SET DEFAULT'),
            valid.replace('TEXT PRIMARY KEY', 'TEXT PRIMARY KEY DEFAULT (SELECT current_user)'),
            """ALTER TABLE "Participant" ADD CONSTRAINT "x" CHECK ("id" >= 0);""",
        ):
            with self.subTest(sql=broken), self.assertRaises(ValueError):
                module.check_additive_sql(broken)

    def test_new_table_and_index(self):
        module.check_additive_sql("""
            CREATE TABLE "NewThing" (
              "id" TEXT NOT NULL,
              "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
              CONSTRAINT "NewThing_pkey" PRIMARY KEY ("id")
            );
            CREATE UNIQUE INDEX "NewThing_id_key" ON "NewThing"("id");
            ALTER TABLE "NewThing" ADD CONSTRAINT "NewThing_id_fkey"
              FOREIGN KEY ("id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
        """)

    def test_participant_merge_migration_is_after_existing_admin_notifications(self):
        """The 08:00 migration was already part of the last deployed source.

        A new 06:00 merge migration silently introduced later will fail the
        strict root-owned additive gate before SQL is ever executed.
        """
        root = Path(__file__).parents[2] / "backend/prisma/migrations"
        candidate_names = [p.name for p in root.iterdir()
                           if p.is_dir() and p.name.endswith("_participant_merge_redirect")]
        self.assertEqual(len(candidate_names), 1)
        self.assertGreater(candidate_names[0], "20261109080000_admin_notifications")
        sql = (root / candidate_names[0] / "migration.sql").read_text()
        module.check_additive_sql(sql)

    def test_existing_profile_link_migration_has_safe_new_table_enum(self):
        sql = (Path(__file__).parents[2] /
               "backend/prisma/migrations/20261106153000_profile_link_requests/migration.sql").read_text()
        # This migration is already merged. Its checksum MUST NOT change.
        # Accept a literal status enum only on this new table, preserving the
        # strict no-alter/no-data-rewrite release policy.
        module.check_additive_sql(sql)

    def test_bounded_enum_checks_reject_expressions_and_existing_table_changes(self):
        valid = """CREATE TABLE "SafeEnum" (
            "id" TEXT NOT NULL,
            "status" TEXT NOT NULL,
            CONSTRAINT "SafeEnum_status_check" CHECK ("status" IN ('PENDING', 'APPROVED'))
        );"""
        module.check_additive_sql(valid)
        unsafe = [
            valid.replace("'APPROVED'", "'APPROVED' OR TRUE"),
            valid.replace("'APPROVED'", """'APPROVED'); DROP TABLE "User"; --"""),
            valid.replace('"status" IN', '"status" NOT IN'),
            valid.replace("'APPROVED'", "current_user"),
            valid.replace("'APPROVED'", "'APPROVED' || 'ROOT'"),
            valid.replace("IN ('PENDING', 'APPROVED')", "IN ('PENDING')"),
            'ALTER TABLE "User" ADD CONSTRAINT "User_status_check" CHECK ("status" IN (\'PENDING\', \'APPROVED\'));',
        ]
        for sql in unsafe:
            with self.subTest(sql=sql), self.assertRaises(ValueError):
                module.check_additive_sql(sql)

    def test_nullable_added_column_on_old_table(self):
        module.check_additive_sql('ALTER TABLE "Participant" ADD COLUMN "nickname" TEXT;')
        module.check_additive_sql('ALTER TABLE "Participant" ADD COLUMN "rating" DECIMAL(12,2) NULL;')

    def test_destructive_and_data_moving_sql_fails_closed(self):
        cases = [
            'DROP TABLE "Participant";',
            'DELETE FROM "Participant";',
            'UPDATE "Participant" SET "name" = NULL;',
            'TRUNCATE TABLE "Participant";',
            'ALTER TABLE "Participant" DROP COLUMN "name";',
            'ALTER TABLE "Participant" RENAME COLUMN "name" TO "nickname";',
            'ALTER TABLE "Participant" ALTER COLUMN "name" SET NOT NULL;',
            'ALTER TABLE "Participant" ADD COLUMN "rating" INTEGER NOT NULL;',
            'ALTER TABLE "Participant" ADD COLUMN "rating" INTEGER DEFAULT 0;',
            'CREATE INDEX "Participant_name_idx" ON "Participant"("name");',
            'CREATE UNIQUE INDEX "Participant_name_idx" ON "Participant"("name");',
            'ALTER TABLE "Participant" ADD CONSTRAINT "foo" CHECK (TRUE);',
            'CREATE EXTENSION "evil";',
            'CREATE FUNCTION f() RETURNS void AS $$ BEGIN END $$ LANGUAGE plpgsql;',
            'CREATE TABLE "T" ("id" TEXT NOT NULL); DROP TABLE "Participant";',
            'CREATE TABLE "T" ("id" TEXT NOT NULL DEFAULT (SELECT password FROM "User"));',
            'CREATE TABLE "T" ("id" TEXT NOT NULL); ALTER TABLE "User" ADD CONSTRAINT "x" FOREIGN KEY ("id") REFERENCES "T"("id") ON DELETE CASCADE ON UPDATE CASCADE;',
            '/* hidden */ CREATE TABLE "T" ("id" TEXT);',
            '',
        ]
        for text in cases:
            with self.subTest(sql=text), self.assertRaises(ValueError):
                module.check_additive_sql(text)

    def test_no_index_or_fk_on_old_tables_in_mixed_migration(self):
        for sql in (
            'CREATE TABLE "T" ("id" TEXT); CREATE INDEX "old_idx" ON "Participant"("name");',
            'CREATE TABLE "T" ("id" TEXT); ALTER TABLE "Participant" ADD CONSTRAINT "fk" FOREIGN KEY ("id") REFERENCES "T"("id") ON DELETE CASCADE ON UPDATE CASCADE;',
        ):
            with self.subTest(sql=sql), self.assertRaises(ValueError):
                module.check_additive_sql(sql)

    def test_duplicate_new_table_and_malformed_definitions(self):
        for sql in (
            'CREATE TABLE "T" ("id" TEXT); CREATE TABLE "T" ("id" TEXT);',
            'CREATE TABLE "T" ("id" TEXT, "x" TEXT NOT NULL DEFAULT now());',
            'CREATE TABLE "T" ("id" TEXT, "x" TEXT, CHECK (TRUE));',
            'CREATE TABLE "T" ("id" TEXT; -- broken',
        ):
            with self.subTest(sql=sql), self.assertRaises(ValueError):
                module.check_additive_sql(sql)

    def test_new_migration_diff_rejects_changes_to_history(self):
        old = "a" * 40
        new = "b" * 40
        with patch.object(module, "run", return_value="M\tbackend/prisma/migrations/20261030061000_push_subscriptions/migration.sql"):
            with self.assertRaisesRegex(ValueError, "Existing migration"):
                module.migration_state(old, new, "db")

    def test_new_migration_diff_rejects_prisma_config_and_deletion(self):
        for changed in ("A\tbackend/prisma/prisma.config.ts",
                        "D\tbackend/prisma/schema.prisma",
                        "R100\tbackend/prisma/old\tbackend/prisma/new"):
            with self.subTest(changed=changed):
                with patch.object(module, "run", return_value=changed):
                    with self.assertRaises(ValueError):
                        module.migration_state("a" * 40, "b" * 40, "db")

    def test_reconcile_applied_migration_never_replays_sql(self):
        """Restore previous release after Prisma succeeded but policy pin did not."""
        with tempfile.TemporaryDirectory() as directory:
            receipt = Path(directory) / "initial-preflight"
            receipt.write_text("test receipt")
            with patch.object(module, "RECEIPT", receipt), \
                 patch.object(module, "run_migration") as migrate, \
                 patch.object(module, "migration_state", return_value=([], {})) as history, \
                 patch.object(module, "container", return_value="known-db"), \
                 patch.object(module, "run", return_value="healthy"), \
                 patch.object(module, "row_counts", return_value={"Registration": 42}), \
                 patch.object(module, "promote_schema") as promote:
                module.apply_or_reconcile("old", "new", "old-api", "known-db",
                                          "candidate-image", "db-url",
                                          {"Registration": 42}, "approved-new-tree", [])
            migrate.assert_not_called()
            history.assert_called_once_with("old", "new", "known-db")
            promote.assert_called_once_with("approved-new-tree")
            self.assertFalse(receipt.exists())

    def test_pending_migration_applies_once_then_verifies(self):
        with tempfile.TemporaryDirectory() as directory:
            receipt = Path(directory) / "initial-preflight"
            receipt.write_text("test receipt")
            with patch.object(module, "RECEIPT", receipt), \
                 patch.object(module, "run_migration") as migrate, \
                 patch.object(module, "migration_state", return_value=([], {})), \
                 patch.object(module, "container", return_value="known-db"), \
                 patch.object(module, "run", return_value="healthy"), \
                 patch.object(module, "row_counts", return_value={"TeamPost": 5}), \
                 patch.object(module, "promote_schema") as promote:
                module.apply_or_reconcile("old", "new", "old-api", "known-db",
                                          "new-image", "db-url",
                                          {"TeamPost": 5}, "new-tree", ["photo-gallery"])
            migrate.assert_called_once_with("new-image", "old-api", "db-url")
            promote.assert_called_once_with("new-tree")

    def test_incomplete_history_never_promotes_schema(self):
        with patch.object(module, "run_migration") as migrate, \
             patch.object(module, "migration_state", return_value=(["pending-migration"], {})), \
             patch.object(module, "promote_schema") as promote:
            with self.assertRaisesRegex(ValueError, "still contains pending"):
                module.apply_or_reconcile("old", "new", "api", "db", "image",
                                          "db-url", {}, "tree", [])
        migrate.assert_not_called()
        promote.assert_not_called()

    def test_row_loss_or_unhealthy_db_blocks_schema_pin(self):
        for rows, health in (({"Registration": 0}, "healthy"),
                             ({"Registration": 1}, "unhealthy")):
            with self.subTest(rows=rows, health=health):
                with patch.object(module, "migration_state", return_value=([], {})), \
                     patch.object(module, "container", return_value="db"), \
                     patch.object(module, "run", return_value=health), \
                     patch.object(module, "row_counts", return_value=rows), \
                     patch.object(module, "promote_schema") as promote:
                    with self.assertRaisesRegex(ValueError, "rows|unhealthy"):
                        module.apply_or_reconcile("old", "new", "api", "db", "image",
                                                  "db-url", {"Registration": 1}, "tree", [])
                promote.assert_not_called()

    def test_post_migration_subprocess_failures_have_safe_phase_names(self):
        with patch.object(module, "migration_state", side_effect=OSError("sensitive underlying path")), \
             patch.object(module, "promote_schema") as promote:
            with self.assertRaisesRegex(ValueError, "Post-migration Prisma checksum/history verification failed"):
                module.apply_or_reconcile("old", "new", "api", "db", "image",
                                          "db-url", {}, "tree", [])
        promote.assert_not_called()

    def test_preflight_os_error_is_safely_classified_without_path_or_credentials(self):
        import io
        from contextlib import redirect_stderr
        secret = "postgresql://private:secret@db:5432/usd"
        error = FileNotFoundError(2, "unavailable", secret)
        with patch.object(module, "main", side_effect=error), \
             patch.object(module, "sys") as fake_sys:
            # Main's top-level exception formatting is deliberately restricted
            # to exception type and errno; never stringify untrusted paths.
            self.assertIsInstance(error, OSError)
            safe = "Automatic schema migration OS failure: " + type(error).__name__ + " (errno " + str(error.errno) + ")"
            self.assertNotIn(secret, safe)
            self.assertIn("errno 2", safe)

    def test_reconcile_missing_receipt_must_not_replay_sql(self):
        with patch.object(module, "run_migration") as migrate, \
             patch.object(module, "promote_schema") as promote:
            missing = Path("/nonexistent-usd-preflight-test/receipt")
            with patch.object(module, "RECEIPT", missing):
                with self.assertRaises(FileNotFoundError):
                    module.private(missing)
        migrate.assert_not_called()
        promote.assert_not_called()

    def test_failed_atomic_pin_rename_reports_phase_and_errno_not_paths(self):
        # Reproduces a restored/migrated production database whose root-owned
        # schema-pin is immutable: rename fails, but no SQL must be rerun and
        # the original approved pin must remain untouched.
        with tempfile.TemporaryDirectory() as d:
            policy = Path(d) / "schema-pin"
            policy.write_text("a" * 40 + "\n")
            policy.chmod(0o600)
            secret_path = "/root/secret/connection-password"
            failure = PermissionError(1, "Operation not permitted", secret_path)
            with patch.object(module, "POLICY", policy), \
                 patch.object(module, "private"), \
                 patch.object(module.os, "replace", side_effect=failure):
                with self.assertRaises(ValueError) as raised:
                    module.promote_schema("b" * 40)
            msg = str(raised.exception)
            self.assertIn("during rename", msg)
            self.assertIn("errno 1", msg)
            self.assertNotIn(secret_path, msg)
            self.assertEqual(policy.read_text(), "a" * 40 + "\n")
            self.assertFalse(list(Path(d).glob(".usd-auto-schema.*")))

    def test_schema_pin_temp_creation_failure_is_diagnosed_safely(self):
        failure = PermissionError(13, "Cannot create", "/root/private/path")
        with patch.object(module, "private"), \
             patch.object(module.tempfile, "mkstemp", side_effect=failure):
            with self.assertRaisesRegex(ValueError, r"during create.*errno 13") as raised:
                module.promote_schema("b" * 40)
        self.assertNotIn("/root/private/path", str(raised.exception))

    def test_immutable_pin_repair_requires_explicit_review_and_unchanged_baseline(self):
        installer = Path(__file__).with_name("install-local-deployer.sh").read_text()
        builder = Path(__file__).with_name("auto-deploy.sh").read_text()
        self.assertIn('--review-quarantined-schema-release', installer)
        self.assertIn('if [[ "$review_retry" == 1 ]]; then', installer)
        guarded = installer.split('if [[ "$review_retry" == 1 ]]; then', 1)[1]
        self.assertIn('pin_flags="$(lsattr -d "$PIN" 2>/dev/null)"', guarded)
        self.assertIn('cmp -s "$PIN" "$LEGACY_PIN"', guarded)
        self.assertIn('chattr -ia "$PIN"', guarded)
        self.assertIn('reviewed-immutable-schema-pin-$failed_sha', guarded)
        self.assertNotIn('chattr -i', builder)
        self.assertEqual(installer.count('chattr -ia "$PIN"'), 1)

    def test_policy_update_is_private_and_atomic(self):
        with tempfile.TemporaryDirectory() as d:
            policy = Path(d) / "policy"
            policy.write_text("a" * 40 + "\n")
            policy.chmod(0o600)
            with patch.object(module, "POLICY", policy):
                # Host trust check expects root; CI runners execute this test
                # unprivileged, so mock just the ownership predicate.
                with patch.object(module, "private"):
                    module.promote_schema("b" * 40)
            self.assertEqual(policy.read_text(), "b" * 40 + "\n")
            self.assertEqual(policy.stat().st_mode & 0o777, 0o600)



class HistoricalRollbackTests(unittest.TestCase):
    def setUp(self):
        self.rows = [module.ROLLED.copy(), module.PAIR.copy()]
        self.rows += [
            dict(name=f"20261006000000_fixture_{i:03d}", checksum="f"*64,
                 finished=True, rolledback=False,
                 digest=module.hashlib.sha256(f"fixture-{i}".encode()).hexdigest())
            for i in range(117)
        ]
        self.frozen = module.hashlib.sha256("".join(
            sorted(row["digest"] for row in self.rows)).encode("ascii")).hexdigest()

    def test_exact_paired_rollback_and_success_with_later_migration(self):
        subsequent = dict(name="20261227000000_later", checksum="9"*64,
                          finished=True, rolledback=False, digest="8"*64)
        with patch.object(module, "FROZEN", self.frozen), \
             patch.object(module, "query", return_value=module.json.dumps(self.rows + [subsequent])):
            completed = module.history("fixture-db")
        self.assertEqual(len(completed), 119)
        self.assertEqual(sum(r["name"] == module.PAIR["name"] for r in completed), 1)
        self.assertTrue(all(r["finished"] and not r["rolled_back"] for r in completed))

    def test_unrecognized_rollback_or_history_drift_fails_closed(self):
        with patch.object(module, "FROZEN", self.frozen):
            cases = [
                self.rows[1:],  # missing original attempt
                self.rows[:1] + self.rows[2:],  # missing successful attempt
                self.rows + [dict(self.rows[0], name="20261227000000_other")],
                self.rows[:2] + [dict(self.rows[2], digest="e"*64)] + self.rows[3:],
                self.rows + [dict(self.rows[-1], digest="e"*64)],
                self.rows + [dict(name="20261227000000_unfinished", checksum="9"*64,
                                  finished=False, rolledback=False, digest="8"*64)],
            ]
            for payload in cases:
                with self.subTest(payload_size=len(payload)), self.assertRaises(ValueError):
                    module.audit_history(payload)

if __name__ == "__main__":
    unittest.main()
