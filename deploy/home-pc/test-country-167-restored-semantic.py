#!/usr/bin/env python3
import copy
import os
from pathlib import Path
import runpy
import types
import unittest
from unittest.mock import patch

HERE=Path(__file__).parent
m=runpy.run_path(str(HERE/'country-167-restored-semantic.py'))

class RestoredSemanticTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.profile,cls.check=m['load_modules']()
        cls.rows,cls.triggers,cls.functions,cls.constraints=m['source_catalog'](cls.profile,Path(os.environ.get('USD_RESTORED167_MIGRATIONS',HERE.parent.parent/'backend/prisma/migrations')))
        cls.history={r[0]:dict(name=r[0],checksum=r[-1],finished=True,rolledback=False,digest='a'*64) for r in cls.rows}
        cls.history[cls.profile.base.AUDIT_KEY]=cls.profile.base.AUDIT_ROW.copy();cls.history[cls.profile.base.AUDIT_NAME]['digest']=cls.profile.base.AUDIT_SUCCESS_DIGEST
    def good(self):
        def idx(name,key,primary=False):
            expr='COALESCE("seriesCode", \'RU\'::character varying)' if key is None else None
            definition='CREATE UNIQUE INDEX '+name+' ON public."Season" USING btree ('+(expr+', year' if expr else key)+')'
            return dict(name=name,method='btree',definition=definition,unique=True,primary=primary,live=True,valid=True,ready=True,keyCount=2 if expr else 1,attributeCount=2 if expr else 1,key1=expr or key,key2='year' if expr else None,expression=expr,predicate=None,firstKeyYear=key=='year',secondKeyYear=bool(expr),firstKeyExpression=bool(expr))
        return {'pg':'180007','readonly':'on','timezone':'UTC','db_identity':'b'*64,'history':copy.deepcopy(list(self.history.values())),'countries':copy.deepcopy(m['COUNTRIES']),'series':copy.deepcopy(m['SERIES']),'counts':dict.fromkeys(m['LEDGERS'],0),'null_violations':dict.fromkeys(m['NULLS'],0),'legacy_mode_violations':0,'legacy_mode_default':{'notnull':True,'expr':"'LEGACY_RU'::public.\"SportAuthorityMode\""},'indexes':[idx('Season_year_key','year'),idx('Season_effectiveSeries_year_key',None),idx('Season_pkey','id',True),idx('Season_legacyId_key','"legacyId"')], 'audit_index':{'definition':'CREATE UNIQUE INDEX x ON public."AuditLog" USING btree ((metadata ->> \'operationId\'::text))','expression':"metadata ->> 'operationId'::text",'predicate':"action = 'REGIONAL_JUDGE_VEHICLE_INSPECTION_CREATED'::text",'method':'btree','key_count':1,'attribute_count':1,'live':True,'unique':True,'valid':True,'ready':True},'triggers':copy.deepcopy(self.triggers),'functions':[{'name':name,**{k:v for k,v in f.items() if k!='fixed_path'},'config':['search_path=public'] if f['fixed_path'] else None} for name,f in self.functions.items()],'constraints':[{'name':name,**kind,'definition':'fixture','validated':True} for name,kind in self.constraints.items()],'unvalidated_constraints':0,'role':dict.fromkeys(('login','not_privileged','not_owner','no_create','no_replication_override','connect'),True)}
    def timezone(self):return {'timezone':'UTC','readonly':'on','db_identity':'b'*64,'source':'configuration file','app_role_found':True,'file_timezones':['UTC'],'role_database_timezones':[],'file_errors':0}
    def verify_fixture(self,obs,unforced=None):
        # Only the existing frozen production-history receipt verifier is replaced:
        # its known immutable 119 production fingerprints cannot be recreated from
        # synthetic rows. All exact suffix/checksum and catalog validations run.
        ch=types.SimpleNamespace(history=lambda raw:{(self.profile.base.AUDIT_KEY if x['rolledback'] else x['name']):x for x in raw})
        return m['verify'](self.profile,ch,self.rows,self.triggers,self.functions,self.constraints,obs,unforced or self.timezone())
    def assert_bad(self,mutator):
        obs=self.good();mutator(obs)
        with self.assertRaises((ValueError,KeyError,TypeError)):self.verify_fixture(obs)
    def test_exact_pins_catalog_and_hold(self):
        self.assertEqual((len(self.rows),len(self.triggers),len(self.functions),len(self.constraints)),(167,48,27,122));r=self.verify_fixture(self.good())
        for k in ('actual_runtime_principal_verified','actual_runtime_prisma_pool_utc_verified','historical_timestamp_integrity_verified','old_rows_preserved','source_restore_verified','all_historical_rows_preserved','release_authorized','admit_release','live_apply','feature_activation'):self.assertIs(r[k],False)
        self.assertGreater(r['unfixed_function_search_path_count'],0)
        self.assertNotIn('history',r);self.assertNotIn('role',r)
    def test_real_history_refuses_synthetic_frozen_prefix(self):
        with self.assertRaises(ValueError):m['verify'](self.profile,self.check,self.rows,self.triggers,self.functions,self.constraints,self.good(),self.timezone())
    def test_missing_extra_or_changed_migration(self):
        for mutate in (lambda x:x['history'].pop(),lambda x:x['history'][-2].update(checksum='f'*64),lambda x:x['history'].append(dict(name='20261231106000_other',checksum='a'*64,finished=True,rolledback=False,digest='f'*64))):self.assert_bad(mutate)
    def test_full_registry_and_empty_ledgers(self):
        for mutate in (lambda x:x['countries'][0].update(locales=['ru-KZ']),lambda x:x['countries'][1].update(name='other'),lambda x:x['series'][0].update(isEnabled=True),lambda x:x['counts'].update(PartnerEventDraftReview=1),lambda x:x['counts'].update(PartnerEventDraftReview=False),lambda x:x['counts'].pop('EntryFeeReceipt'),lambda x:x['null_violations'].update(Season=1),lambda x:x.update(legacy_mode_violations=1),lambda x:x.update(legacy_mode_default={'notnull':True,'expr':"'SCOPED'"})):self.assert_bad(mutate)
    def test_both_indexes_and_exact_audit_scope(self):
        for mutate in (lambda x:x['indexes'].pop(0),lambda x:x['indexes'][1].update(valid=False),lambda x:x['indexes'][1].update(expression='COALESCE("seriesCode", \'KZ\'::character varying)'),lambda x:x['indexes'].append({**x['indexes'][0],'name':'other_unique'}),lambda x:x['audit_index'].update(predicate="action = 'OTHER'::text"),lambda x:x['audit_index'].update(expression="entity ->> 'operationId'::text")):self.assert_bad(mutate)
    def test_triggers_functions_and_constraints(self):
        key='RegionalStaffActivationHold.RegionalStaffActivationHold_no_truncate'
        for mutate in (lambda x:x['triggers'].pop(key),lambda x:x['triggers'][key].update(enabled='D'),lambda x:x['triggers'][key].update(type=18),lambda x:x['triggers']['User.User_regionalReadAuthorityRevision_guard'].update(columns=['role']),lambda x:x['functions'][0].update(body='f'*64),lambda x:x['functions'][0].update(security_definer=True),lambda x:x['functions'].append(x['functions'][0]),lambda x:x.update(unvalidated_constraints=1),lambda x:x['constraints'].pop(),lambda x:x['constraints'][0].update(validated=False)):self.assert_bad(mutate)
    def test_roles_and_readonly(self):
        for k in self.good()['role']:self.assert_bad(lambda x,k=k:x['role'].update({k:False}))
        for mutate in (lambda x:x.update(role=None),lambda x:x.update(pg='170008'),lambda x:x.update(readonly='off')):self.assert_bad(mutate)
    def test_query_is_bounded_and_no_connection_argument(self):
        sql=m['observation_sql'](self.check,'usd_app')
        self.assertTrue(sql.startswith('WITH app AS (SELECT'));self.assertEqual(sql.rstrip().count(';'),1)
        self.assertNotIn('SET ROLE',sql);self.assertNotIn('UPDATE public.',sql);self.assertIn("has_parameter_privilege",sql)
        for role in ("x' OR 1=1",'',None,'x/y'):
            with self.assertRaises(ValueError):m['observation_sql'](self.check,role)
    def test_unforced_timezone_cannot_be_masked_by_forced_utc(self):
        c=m['unforced_timezone_reader']();self.assertEqual(c.PG_OPTIONS,self.check.PG_OPTIONS.replace('-c TimeZone=UTC ',''));self.assertIn('-c default_transaction_read_only=on ',c.PG_OPTIONS)
        self.assertIn("current_setting('TimeZone')",m['timezone_sql']('usd_app'))
        for mutate in (lambda x:x.update(timezone='CET'),lambda x:x.update(timezone='Etc/UTC'),lambda x:x.update(source='client'),lambda x:x.update(source='session'),lambda x:x.update(db_identity='c'*64),lambda x:x.update(file_timezones=['Europe/Paris']),lambda x:x.update(role_database_timezones=[{'database':'CURRENT','role':'APP','value':'CET'}]),lambda x:x.update(file_errors=1),lambda x:x.update(app_role_found=False)):
            evidence=self.timezone();mutate(evidence)
            with self.assertRaises(ValueError):self.verify_fixture(self.good(),evidence)
        self.assert_bad(lambda x:x.update(timezone='CET'))
    def test_bad_namespace_never_docker(self):
        # CLI deliberately refuses ordinary environment even if caller supplies
        # a syntactically valid disposable name. No production socket fallback.
        with patch.object(m['os'],'geteuid',return_value=1000):self.assertEqual(m['main'](['--container','usd-migration-rehearsal-1-1-db','--app-role','usd_app','--migrations','.']),1)

if __name__=='__main__':unittest.main()
