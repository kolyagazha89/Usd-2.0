#!/usr/bin/env python3
"""Synthetic state machine regressions; never accesses Docker, host data or production."""
from pathlib import Path
import runpy
import tempfile
import unittest
import json
import copy
from types import SimpleNamespace
from unittest.mock import patch

h=runpy.run_path(str(Path(__file__).with_name('reviewed-complex-host.py')))
PLAN={'old':{'commit':'a'*40},'new':{'commit':'b'*40}}
PROFILE=('market-125-152-v1','c'*64,'e'*64)

def permit(nonce='d'*32):
    return {'version':1,'purpose':h['PURPOSE'],'nonce':nonce,'profile':PROFILE[0],'profile_sha':PROFILE[1],'package_sha':PROFILE[2],
            'plan_sha':h['digest'](PLAN),'backup_policy':h['POLICY'],'not_before':10,'expires':5000,'window_seconds':1000,'retry_of':None,'retry_count':0,'authority':h['AUTHORITY'],'approved_at':20}

class Adapter:
    def __init__(self,fail=None):self.events=[];self.fail=fail
    def record(self,name):
        self.events.append(name)
        if self.fail==name:raise h['Refused'](name)
    def preflight(self):self.record('preflight');return {'actual':'baseline'}
    def quiesce(self):self.record('quiesce')
    def backup_and_rehearse(self,deadline):self.record('backup');return {'restored':True}
    def final_review(self,evidence):self.record('review')
    def apply(self):self.record('apply')
    def verify_database(self):self.record('verify_db')
    def promote_pin(self):self.record('pin')
    def record_post_sql_verified(self,guard,*args):self.record('post_sql_proof');guard.phase('PIN_PROMOTED',post_sql_proof_sha='7'*64)
    def release(self):self.record('release')
    def resume_original(self):self.record('resume')
    def verify_abort(self):self.record('abort_probe')
    def rollback_compatible(self):self.record('rollback')

