#!/usr/bin/env python3
"""Actual candidate migration profile on a disposable native PostgreSQL18 cluster."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

here=Path(__file__).parent
def load(name):
    spec=importlib.util.spec_from_file_location(name,here/(name+'.py'))
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod
profile=load('reviewed-market-profile')
fixture=load('test-reviewed-complex-window')

def manifest(path):
    return {f.parent.name:hashlib.sha256(f.read_bytes()).hexdigest()
            for f in sorted((path/'prisma/migrations').glob('*/migration.sql'))}

SEED="""INSERT INTO "User"(id,email,"passwordHash","updatedAt") VALUES('fixture-user','fixture@example.invalid','not-a-password',now());
INSERT INTO "MarketWarehouse"(id,name,"isActive","updatedAt") VALUES('fixture-wh','Fixture warehouse',true,now());
INSERT INTO "MarketProduct"(id,title,category,"isActive","updatedAt") VALUES('fixture-product','Fixture speaker','CLOTHING',true,now());
INSERT INTO "MarketSku"(id,"productId",code,variant,"priceMinor","updatedAt") VALUES('fixture-sku','fixture-product','FIXTURE-SKU','base',50000,now());
INSERT INTO "MarketInventory"(id,"skuId","warehouseId","onHand",reserved,"updatedAt") VALUES('fixture-stock','fixture-sku','fixture-wh',8,1,now());
INSERT INTO "MarketOrder"(id,"userId","warehouseId","requestKey",state,currency,"totalMinor","expiresAt")
 VALUES('fixture-order','fixture-user','fixture-wh','fixture-request','TEST_PAID','RUB',100000,now()+interval '1 hour');
INSERT INTO "MarketOrderLine"(id,"orderId","inventoryId","skuCode",title,variant,"priceMinor",quantity,"issuedQuantity","subtotalMinor")
 VALUES('fixture-line','fixture-order','fixture-stock','FIXTURE-SKU','Fixture speaker','base',50000,2,1,100000);
INSERT INTO "MarketSandboxCheckout"(id,"orderId",method,"warehouseId","locationLabel","goodsMinor","feeMinor","totalMinor",currency,"updatedAt")
 VALUES('fixture-checkout','fixture-order','PICKUP','fixture-wh','Fixture warehouse',100000,0,100000,'RUB',now());
INSERT INTO "MarketSandboxPaymentEvent"(id,"checkoutId","requestKey",outcome,"totalMinor",currency)
 VALUES('fixture-payment','fixture-checkout','fixture-payment-key','APPROVED',100000,'RUB');
INSERT INTO "MarketSandboxReturn"(id,"orderId","lineId","requestKey",quantity,"creditMinor",reason,"updatedAt")
 VALUES('fixture-return','fixture-order','fixture-line','fixture-return-key',1,50000,'Synthetic return',now());
