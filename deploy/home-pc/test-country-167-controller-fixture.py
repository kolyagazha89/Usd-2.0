#!/usr/bin/env python3
"""Synthetic exact-source fixture lifecycle; no host or SQL actions."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import unittest

HERE = Path(__file__).parent

def load(name, file):
    spec = importlib.util.spec_from_file_location(name, HERE/file)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

m = load('country_controller_fixture', 'country-167-controller-fixture.py')
f = load('country_evidence_fixture', 'test-country-167-release-evidence.py')
NOW = f.NOW
H = f.H
N = 'a'*32
N2 = 'b'*32
A = 'c'*32

class TestController(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Real local synthetic Git source built by existing fixture. Replace
        # identities solely to exercise the exact release binding predicates;
        # never claim this fixture proves real commit/tree identity or deployment.
        f.TestCountry167Evidence.setUpClass()
        cls.source = f.TestCountry167Evidence()
        cls.plan = deepcopy(cls.source.plan)
        cls.plan['old']['commit'] = m.PREDECESSOR
        cls.plan['new']['commit'] = m.CANDIDATE
        cls.plan['new']['tree'] = m.CANDIDATE_TREE

    @classmethod
    def tearDownClass(cls):
        f.TestCountry167Evidence.tearDownClass()

    def controller(self, ledger=None, plan=None):
        return m.FixtureOnlyController(deepcopy(self.plan if plan is None else plan),
                                       m.FixtureLedger() if ledger is None else ledger)

    def evidence(self, nonce=N):
        e = self.source.evidence(self.plan)
        e['nonce'] = nonce
        e['maintenance']['nonce'] = nonce
        e['maintenance']['marker_sha'] = m.hashlib.sha256((nonce+'\n').encode()).hexdigest()
        e['backups']['nonce'] = nonce
        package=e['controllers']['package_manifest']
        package.update(host_adapter=H('a'),lab_adapter=H('b'),post_sql_app_recovery_adapter=H('c'))
        e['controllers'].update(host_adapter_sha=H('a'),lab_adapter_sha=H('b'),package_sha=m.digest(package))
        return e

    def prep(self, e=None, nonce=N, retry=None):
        e = self.evidence(nonce) if e is None else e
        return {'version': 1, 'purpose': m.PREP_PURPOSE, 'authority': m.FIXTURE_AUTHORITY,
                'nonce': nonce, 'plan_sha': m.digest(self.plan), 'package_sha': e['controllers']['package_sha'],
                'baseline_sha': H('1'), 'database_identity_sha': e['database']['identity_sha'],
                'not_before': e['guard_started_at']-1, 'expires_at': e['expires_at'],
                'window_seconds': e['expires_at']-e['guard_started_at'], 'retry_of': retry,
                'confirmation_receipt_sha': H('2') if retry is None else H('8')}

    def begin(self, c=None, e=None, nonce=N, retry=None):
        c = self.controller() if c is None else c
        e = self.evidence(nonce) if e is None else e
        state = c.begin(self.prep(e, nonce, retry), e['guard_started_at'])
        e['budget'] = state['active_guard']['budget']
        return c, e

    def quiesced(self, c=None, e=None):
        c, e = self.begin(c, e)
        c.maintenance_begun(e['maintenance'], e['maintenance']['planned_at'])
        q = {'nonce': e['nonce'], 'baseline_sha': H('1'), 'database_identity_sha': e['database']['identity_sha'],
             'observed_at': e['writers_quiesced_at'], 'receipt_sha': H('3'), 'no_active_writers': True,
             'no_prepared_transactions': True}
        c.writers_quiesced(q, q['observed_at'])
        return c, e

    def ready(self):
        c, e = self.quiesced()
        report = c.restored(e, NOW)
        request = report['approval_request']
        approval = {'version': 1, 'purpose': m.APPLY_PURPOSE, 'authority': m.FIXTURE_AUTHORITY,
                    'approval_nonce': A, 'attempt_nonce': N, 'approval_request_sha': report['approval_request_sha'],
                    **{k: request[k] for k in ('plan_sha', 'evidence_sha', 'package_sha', 'candidate',
                                              'predecessor', 'schema_pin')},
                    'issued_at': NOW, 'expires_at': NOW+120, 'confirmation_receipt_sha': H('4'),
                    'one_use_required': True}
        r = {'nonce': N, **{k: request[k] for k in ('plan_sha', 'evidence_sha', 'package_sha', 'schema_pin')},
             'baseline_sha': H('1'), 'database_identity_sha': e['database']['identity_sha'], 'checked_at': NOW,
             'receipt_sha': H('5'), 'checks': dict.fromkeys(('exact_main_source_pin_and_package',
                 'same_guard_and_maintenance_nonce', 'writers_still_quiesced', 'no_prepared_transactions',
                 'backup_pair_reverified', 'restore_receipts_frozen', 'no_sql_or_release_artifacts'), True)}
        return c, e, report, approval, r

    def abort_proof(self, c, now):
        g = c.snapshot()['active_guard']; marker = g['maintenance']
        return {'nonce': g['nonce'], 'plan_sha': g['plan_sha'], 'package_sha': g['package_sha'],
                'baseline_sha': g['baseline_sha'], 'database_identity_sha': g['database_identity_sha'],
                'old_candidate': m.PREDECESSOR, 'schema_pin': self.plan['predecessor_schema_pin'],
                'maintenance_marker_sha': marker['marker_sha'] if marker else None,
                'maintenance_state': 'CLEARED_AFTER_VERIFIED_READINESS' if marker else 'NO_MARKER_CREATED',
                'verified_at': now, 'receipt_sha': H('6'), 'checks': dict.fromkeys(('exact_old_app_resumed',
                  'old_public_and_api_ready', 'no_sql_or_release_artifacts', 'original_schema_pin_unchanged',
                  'lab_cleanup_verified', 'backups_retained'), True)}

    def assert_hold(self, state):
        for k in ('durably_persisted', 'production_evidence_authenticated', 'release_authorized',
                  'admit_release', 'live_apply', 'feature_activation'):
            self.assertIs(state[k], False)
        self.assertIs(state['fixture_only'], True)

    def test_exact_plan_refuses_other_sha_tree_or_profile(self):
        for mutate in (lambda p:p['new'].update(commit='1'*40), lambda p:p['new'].update(tree='1'*40),
                       lambda p:p['old'].update(commit='1'*40), lambda p:p.update(profile='market-125-152-v1'),
                       lambda p:p['scope'].update(live_apply=True)):
            p=deepcopy(self.plan); mutate(p)
            with self.subTest(mutate=mutate), self.assertRaises((ValueError,RuntimeError)):
                self.controller(plan=p)
        self.assert_hold(self.controller().snapshot())

    def test_reservation_precedes_guard_and_no_replay_after_crash(self):
        c=self.controller();e=self.evidence();p=self.prep(e)
        with self.assertRaises(m.InjectedStop):c.begin(p,e['guard_started_at'],inject_after_reservation=True)
        s=c.snapshot();self.assertIsNone(s['active_guard']);self.assertEqual(len(s['markers']),1)
        self.assertEqual(s['events'],[('BACKUP_RESERVATION_CONSUMED_FIXTURE',N)])
        with self.assertRaises(m.Refused):c.begin(p,e['guard_started_at'])
        p.update(nonce=N2)
        with self.assertRaises(m.Refused):c.begin(p,e['guard_started_at'])
        p.update(confirmation_receipt_sha=H('8'))
        with self.assertRaises(m.Refused):c.begin(p,e['guard_started_at'])
        p.update(retry_of=N)
        with self.assertRaises(m.Refused):c.begin(p,e['guard_started_at'])

    def test_global_three_per_day_and_malformed_history(self):
        e=self.evidence();now=e['guard_started_at']; rows=[{'version':1,'candidate':ch*40,'previous':'f'*40,
              'schema_pin':'e'*40,'attempt':1,'started_at':now-2} for ch in ('1','2','3')]
        for existing in (rows,rows[:1]*2,[{**rows[0],'attempt':2}]):
            c=self.controller(m.FixtureLedger(existing))
            with self.assertRaises(m.Refused): c.begin(self.prep(e),now)
            self.assertIsNone(c.snapshot()['active_guard'])
        c=self.controller(m.FixtureLedger([{**x,'started_at':now-86401} for x in rows]));s=c.begin(self.prep(e),now)
        self.assertEqual(s['active_guard']['budget']['recent_reserved_count'],1)

    def test_only_exact_safe_abort_allows_one_retry(self):
        c,e=self.begin();now=e['guard_started_at'];s=c.safe_abort(self.abort_proof(c,now),now)
        self.assertIsNone(s['active_guard']);self.assertEqual(s['finished'][N]['phase'],'ABORTED_SAFE')
        e2=self.evidence(N2);e2['guard_started_at']=now+1;e2['expires_at']+=1
        p=self.prep(e2,N2,N);p['confirmation_receipt_sha']=H('2')
        with self.assertRaises(m.Refused):c.begin(p,now+1)
        p=self.prep(e2,N2,N);p['package_sha']=H('f')
        with self.assertRaises(m.Refused):c.begin(p,now+1)
        s=c.begin(self.prep(e2,N2,N),now+1);self.assertEqual(s['active_guard']['budget']['marker']['attempt'],2)
        self.assertEqual(s['active_guard']['budget']['prior_marker'],s['markers'][0]);c.safe_abort(self.abort_proof(c,now+1),now+1)
        p=self.prep(e2,'d'*32,N);p['not_before']=now
        with self.assertRaises(m.Refused):c.begin(p,now+1)

    def test_guard_then_maintenance_then_quiesce_then_restore(self):
        c,e=self.begin();self.assertEqual([x[0] for x in c.snapshot()['events']],
            ['BACKUP_RESERVATION_CONSUMED_FIXTURE','GUARD_CREATED_FIXTURE'])
        with self.assertRaises(m.Refused):c.restored(e,e['guard_started_at'])
        with self.assertRaises(m.Refused):c.writers_quiesced({},e['guard_started_at'])
        bad=deepcopy(e['maintenance']);bad['nonce']=N2
        with self.assertRaises(ValueError):c.maintenance_begun(bad,e['maintenance']['planned_at'])
        c.maintenance_begun(e['maintenance'],e['maintenance']['planned_at']);self.assertEqual(c.snapshot()['active_guard']['phase'],'MAINTENANCE_PLANNED')
        with self.assertRaises(m.Refused):c.restored(e,e['maintenance']['planned_at'])

    def test_restore_shape_and_same_evidence_binding(self):
        for mutate in (lambda e:e['backups'].update(media_restore_verified=False),
                       lambda e:e['dormancy']['registry']['countries']['KZ'].update(enabled=True),
                       lambda e:e['budget'].update(recent_reserved_count=2),
                       lambda e:e['database'].update(identity_sha=H('3')),
                       lambda e:e.update(expires_at=e['expires_at']+1)):
            c,e=self.quiesced();mutate(e)
            with self.subTest(mutate=mutate),self.assertRaises((ValueError,RuntimeError)):c.restored(e,NOW)
            self.assertEqual(c.snapshot()['active_guard']['phase'],'WRITERS_QUIESCED')
        c,e,report,a,r=self.ready();self.assertIsNone(report['approval_request']['authorization'])
        self.assertEqual(c.snapshot()['active_guard']['phase'],'RESTORE_VERIFIED_HOLD')
        with self.assertRaises(m.Refused):c.consume_confirmation(e,report['approval_request'],r,NOW)
        changed=deepcopy(e);changed['source']['ci_sha']=H('7')
        with self.assertRaises(m.Refused):c.consume_confirmation(changed,a,r,NOW)

    def test_market_and_generic_adapter_bytes_not_country_package(self):
        for name,key in (('reviewed-complex-host.py','host_adapter'),('reviewed-market-archive.py','lab_adapter'),
                         ('reviewed-app-recovery.py','post_sql_app_recovery_adapter')):
            e=self.evidence();package=e['controllers']['package_manifest']; package[key]=m.SOURCES[name]
            if key=='host_adapter':e['controllers']['host_adapter_sha']=package[key]
            if key=='lab_adapter':e['controllers']['lab_adapter_sha']=package[key]
            e['controllers']['package_sha']=m.digest(package);c,e=self.quiesced(e=e)
            with self.subTest(name=name),self.assertRaises(m.Refused):c.restored(e,NOW)

    def test_second_confirmation_exact_scope_freshness_and_recheck(self):
        for mutate in (lambda a:a.update(package_sha=H('f')),lambda a:a.update(attempt_nonce=N2),
                       lambda a:a.update(evidence_sha=H('f')),lambda a:a.update(approval_nonce=N),
                       lambda a:a.update(expires_at=NOW),lambda a:a.update(issued_at=NOW-1),
                       lambda a:a.update(confirmation_receipt_sha=H('2')),lambda a:a.update(one_use_required=False)):
            c,e,_,a,r=self.ready();mutate(a)
            with self.subTest(mutate=mutate),self.assertRaises(m.Refused):c.consume_confirmation(e,a,r,NOW)
            self.assertEqual(c.snapshot()['spent_approvals'],[])
        c,e,_,a,r=self.ready();r['checks']['writers_still_quiesced']=False
        with self.assertRaises(ValueError):c.consume_confirmation(e,a,r,NOW)
        c,e,_,a,r=self.ready();r['checked_at']=NOW-1
        with self.assertRaises(m.Refused):c.consume_confirmation(e,a,r,NOW)

    def test_consumed_approval_crash_cannot_replay_or_clear_without_proof(self):
        c,e,_,a,r=self.ready()
        with self.assertRaises(m.InjectedStop):c.consume_confirmation(e,a,r,NOW,inject_after_consumption=True)
        s=c.snapshot();self.assertEqual(s['spent_approvals'],[A]);self.assertEqual(s['active_guard']['phase'],'APPROVAL_CONSUMED_HOLD')
        with self.assertRaises(m.Refused):c.consume_confirmation(e,a,r,NOW)
        bad=self.abort_proof(c,NOW);bad['checks']['old_public_and_api_ready']=False
        with self.assertRaises(ValueError):c.safe_abort(bad,NOW)
        self.assertIsNotNone(c.snapshot()['active_guard']);self.assertEqual(c.snapshot()['active_guard']['phase'],'RECOVERY_REQUIRED')
        proof=self.abort_proof(c,NOW+1);s=c.safe_abort(proof,NOW+1);self.assertIsNone(s['active_guard']);self.assertEqual(s['spent_approvals'],[A]);self.assertEqual(len(s['markers']),1);self.assert_hold(s)

    def test_post_sql_uncertain_retains_guard_never_replay_or_abort(self):
        c,e,_,a,r=self.ready();s=c.consume_confirmation(e,a,r,NOW)
        self.assert_hold(s);self.assertEqual(s['active_guard']['phase'],'APPLYING_FIXTURE')
        self.assertEqual([x[0] for x in s['events']][-2:], ['SECOND_CONFIRMATION_CONSUMED_FIXTURE','APPLYING_GUARD_FIXTURE'])
        with self.assertRaises(m.Refused):c.consume_confirmation(e,a,r,NOW)
        c.mark_uncertain(NOW+2000);s=c.snapshot();self.assertEqual(s['active_guard']['phase'],'RECOVERY_REQUIRED')
        with self.assertRaises(m.Refused):c.safe_abort(self.abort_proof(c,NOW+2000),NOW+2000)
        self.assertTrue(c.snapshot()['active_guard']['sql_may_have_started']);self.assertEqual(s['spent_approvals'],[A]);self.assert_hold(s)

    def test_timeout_and_clock_rollback_never_grant(self):
        c,e,_,a,r=self.ready()
        with self.assertRaises(m.Refused):c.consume_confirmation(e,a,r,NOW-1)
        with self.assertRaises(ValueError):c.consume_confirmation(e,a,r,NOW+601)
        s=c.safe_abort(self.abort_proof(c,NOW+1800),NOW+1800);self.assertIsNone(s['active_guard']);self.assert_hold(s)

if __name__ == '__main__':
    unittest.main()