class Lifecycle(unittest.TestCase):
    def setUp(self):self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name);self.g=h['Guard'](self.root/'schema-mutation-intent.json',self.root)
    def tearDown(self):self.tmp.cleanup()
    def run_window(self,adapter,p=None,verify=lambda:True,**kw):
        return h['execute'](adapter,PLAN,p or permit(),PROFILE,self.g,verify,clock=lambda:100,monotonic=lambda:0,**kw)
    def test_success_and_nonce_spent(self):
        a=Adapter();self.assertEqual(self.run_window(a),'RELEASED');self.assertEqual(a.events,['preflight','quiesce','backup','review','apply','verify_db','pin','post_sql_proof','release'])
        self.assertFalse(self.g.path.exists());self.assertEqual(json.loads((self.root/('finished-'+permit()['nonce']+'.json')).read_text())['phase'],'RELEASED')
        b=Adapter()
        with self.assertRaisesRegex(h['Refused'],'PERMIT_ALREADY_CONSUMED'):self.run_window(b)
        self.assertEqual(b.events,[])
    def test_no_backup_without_exact_permit_and_preflight(self):
        a=Adapter()
        with self.assertRaises(h['Refused']):self.run_window(a,verify=lambda:False)
        with self.assertRaises(h['Refused']):self.run_window(a,dict(permit(),plan_sha='0'*64))
        self.assertEqual(a.events,[])
        b=Adapter('preflight')
        with self.assertRaises(h['Refused']):self.run_window(b)
        self.assertEqual(b.events,['preflight']);self.assertFalse(self.g.path.exists())
    def test_quiesce_backup_review_fail_resume_and_no_sql(self):
        for i,phase in enumerate(('quiesce','backup','review')):
            a=Adapter(phase);p=permit(str(i)*32)
            with self.assertRaises(h['Refused']):self.run_window(a,p)
            self.assertEqual(a.events[-2:],['resume','abort_probe']);self.assertNotIn('apply',a.events);self.assertFalse(self.g.path.exists())
    def test_failed_original_resume_preserves_recovery_guard(self):
        a=Adapter('backup')
        def fail():raise h['Refused']('resume failure')
        a.resume_original=fail
        with self.assertRaises(h['Refused']):self.run_window(a)
        self.assertEqual(json.loads(self.g.path.read_text())['phase'],'RECOVERY_REQUIRED')
    def test_abort_with_unproven_lab_cleanup_keeps_distinct_guard(self):
        a=Adapter('backup')
        def fail():raise h['Refused']('lab cleanup unproven')
        a.verify_abort=fail
        with self.assertRaises(h['Refused']):self.run_window(a)
        self.assertEqual(json.loads(self.g.path.read_text())['phase'],'ABORTED_LAB_CLEANUP_REQUIRED')
    def test_database_uncertainty_never_resume_or_clear(self):
        a=Adapter('verify_db')
        with self.assertRaises(h['Refused']):self.run_window(a)
        self.assertNotIn('resume',a.events);self.assertNotIn('rollback',a.events)
        self.assertEqual(json.loads(self.g.path.read_text())['phase'],'RECOVERY_REQUIRED')
        b=Adapter()
        with self.assertRaisesRegex(h['Refused'],'RECOVERY_REQUIRED'):self.run_window(b,permit('f'*32))
        self.assertEqual(b.events,[])
    def test_post_schema_app_failure_rolls_back_only_app_and_keeps_guard(self):
        a=Adapter('release')
        with self.assertRaises(h['Refused']):self.run_window(a)
        self.assertEqual(a.events[-1],'rollback');self.assertTrue(self.g.path.exists());self.assertEqual(json.loads(self.g.path.read_text())['phase'],'RECOVERY_REQUIRED')
    def test_verified_application_is_not_rolled_back_when_guard_terminal_write_fails(self):
        original=self.g.phase
        def fail(value,**extra):
            if value=='APP_VERIFIED':raise OSError('fixture terminal write')
            original(value,**extra)
        self.g.phase=fail;a=Adapter()
        with self.assertRaisesRegex(h['Refused'],'APP_COMPLETION_LEDGER_UNCERTAIN'):self.run_window(a)
        self.assertIn('release',a.events);self.assertNotIn('rollback',a.events);self.assertTrue(self.g.path.exists())
    def test_verified_application_is_not_rolled_back_after_guard_unlinked(self):
        original=self.g.finish
        def fail(value):original(value);raise OSError('fixture final fsync')
        self.g.finish=fail;a=Adapter()
        with self.assertRaisesRegex(h['Refused'],'APP_COMPLETION_LEDGER_UNCERTAIN'):self.run_window(a)
        self.assertIn('release',a.events);self.assertNotIn('rollback',a.events);self.assertFalse(self.g.path.exists())
        self.assertEqual(json.loads((self.root/('finished-'+permit()['nonce']+'.json')).read_bytes())['phase'],'RELEASED')
    def test_foreign_guard_is_not_overwritten_or_rolled_back(self):
        a=Adapter()
        def fail():self.g.path.write_text('foreign');raise h['Refused']('APP_FAILURE')
        a.release=fail
        with self.assertRaisesRegex(h['Refused'],'DURABLE_GUARD_OWNERSHIP_UNCERTAIN'):self.run_window(a)
        self.assertNotIn('rollback',a.events);self.assertEqual(self.g.path.read_text(),'foreign')
    def test_environment_snapshots_are_create_once_before_post_sql_proof(self):
        old,new=PLAN['old']['commit'],PLAN['new']['commit'];prior=('USD_IMAGE_TAG='+old+'\n').encode();after=('USD_IMAGE_TAG='+new+'\n').encode()
        fixture=SimpleNamespace(old=old,new=new,env=prior,newenv=after,folder=self.root);fn=h['UbuntuAdapter'].preserve_application_env
        with patch.dict(fn.__globals__,{'read_runtime_env':lambda:(prior,None),'read_file':lambda path,**kw:path.read_bytes()}):
            fn(fixture);self.assertEqual((self.root/'old.env').read_bytes(),prior);self.assertEqual((self.root/'new.env').read_bytes(),after)
            with self.assertRaises((h['Refused'],OSError)):fn(fixture)
    def test_deployed_marker_restored_only_from_exact_old_or_new(self):
        marker=self.root/'deployed-sha';old,new=PLAN['old']['commit'],PLAN['new']['commit'];fn=h['restore_deployed_marker']
        with patch.dict(fn.__globals__,{'STATE':self.root,'read_file':lambda path,**kw:path.read_bytes()}):
            marker.write_text(new+'\n');fn(old,new);self.assertEqual(marker.read_text(),old+'\n')
            marker.write_text('1'*40+'\n')
            with self.assertRaisesRegex(h['Refused'],'ROLLBACK_DEPLOYED_SHA_DRIFT'):fn(old,new)
            self.assertEqual(marker.read_text(),'1'*40+'\n')
    def test_preexisting_any_inode_blocks_before_probe(self):
        self.g.path.symlink_to(self.root/'gone');a=Adapter()
        with self.assertRaisesRegex(h['Refused'],'RECOVERY_REQUIRED'):self.run_window(a)
        self.assertEqual(a.events,[])
    def test_permit_changed_after_rehearsal_never_applies(self):
        answers=iter((True,True,False));a=Adapter()
        with self.assertRaises(h['Refused']):self.run_window(a,verify=lambda:next(answers))
        self.assertEqual(a.events[-2:],['resume','abort_probe']);self.assertNotIn('apply',a.events);self.assertFalse(self.g.path.exists())
    def test_template_cannot_grant_live_and_exact_canonical_roundtrip(self):
        p=permit();plain={k:v for k,v in p.items() if k not in ('authority','approved_at')}
        self.assertEqual(h['canonical'](plain),h['canonical'](json.loads(h['canonical'](plain))))
        h['permit_template'](plain,PLAN,PROFILE,p['nonce'],100)
        with self.assertRaisesRegex(h['Refused'],'EXPLICIT_ROOT_OWNER_AUTHORIZATION_REQUIRED'):h['permit_valid'](plain,PLAN,PROFILE,p['nonce'],100)
    def test_env_drift_and_rendered_wrong_database_refused(self):
        raw=b'APP_DOMAIN=app.usd-russia.ru\nAPI_DOMAIN=api.usd-russia.ru\nPOSTGRES_USER=usd\nPOSTGRES_DB=usd\nPOSTGRES_PASSWORD=test\nDATABASE_URL=postgresql://usd:test@db:5432/usd?schema=public\n'
        a,d=h['expected_env'](raw)
        api={'Config':{'Env':[k+'='+v for k,v in a.items()]}};db={'Config':{'Env':[k+'='+v for k,v in d.items()]}}
        h['verify_runtime_env'](raw,api,db)
        with self.assertRaisesRegex(h['Refused'],'LIVE_DEPLOY_ENV_DATABASE_OR_ORIGIN_DRIFT'):h['verify_runtime_env'](raw.replace(b'@db:',b'@remote:'),api,db)
        cfg={'services':{'api':{'environment':dict(a),'image':'ghcr.io/kolyagazha89/usd-2.0-api:'+PLAN['new']['commit']},'db':{'environment':d},'frontend':{'image':'ghcr.io/kolyagazha89/usd-2.0-frontend:'+PLAN['new']['commit']}}}
        h['validate_rendered'](cfg,raw,PLAN['new']['commit'])
        cfg['services']['api']['environment']['DATABASE_URL']='postgresql://usd:test@remote:5432/usd'
        with self.assertRaisesRegex(h['Refused'],'RENDERED_COMPOSE_DATABASE_OR_ORIGIN_CHANGED'):h['validate_rendered'](cfg,raw,PLAN['new']['commit'])
    def test_prospective_env_anchor_and_provider_flags(self):
        raw=b'# USD_IMAGE_TAG='+PLAN['old']['commit'].encode()+b'\nUSD_IMAGE_TAG='+PLAN['old']['commit'].encode()+b'\n'
        self.assertEqual(h['prospective_env'](raw,PLAN['old']['commit'],PLAN['new']['commit']),raw.splitlines()[0]+b'\nUSD_IMAGE_TAG='+PLAN['new']['commit'].encode()+b'\n')
        for key in ('USD_YK_LIVE_ENABLED','USD_CDEK_LIVE_SHIPMENTS_ENABLED','USD_CDEK_ORDER_PREVIEW','USD_MARKET_COMMERCIAL_ENABLED','USD_MARKET_ACCEPTED_CONTRACT'):
            with self.assertRaises(h['Refused']):h['dormant']({key:'true'})
    def test_nested_pair_mount_or_wrong_file_device_refused(self):
        a,b=self.root/'ssd',self.root/'hdd';validate=h['validate_pair_devices']
        devices=(101,202)
        ds={a:101,b:202};fs={d/name:dev for d,dev in ds.items() for name in ('postgres.dump','rustfs.tar','SHA256SUMS')}
        with patch.dict(validate.__globals__,{'private_dir':lambda d:SimpleNamespace(st_dev=ds[d]),'root_file':lambda p,*a:SimpleNamespace(st_dev=fs[p])}),patch.object(Path,'is_mount',return_value=False):
            validate((a,b),devices,files=True)
            fs[b/'rustfs.tar']=101
            with self.assertRaisesRegex(h['Refused'],'PAIR_FILE_DEVICE_MISMATCH'):validate((a,b),devices,files=True)
            ds[b]=101
            with self.assertRaisesRegex(h['Refused'],'PAIR_EFFECTIVE_DEVICE_MISMATCH'):validate((a,b),devices)
    def test_one_fresh_nonce_only_after_proven_safe_abort_within_same_scope(self):
        previous=permit();done={'purpose':h['PURPOSE'],'nonce':previous['nonce'],'phase':'ABORTED_SAFE','plan_sha':previous['plan_sha']}
        p=h['renewed_permit'](previous,done,previous['nonce'],'f'*32,PLAN,PROFILE,100)
        self.assertEqual(p['retry_of'],previous['nonce']);self.assertEqual(p['retry_count'],1);self.assertEqual(p['expires'],previous['expires'])
        with self.assertRaises(h['Refused']):h['renewed_permit'](previous,dict(done,phase='RECOVERY_REQUIRED'),previous['nonce'],'f'*32,PLAN,PROFILE,100)
        with self.assertRaises(h['Refused']):h['renewed_permit'](p,dict(done,nonce=p['nonce']),p['nonce'],'0'*32,PLAN,PROFILE,100)
        with self.assertRaises(h['Refused']):h['renewed_permit'](previous,done,previous['nonce'],'f'*32,PLAN,PROFILE,4500)
    def test_exact_pre_sql_recovery_preserves_original_and_immutable_permit(self):
        old=PROFILE;new=(PROFILE[0],PROFILE[1],'9'*64);helper='7'*64;p=permit();folder=self.root/'attempt';folder.mkdir()
        (folder/'backup').mkdir();(folder/'backup'/'postgres.dump').write_bytes(b'preserve this pair')
        baseline={'actual':'baseline'};self.g.start(p,PLAN,baseline);self.g.phase('RECOVERY_REQUIRED')
        original=self.g.path.read_bytes();spent=(self.root/('spent-'+p['nonce']+'.json')).read_bytes()
        a=SimpleNamespace(recovery_baseline=lambda:baseline)
        with patch.dict(h['recover_pre_sql'].__globals__,{'read_file':lambda path,*args:path.read_bytes()}):
            result=h['recover_pre_sql'](a,PLAN,p,old,helper,self.g,folder,lambda:True,clock=lambda:100)
        self.assertEqual(result,'ABORTED_SAFE');self.assertFalse(self.g.path.exists())
        self.assertEqual((folder/'pre-sql-original-guard.json').read_bytes(),original)
        self.assertEqual((self.root/('spent-'+p['nonce']+'.json')).read_bytes(),spent)
        self.assertEqual((folder/'backup'/'postgres.dump').read_bytes(),b'preserve this pair')
        done=json.loads((self.root/('finished-'+p['nonce']+'.json')).read_text())
        self.assertEqual(done['phase'],'ABORTED_SAFE')
        retry=h['renewed_permit'](p,done,p['nonce'],'f'*32,PLAN,old,100)
        self.assertEqual(retry['package_sha'],old[2]);self.assertEqual(retry['expires'],p['expires']);self.assertEqual(retry['retry_count'],1)
        with self.assertRaises(h['Refused']):h['renewed_permit'](retry,done,'f'*32,'0'*32,PLAN,new,100)
        with self.assertRaises(h['Refused']):h['renewed_permit'](p,done,p['nonce'],'f'*32,PLAN,old,4500)
        with self.assertRaises(h['Refused']):h['renewed_permit'](p,done,p['nonce'],'f'*32,PLAN,new,100)
    def test_pre_sql_recovery_negative_matrix_never_clears_guard(self):
        for i,bad in enumerate(('evidence','runtime','oldenv','newenv','log','phase','spent','baseline','authority','verify','noncanonical','extra','finished','renewed')):
            with self.subTest(bad=bad):
                folder=self.root/bad;folder.mkdir();g=h['Guard'](folder/'guard',folder);p=permit(f'{i:032x}')
                before={'a':1};g.start(p,PLAN,before);g.phase('RECOVERY_REQUIRED')
                if bad=='evidence':g.phase('RECOVERY_REQUIRED',evidence_sha='f'*64)
                elif bad in ('runtime','oldenv','newenv','log'):
                    path={'runtime':'runtime.env','oldenv':'old.env','newenv':'new.env','log':'migration.log'}[bad];(folder/path).symlink_to(folder/'missing')
                elif bad=='phase':g.phase('APPLYING')
                elif bad=='spent':(folder/('spent-'+p['nonce']+'.json')).write_text('{}')
                elif bad=='baseline':before={'a':2}
                elif bad=='authority':p=dict(p,authority='other')
                elif bad=='noncanonical':g.path.write_bytes(g.path.read_bytes()+b'\n')
                elif bad=='extra':g.phase('RECOVERY_REQUIRED',unknown='SOMETHING')
                elif bad in ('finished','renewed'):(folder/(bad+'-'+p['nonce']+'.json')).write_text('{}')
                oldbytes=g.path.read_bytes();a=SimpleNamespace(recovery_baseline=lambda:before)
                with patch.dict(h['recover_pre_sql'].__globals__,{'read_file':lambda path,*args:path.read_bytes()}):
                    with self.assertRaises(h['Refused']):h['recover_pre_sql'](a,PLAN,p,PROFILE,'7'*64,g,folder,lambda:bad!='verify',clock=lambda:100)
                self.assertEqual(g.path.read_bytes(),oldbytes);self.assertFalse((folder/'pre-sql-recovery.json').exists())
    def test_historical_recovery_may_close_expired_but_not_renew(self):
        p=permit();folder=self.root/'attempt';folder.mkdir();baseline={'a':1}
        self.g.start(p,PLAN,baseline);self.g.phase('RECOVERY_REQUIRED')
        with patch.dict(h['recover_pre_sql'].__globals__,{'read_file':lambda path,*args:path.read_bytes()}):
            h['recover_pre_sql'](SimpleNamespace(recovery_baseline=lambda:baseline),PLAN,p,PROFILE,'7'*64,self.g,folder,lambda:True,clock=lambda:6000)
        done=json.loads((self.root/('finished-'+p['nonce']+'.json')).read_text())
        with self.assertRaises(h['Refused']):h['renewed_permit'](p,done,p['nonce'],'f'*32,PLAN,PROFILE,6000)
    def test_original_package_identity_cannot_drift(self):
        p=permit()
        h['permit_valid'](p,PLAN,PROFILE,p['nonce'],100)
        with self.assertRaises(h['Refused']):h['permit_valid'](p,PLAN,(PROFILE[0],PROFILE[1],'f'*64),p['nonce'],100)
    def test_post_sql_proof_failure_never_switches_or_replays(self):
        a=Adapter('post_sql_proof')
        with self.assertRaises(h['Refused']):self.run_window(a)
        self.assertNotIn('release',a.events);self.assertEqual(a.events.count('apply'),1)
        self.assertEqual(self.g.entry['phase'],'RECOVERY_REQUIRED');self.assertNotIn('post_sql_proof_sha',self.g.entry)
    def test_post_sql_app_failure_preserves_durable_proof_digest(self):
        a=Adapter('release')
        with self.assertRaises(h['Refused']):self.run_window(a)
        self.assertEqual(self.g.entry['post_sql_proof_sha'],'7'*64);self.assertEqual(self.g.entry['phase'],'RECOVERY_REQUIRED')
    def test_original_and_resume_codes_are_distinct_and_sanitized(self):
        a=Adapter()
        a.backup_and_rehearse=lambda deadline:(_ for _ in ()).throw(h['Refused']('ARCHIVE_RESTORE_FAILED'))
        a.resume_original=lambda:(_ for _ in ()).throw(h['Refused']('APP_HEALTH_PUBLIC_PRERELEASE_FAILED'))
        with self.assertRaisesRegex(h['Refused'],'PRE_SQL_ARCHIVE_RESTORE_FAILED__RESUME_APP_HEALTH_PUBLIC_PRERELEASE_FAILED'):self.run_window(a)
        entry=json.loads(self.g.path.read_text());self.assertEqual(entry['failure_code'],'ARCHIVE_RESTORE_FAILED');self.assertEqual(entry['resume_code'],'APP_HEALTH_PUBLIC_PRERELEASE_FAILED')
        self.assertEqual(h['safe_reason'](h['Refused']('secret url and output')),'UNCLASSIFIED_FAILURE')

    def test_lab_diagnostic_vocabulary_never_emits_arbitrary_stderr(self):
        for raw in (b'SECRET_TOKEN\n',b'POSTGRES_RESTORE_SECRET_TOKEN\n',b'LAB_SERVICE_NOT_READY\nsecret url',b'bad error'):
            self.assertEqual(h['lab_reason'](raw),'LAB_SUBPROCESS_FAILED')
        self.assertEqual(h['lab_reason'](b'POSTGRES_RESTORE_COMMAND_FAILED\n'),'LAB_POSTGRES_RESTORE_COMMAND_FAILED')
        self.assertEqual(h['lab_reason'](b'CLEANUP_REQUIRED_AFTER_OLD_API_MIGRATED_SMOKE\n'),'LAB_CLEANUP_REQUIRED_AFTER_OLD_API_MIGRATED_SMOKE')
    def test_nsenter_pid_default_fork_and_explicit_command_boundary(self):
        args=h['lab_command']('12345','probe')
        self.assertEqual(args[:8],('/usr/bin/nsenter','--target','12345','--mount','--net','--pid','--','/usr/bin/env'))
        self.assertNotIn('--fork',args);self.assertNotIn('--no-fork',args)
        self.assertEqual(args[-1],'probe')
        with self.assertRaises(h['Refused']):h['lab_command']('1','probe')
    def retired_ollama_fixture(self):
        peer='e'*64;image_id=h['OLLAMA_ID'];net=h['NET'];ref=h['OLLAMA_REF'];base={'PATH':'/usr/bin:/bin','LD_LIBRARY_PATH':'/usr/local/lib'}
        image_config={'Entrypoint':['/bin/ollama'],'Cmd':['serve'],'User':'','WorkingDir':'','Env':[f'{k}={v}' for k,v in base.items()]}
        image={'Id':image_id,'RepoTags':[ref],'RepoDigests':[h['OLLAMA_REPODIGEST']],'Config':image_config}
        runtime=copy.deepcopy(image_config);runtime.update({'Image':ref,'Env':[f'{k}={v}' for k,v in (base|h['OLLAMA_ENV']).items()],
            'Labels':{'com.docker.compose.project':'usd-home','com.docker.compose.service':'ollama','com.docker.compose.project.working_dir':str(h['DEPLOY']),'com.docker.compose.project.config_files':str(h['COMPOSE']/'compose.yaml')+','+str(h['COMPOSE']/'compose.local.yaml'),'com.docker.compose.container-number':'1','com.docker.compose.oneoff':'False'}})
        item={'Id':peer,'Name':'/usd-home-ollama-1','Image':image_id,'State':{'Running':True,'Paused':False},'Config':runtime,
             'Mounts':[{'Type':'volume','Driver':'local','Name':'usd-home_ollama_models','Destination':'/root/.ollama','RW':True,'Source':'/var/lib/docker/volumes/usd-home_ollama_models/_data'}],
             'HostConfig':{'NetworkMode':net,'CapDrop':['ALL'],'SecurityOpt':['no-new-privileges:true'],'Memory':3*1024**3,'NanoCpus':2_000_000_000,'PidsLimit':256},
             'NetworkSettings':{'Networks':{net:{'Aliases':['usd-home-ollama-1','ollama']}}}}
        volume={'Name':'usd-home_ollama_models','Driver':'local','Scope':'local','Mountpoint':'/var/lib/docker/volumes/usd-home_ollama_models/_data','Options':None}
        return peer,image,volume,item
    def test_exact_retired_ollama_only_nonwriter_and_tamper_refusal(self):
        peer,image,volume,item=self.retired_ollama_fixture();validate=h['validate_retired_ollama']
        self.assertRegex(validate(item,image,volume,peer),r'^[a-f0-9]{64}$')
        for change in (lambda x:x['Config']['Env'].append('DATABASE_URL=postgres://foreign'),
                       lambda x:x['Config']['Env'].append('POSTGRES_PASSWORD=fixture'),
                       lambda x:x['Mounts'].append({'Type':'bind','Source':'/var/run/docker.sock','Destination':'/var/run/docker.sock'}),
                       lambda x:x['Mounts'][0].update(Name='usd-home_postgres18_data'),
                       lambda x:x['HostConfig'].update(Privileged=True),
                       lambda x:x['HostConfig'].update(CapAdd=['SYS_ADMIN']),
                       lambda x:x['Config'].update(Cmd=['sh']),
                       lambda x:x['NetworkSettings']['Networks'].update(other={'Aliases':[]}),
                       lambda x:x['Config']['Labels'].update({'com.docker.compose.project':'other'}),
                       lambda x:x.update(Image='sha256:'+'0'*64)):
            mutated=copy.deepcopy(item);change(mutated)
            with self.assertRaises(h['Refused']):validate(mutated,image,volume,peer)
        with self.assertRaises(h['Refused']):validate(item,image,dict(volume,Options={'type':'none','device':'/some/database','o':'bind'}),peer)
    def test_extra_peer_only_exact_ollama_and_stays_same(self):
        peer,image,volume,item=self.retired_ollama_fixture();cls=h['UbuntuAdapter'];a=cls.__new__(cls)
        a.dbid='a'*64;a.apiid='b'*64;a.frontid='c'*64;a.rustid='d'*64;a.peer_baseline_seen=False;a.ollama_peer=None
        net={'Name':h['NET'],'Containers':{a.dbid:{'Name':'db'},peer:{'Name':'usd-home-ollama-1'}}}
        def dock(*args):return json.dumps([net if args[0]=='network' else volume if args[0]=='volume' else image]).encode()
        with patch.dict(cls.peers.__globals__,{'dock':dock,'container':lambda *args:item}):
            a.peers();self.assertRegex(a.ollama_peer,r'^[a-f0-9]{64}$');a.peers()
            net['Containers']['0'*64]={'Name':'unknown'}
            with self.assertRaisesRegex(h['Refused'],'UNKNOWN_DATABASE_NETWORK_PEER'):a.peers()
            net['Containers'].pop('0'*64);net['Containers'][peer]['Name']='unreviewed'
            with self.assertRaisesRegex(h['Refused'],'UNKNOWN_DATABASE_NETWORK_PEER'):a.peers()
            net['Containers'].pop(peer)
            with self.assertRaisesRegex(h['Refused'],'DATABASE_NETWORK_PEER_CHANGED'):a.peers()
    def test_live_cli_not_invocable_from_checkout(self):
        with self.assertRaisesRegex(h['Refused'],'ROOT_REVIEWED_INSTALL_REQUIRED'):h['main'](['run',PROFILE[0],permit()['nonce']])

if __name__=='__main__':unittest.main()