INSERT INTO "StudioApplication"(id,"userId",name,"nameKey",profile) VALUES('fixture-studio','fixture-user','Fixture Studio','fixture studio','{}');
"""

class ProfileContract(unittest.TestCase):
    def test_incomplete_or_changed_manifest_refused(self):
        with self.assertRaises(ValueError): profile.validate_manifests({}, {})
        plan={'protocol':2,'scope':{'plan_only':True,'live_apply':False,'feature_activation':False},
              'old':{'schema_sha256':'invalid','config_sha256':profile.CONFIG,
                     'lock_sha256':profile.LOCK,'seeds':profile.SEEDS}}
        with self.assertRaises(ValueError):profile.manifests_from_plan(plan)

    def test_dormant_ledgers_and_enabled_triggers_contract(self):
        baseline={'baseline':{'tables':{'Old':{}}},'constraints':[],'triggers':[]}
        class CapturedDB:
            def __init__(self):self.disabled=False;self.populated=False
            def json(self,sql):
                if sql==profile.CHECK['METADATA_SQL']:return ['metadata']
                if sql==profile.META_SQL:return []
                if sql==profile.TRIGGER_SQL:
                    return [{'table':table,'name':name,'enabled':'D' if self.disabled else 'O',
                             'definition':'synthetic'} for table,name in profile.ADDED_TRIGGERS]
                return {name:1 if self.populated else 0 for name in profile.ADDED_TABLES}
        db=CapturedDB()
        with patch.object(profile,'validate_manifests'),patch.object(profile,'exact_history'), \
             patch.dict(profile.CHECK,{'verify':lambda *args:None,
                                      'metadata':lambda _:dict.fromkeys(profile.ADDED_TABLES|{'Old'})}):
            self.assertTrue(profile.verify_after(db,baseline,{}, {})['new_ledgers_empty'])
            db.disabled=True
            with self.assertRaises(ValueError):profile.verify_after(db,baseline,{}, {})
            db.disabled=False;db.populated=True
            with self.assertRaises(ValueError):profile.verify_after(db,baseline,{}, {})

class CheckedReceiptContract(unittest.TestCase):
    def fixtures(self,variant=0):
        columns=[];constraints=[];details=[]
        for (table,name),(column,length,notnull,members) in profile.REVIEWED_VARCHAR_CHECKS.items():
            pretty,plain,expr=profile.check_forms(column,members)[variant]
            columns.append(dict(table=table,kind='r',name=column,type=f'character varying({length})',
                                notnull=notnull,generated='',identity='',collation='pg_catalog.default'))
            constraints.append(dict(table=table,name=name,definition=pretty,validated=True))
            details.append(dict(table=table,name=name,pretty=pretty,plain=plain,expr=expr,type='c',validated=True,
                                enforced=True,noinherit=False,local=True,inherit_count=0,parent='0',columns=[column]))
        constraints.append(dict(table='Other',name='other_check',definition='CHECK (id > 0)',validated=True))
        return columns,constraints,details
    def test_exact_two_forms_only_and_no_mutation(self):
        old=self.fixtures(0);restored=self.fixtures(1);before=json.dumps(old)
        self.assertEqual(profile.logical_constraints(*old),profile.logical_constraints(*restored))
        self.assertEqual(json.dumps(old),before)
        self.assertNotEqual(old[1],restored[1]) # raw intra-DB proof remains exact
        restored[1][-1]['definition']='CHECK (id >= 0)'
        self.assertNotEqual(profile.logical_constraints(*old),profile.logical_constraints(*restored))
    def test_refuse_all_unreviewed_members_operators_casts_order_and_flags(self):
        for key,value in (
            ('pretty',"CHECK (decision::text = ANY (ARRAY['DISMISS'::character varying, 'OTHER'::character varying]::text[]))"),
            ('pretty',"CHECK (decision::text <> ANY (ARRAY['DISMISS'::character varying, 'HIDE'::character varying]::text[]))"),
            ('pretty',"CHECK (decision::text = ANY (ARRAY['HIDE'::character varying, 'DISMISS'::character varying]::text[]))"),
            ('pretty',"CHECK (decision::text = ANY (ARRAY['DISMISS'::character varying, 'HIDE'::character varying, 'OTHER'::character varying]::text[]))"),
            ('pretty',"CHECK (decision::text = ANY (ARRAY['DISMISS'::text, 'HIDE'::text]))"),
            ('pretty','CHECK (decision IS NULL)'),
            ('plain','CHECK (true)'),('expr','true'),('validated',False),('enforced',False),('noinherit',True),
            ('local',False),('inherit_count',1),('parent','2'),('columns',['reason']),('type','f')):
            with self.subTest(key=key,value=value):
                columns,constraints,details=self.fixtures();details[0][key]=value
                if key=='pretty':constraints[0]['definition']=value
                with self.assertRaises(ValueError):profile.logical_constraints(columns,constraints,details)
        for key,value in (('type','text'),('notnull',True),('collation','pg_catalog.C'),('generated','s'),('identity','a')):
            with self.subTest(column=key):
                columns,constraints,details=self.fixtures();columns[0][key]=value
                with self.assertRaises(ValueError):profile.logical_constraints(columns,constraints,details)
        for mutate in (lambda rows:rows.pop(),lambda rows:rows.append(dict(rows[0])),lambda rows:rows[0].update(name='other')):
            columns,constraints,details=self.fixtures();mutate(details)
            with self.assertRaises(ValueError):profile.logical_constraints(columns,constraints,details)
    def test_exact_raw_same_cluster_constraints_are_not_canonicalized(self):
        # Even an equivalent restore spelling must fail the intra-DB verify_after
        # check, which is deliberately based on unmodified raw constraints.
        columns,raw,details=self.fixtures(0);_,other,_=self.fixtures(1)
        baseline={'baseline':{'tables':{'Old':{}}},'constraints':raw,'triggers':[]}
        class CapturedDB:
            def json(self,sql):
                if sql==profile.CHECK['METADATA_SQL']:return ['metadata']
                if sql==profile.META_SQL:return other
                if sql==profile.TRIGGER_SQL:return [{'table':table,'name':name,'enabled':'O','definition':'synthetic'} for table,name in profile.ADDED_TRIGGERS]
                return {name:0 for name in profile.ADDED_TABLES}
        with patch.object(profile,'validate_manifests'),patch.object(profile,'exact_history'),patch.dict(profile.CHECK,{'verify':lambda *args:None,'metadata':lambda _:dict.fromkeys(profile.ADDED_TABLES|{'Old'})}):
            with self.assertRaisesRegex(ValueError,'Historical constraint changed'):profile.verify_after(CapturedDB(),baseline,{}, {})

@unittest.skipUnless(os.environ.get('USD_PG18_NATIVE') and os.environ.get('USD_PG18_CLIENT'),
                    'real PG18 server/client binaries not supplied')
class ExactCheckDumpRestorePG18(unittest.TestCase):
    def test_real_dump_restore_all_thirteen_checks_and_exact_receipt(self):
        native=Path(os.environ['USD_PG18_NATIVE']).resolve();client=Path(os.environ['USD_PG18_CLIENT']).resolve()
        with tempfile.TemporaryDirectory(prefix='usd-reviewed-check-dump-') as tmp:
            root=Path(tmp);data=root/'db';port=55429
            server_env=dict(os.environ,LD_LIBRARY_PATH=str(native/'lib'))
            client_env=dict(os.environ)
            if os.environ.get('USD_PG18_CLIENT_LIB'):client_env['LD_LIBRARY_PATH']=os.environ['USD_PG18_CLIENT_LIB']
            def server(name,*args):
                subprocess.run([str(native/'bin'/name),*map(str,args)],env=server_env,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,timeout=60)
            def cli(name,*args):
                return subprocess.run([str(client/name),*map(str,args)],env=client_env,check=True,capture_output=True,timeout=90).stdout.decode()
            self.assertIn('18.',cli('pg_dump','--version'));self.assertIn('18.',cli('pg_restore','--version'))
            server('initdb','-D',data,'-L',native/'share'/'postgresql','--no-locale','--encoding=UTF8','-A','trust')
            server('pg_ctl','-D',data,'-l',root/'postgres.log','-o',f"-h 127.0.0.1 -p {port} -c unix_socket_directories=''",'-w','start')
            try:
                pg=fixture.PG(port);self.assertTrue(pg.query('postgres','SHOW server_version')[0][0].startswith('18.'))
                pg.query('postgres','CREATE DATABASE usd_check_source');pg.query('postgres','CREATE DATABASE usd_check_archive')
                src='usd_check_source';dst='usd_check_archive'
                # Migration-pinned varchar types, nullability and enum-like values
                # from all thirteen actual definitions, not synthetic text checks.
                tables={}
                for (table,name),(column,length,notnull,members) in profile.REVIEWED_VARCHAR_CHECKS.items():
                    tables.setdefault(table,[]).append((name,column,length,notnull,members))
                for table,rules in tables.items():
                    declarations=['id integer PRIMARY KEY CHECK (id > 0)']
                    for name,col,length,notnull,members in rules:
                        declarations.append(f'"{col}" varchar({length})'+(' NOT NULL' if notnull else ''))
                        declarations.append(f'CONSTRAINT "{name}" CHECK ("{col}" IN ('+','.join("'"+m+"'" for m in members)+'))')
                    pg.query(src,'CREATE TABLE "'+table+'" ('+','.join(declarations)+')')
                    values=['1']+["'"+m[0]+"'" for _,_,_,_,m in rules]
                    pg.query(src,'INSERT INTO "'+table+'" VALUES ('+','.join(values)+')')
                pg.query(src,'CREATE TABLE "_prisma_migrations" (migration_name text,checksum text,finished_at timestamptz,rolled_back_at timestamptz)')
                pg.query(src,'INSERT INTO "_prisma_migrations" VALUES (\'20260101000000_fixture\',\''+'a'*64+"','2026-01-01T00:00:00Z',NULL)")
                archive=root/'dump';flags=('-h','127.0.0.1','-p',str(port))
                cli('pg_dump',*flags,'-Fc','-f',archive,src);cli('pg_restore',*flags,'--exit-on-error','--no-owner','--no-acl','-d',dst,archive)
                class DB:
                    def __init__(self,name):self.name=name
                    def json(self,sql):return json.loads(pg.query(self.name,sql)[0][0])
                    def lines(self,sql):return iter('|'.join(r)+'\n' for r in pg.query(self.name,sql))
                def capture(db):
                    snapshot=profile.CHECK['snapshot'](db)
                    return {'baseline':snapshot,'history':snapshot['history'],'constraints':list(profile.rows_by_name(db.json(profile.META_SQL)).values()),'triggers':db.json(profile.TRIGGER_SQL)}
                a,b=DB(src),DB(dst);before,restored=capture(a),capture(b)
                ar=profile.rows_by_name(before['constraints']);br=profile.rows_by_name(restored['constraints'])
                changed={pair for pair in ar if ar[pair]!=br[pair]}
                self.assertEqual(changed,set(profile.REVIEWED_VARCHAR_CHECKS))
                self.assertEqual(before['baseline']['hashes'],restored['baseline']['hashes'])
                self.assertEqual(profile.logical_receipt(a,before),profile.logical_receipt(b,restored))
                # Raw fingerprint still detects a real data mutation.
                pg.query(dst,'UPDATE "TeamPost" SET kind=\'ACHIEVEMENT\' WHERE id=1')
                self.assertNotEqual(profile.logical_receipt(a,before),profile.logical_receipt(b,capture(b)))
                pg.query(dst,'UPDATE "TeamPost" SET kind=\'NEWS\' WHERE id=1')
                # A non-whitelisted CHECK remains exact, even if equivalent.
                key=next(pair for pair in br if pair[0]=='TeamPost' and pair[1] not in dict.fromkeys(k[1] for k in profile.REVIEWED_VARCHAR_CHECKS) and br[pair]['definition']=='CHECK (id > 0)')
                pg.query(dst,'ALTER TABLE "TeamPost" DROP CONSTRAINT "'+key[1]+'", ADD CONSTRAINT "'+key[1]+'" CHECK (id >= 1)')
                self.assertNotEqual(profile.logical_receipt(a,before),profile.logical_receipt(b,capture(b)))
            finally:server('pg_ctl','-D',data,'-m','fast','-w','stop')

@unittest.skipUnless(os.environ.get('USD_PG18_NATIVE') and os.environ.get('USD_MARKET_REVIEW_SOURCE'),
                     'exact candidate migration sources and native PG18 not supplied')
class ExactMarketPG18(unittest.TestCase):
    def test_exact_candidate_history_data_and_dormant_ledgers(self):
        tree=Path(os.environ['USD_MARKET_REVIEW_SOURCE']).resolve()
        old,new=tree/'backend',tree/'candidate'
        before,after=manifest(old),manifest(new)
        profile.validate_manifests(before,after)
        def snap(path,mapping,sha):
            read_hash=lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
            return {'commit':sha,'schema_sha256':read_hash(path/'prisma/schema.prisma'),
                    'config_sha256':read_hash(path/'prisma7.config.ts'),
                    'lock_sha256':read_hash(path/'prisma/migrations/migration_lock.toml'),
                    'seeds':{name:read_hash(path/'prisma'/name) for name in ('seed.ts','test-seed.ts')},
                    'migrations':[{'name':name,'sha256':h} for name,h in mapping.items()]}
        plan={'protocol':2,'scope':{'plan_only':True,'live_apply':False,'feature_activation':False},
              'old':snap(old,before,'a'*40),'new':snap(new,after,'b'*40)}
        self.assertEqual(profile.manifests_from_plan(plan),(before,after))
        # UI-only merge SHA may change; schema and SQL bytes may not.
        plan['new']['commit']='c'*40
        self.assertEqual(profile.manifests_from_plan(plan),(before,after))
        expected_schema=plan['new']['schema_sha256']
        plan['new']['schema_sha256']='f'*64
        with self.assertRaises(ValueError): profile.manifests_from_plan(plan)
        plan['new']['schema_sha256']=expected_schema
        native=Path(os.environ['USD_PG18_NATIVE']).resolve()
        with tempfile.TemporaryDirectory(prefix='usd-market-profile-') as tmp:
            root=Path(tmp);data=root/'db';port=55464
            env=dict(os.environ,LD_LIBRARY_PATH=str(native/'lib'))
            def run(name,*args):
                subprocess.run([str(native/'bin'/name),*map(str,args)],env=env,check=True,
                               stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,timeout=60)
            run('initdb','-D',data,'-L',native/'share'/'postgresql','--no-locale','--encoding=UTF8','-A','trust')
            run('pg_ctl','-D',data,'-l',root/'postgres.log','-o',f"-h 127.0.0.1 -p {port} -c unix_socket_directories=''",'-w','start')
            try:
                pg=fixture.PG(port)
                self.assertTrue(pg.query('postgres','SHOW server_version')[0][0].startswith('18.'))
                self.assertEqual(pg.query('postgres','SHOW server_encoding'),[['UTF8']])
                pg.query('postgres','CREATE DATABASE usd_market_profile_fixture')
                dbname='usd_market_profile_fixture'
                def migrate(src, database=dbname):
                    e=dict(os.environ,DATABASE_URL=f'postgresql://{os.getenv("USER","agent")}@127.0.0.1:{port}/{database}')
                    result=subprocess.run([str(src/'node_modules/.bin/prisma'),'migrate','deploy','--config','prisma7.config.ts'],
                                          cwd=src,env=e,text=True,capture_output=True,timeout=120)
                    if result.returncode:raise AssertionError(result.stdout[-1500:]+result.stderr[-3000:])
                class DB:
                    def __init__(self,database=dbname):self.database=database
                    def json(self,sql):return json.loads(pg.query(self.database,sql)[0][0])
                    def lines(self,sql):
                        return iter('|'.join(r)+'\n' for r in pg.query(self.database,sql))
                migrate(old);pg.query(dbname,SEED)
                # Simulate different physical OIDs across a restore without
                # needing pg_dump on the cloud executor. Real source/archive
                # import remains the host-only acceptance test.
                pg.query(dbname,"CREATE TABLE fixture_logical_probe(value text); INSERT INTO fixture_logical_probe VALUES('probe')")
                pg.query('postgres','CREATE DATABASE usd_market_logical_probe TEMPLATE '+dbname)
                compared=DB('usd_market_logical_probe')
                pg.query(compared.database,"DROP TABLE fixture_logical_probe; CREATE TABLE fixture_logical_probe(value text); INSERT INTO fixture_logical_probe VALUES('probe')")
                source=DB();first=profile.capture_before(source,before,after);second=profile.capture_before(compared,before,after)
                self.assertNotEqual(first['baseline']['tables']['fixture_logical_probe']['oid'],second['baseline']['tables']['fixture_logical_probe']['oid'])
                self.assertEqual(profile.logical_receipt(source,first),profile.logical_receipt(compared,second))
                pg.query(compared.database,"UPDATE fixture_logical_probe SET value='different'")
                self.assertNotEqual(profile.logical_receipt(source,first),profile.logical_receipt(compared,profile.capture_before(compared,before,after)))
                pg.query('postgres','DROP DATABASE usd_market_logical_probe');pg.query(dbname,'DROP TABLE fixture_logical_probe')
                db=DB();baseline=json.loads(json.dumps(profile.capture_before(db,before,after)))
                w,p=fixture.w,fixture.p
                profile_sha=hashlib.sha256((here/'reviewed-market-profile.py').read_bytes()).hexdigest()
                approval={'version':1,'purpose':w.PURPOSE,'nonce':'a'*32,'plan_sha':w.digest(plan),
                          'profile_sha':profile_sha,'backup_policy':'disposable-fixture',
                          'not_before':1,'expires':1000,'window_seconds':120}
                key=root/'key.pem';pub=root/'pub.pem';body=root/'permit.json';sig=root/'permit.sig'
                subprocess.run(['openssl','genpkey','-algorithm','ED25519','-out',str(key)],check=True)
                subprocess.run(['openssl','pkey','-in',str(key),'-pubout','-out',str(pub)],check=True)
                body.write_bytes(p.canonical(approval))
                subprocess.run(['openssl','pkeyutl','-sign','-inkey',str(key),'-rawin','-in',str(body),'-out',str(sig)],check=True)
                def verify(value):
                    raw=body.read_bytes()
                    assert p.decode_json(raw,canonical_only=True)==value
                    p.verify_ed25519(raw,sig.read_bytes(),pub.read_bytes())
                    return True
                def old_writer_probe(database):
                    pg.query(database, """BEGIN; UPDATE "MarketSandboxReturn" SET reason='Fixture rollback probe' WHERE id='fixture-return'; ROLLBACK;""")
                class MarketAdapter:
                    mode='disposable-fixture'
                    quiet=False
                    def preflight(self,*args):
                        identity=pg.query(dbname,'SELECT system_identifier::text FROM pg_control_system()')
                        return {'plan_sha':w.digest(plan),'db':w.digest(identity),
                                'history':w.digest(before),'rows':w.digest(profile.capture_before(db,before,after)),
                                'images':w.digest('fixture-no-app-images')}
                    def revalidate_baseline(self,plan,b):return self.preflight()==b
                    def quiesce(self,*args):self.quiet=True
                    def backup_and_rehearse(self,plan,b,permit,p_sha):
                        assert self.quiet
                        lab='usd_market_profile_lab'
                        pg.query('postgres','CREATE DATABASE '+lab+' TEMPLATE '+dbname)
                        labdb=DB(lab);labbase=profile.capture_before(labdb,before,after)
                        assert labbase==baseline
                        migrate(new,lab)
                        proof=profile.verify_after(labdb,labbase,before,after)
                        old_writer_probe(lab)
                        assert profile.verify_after(labdb,labbase,before,after)==proof
                        return {'nonce':permit['nonce'],'baseline_sha':w.digest(b),'profile_sha':p_sha,
                                'archive':w.digest(labbase),'media':w.digest('fixture-no-object-store'),
                                'restore':w.digest(proof),'writers_quiesced':True,
                                'backup_verified':True,'restore_verified':True,'rollback_verified':True}
                    def revalidate_for_mutation(self,plan,b,e):
                        return self.quiet and self.preflight()==b and e['archive']==b['rows']
                    def apply(self,*args):
                        assert self.quiet
                        migrate(new)
                    def verify_database(self,*args):
                        return profile.verify_after(db,baseline,before,after)['old_rows_preserved']
                    def promote_pin(self,*args):self.pinned=True
                    def resume_compatible_old(self,*args):
                        old_writer_probe(dbname);self.quiet=False
                        return True
                    def release_and_accept(self,*args):return self.pinned and not self.quiet and self.verify_database()
                    def resume_original(self,*args):self.quiet=False;return True
                state=root/'state';state.mkdir(mode=0o700)
                adapter=MarketAdapter()
                self.assertEqual(w.execute(plan,approval,profile_sha,adapter,w.Journal(state),verify,
                                           clock=lambda:100),'APP_ACCEPTED')
                self.assertFalse((state/'active.json').exists())
                result=profile.verify_after(db,baseline,before,after)
                self.assertEqual(result['exact_complete_history'],152)
                self.assertEqual(result['new_table_count'],53)
                self.assertEqual(result['new_trigger_count'],30)
                self.assertTrue(result['old_rows_preserved'])
                self.assertGreaterEqual(sum(v['rows']>0 for v in baseline['baseline']['hashes'].values()),10)
                # Repeated migrate deploy must be clean; entire original projection still matches.
                migrate(new);self.assertEqual(profile.verify_after(db,baseline,before,after),result)
                print(json.dumps(result,sort_keys=True))
                # Test fail-closed data and trigger changes in the disposable candidate.
                pg.query(dbname,'ALTER TABLE "MarketSandboxReturn" DISABLE TRIGGER market_provider_return_disposition_guard')
                with self.assertRaises(ValueError): profile.verify_after(db,baseline,before,after)
                pg.query(dbname,'ALTER TABLE "MarketSandboxReturn" ENABLE TRIGGER market_provider_return_disposition_guard')
                pg.query(dbname,'UPDATE "MarketInventory" SET "onHand"=9 WHERE id=\'fixture-stock\'')
                with self.assertRaises(ValueError):profile.verify_after(db,baseline,before,after)
            finally:run('pg_ctl','-D',data,'-m','fast','-w','stop')

if __name__=='__main__':unittest.main()
