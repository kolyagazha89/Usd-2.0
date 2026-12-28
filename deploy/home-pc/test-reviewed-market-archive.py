#!/usr/bin/env python3
"""Archive-only scope contracts, no Docker or production data."""
import hashlib
import subprocess
import json
import io
import runpy
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch

a=runpy.run_path(str(Path(__file__).with_name('reviewed-market-archive.py')))
class Scope(unittest.TestCase):
    def setUp(self):
        self.plan={'old':{'commit':'b'*40},'new':{'commit':'a'*40},'scope':{'plan_only':True}}
        self.profile='1'*64;self.lab='2'*64;self.data=b'PGDMP synthetic only'
        self.archive=hashlib.sha256(self.data).hexdigest();self.tar=b'synthetic media tar bytes';self.media=hashlib.sha256(self.tar).hexdigest()
        self.manifest=(self.archive+'  postgres.dump\n'+self.media+'  rustfs.tar\n').encode()
        self.permit={'version':1,'purpose':a['PURPOSE'],'plan_sha':a['digest'](self.plan),
                     'profile_sha':self.profile,'lab':self.lab,'nonce':'a'*32,'issued':1,'expires':100,
                     'archive_sha':self.archive,'media_sha':self.media,
                     'media_manifest_sha':hashlib.sha256(self.manifest).hexdigest(),'pair':'fixture-pair',
                     'images':{k:'sha256:'+str(i)*64 for i,k in enumerate(('old_api','new_api','old_frontend','new_frontend','postgres'),1)}}
    def test_exact_scope_and_no_live_permit(self):
        self.assertIsNone(a['validate_scope'](self.permit,self.plan,self.profile,self.lab,50))
        for override in ({'purpose':'usd.live'},{'lab':'9'*64},{'plan_sha':'9'*64},{'expires':49},{'nonce':'bad'},{'live_apply':True}):
            with self.assertRaises(a['Block']):a['validate_scope'](dict(self.permit,**override),self.plan,self.profile,self.lab,50)
    def test_paired_archive_and_manifest(self):
        archive=io.BytesIO(self.data);archive.seek(0,2)
        self.assertFalse(a['check_pair'](archive,io.BytesIO(self.manifest),self.permit))
        self.assertTrue(a['check_pair'](archive,io.BytesIO(self.manifest),self.permit,io.BytesIO(self.tar)))
        with self.assertRaisesRegex(a['Block'],'RUSTFS_TAR_SHA_MISMATCH'):
            a['check_pair'](archive,io.BytesIO(self.manifest),self.permit,io.BytesIO(b'wrong tar'))
        for data,manifest in ((b'other',self.manifest),(self.data+b'x',self.manifest),(self.data,self.manifest+b'x')):
            with self.assertRaises(a['Block']):a['check_pair'](io.BytesIO(data),io.BytesIO(manifest),self.permit)
        # Even independently hash-pinned wrong manifest must fail pair semantics.
        bad=self.manifest.replace(b'rustfs.tar',b'other.tar')
        with self.assertRaises(a['Block']):a['check_pair'](io.BytesIO(self.data),io.BytesIO(bad),dict(self.permit,media_manifest_sha=hashlib.sha256(bad).hexdigest()))
    def boundary(self):
        ns={'mnt':'mnt:[5]','net':'net:[6]','pid':'pid:[7]'}
        return {'pid1':'dockerd','daemon_executable':True,'argv':['dockerd',*a['LAB_FLAGS']],'self_ns':ns,'pid1_ns':ns,
                'cgroup':'0::'+a['LAB_CGROUP']+'/supervisor',
                'limits':{'memory.max':'3221225472','cpu.max':'150000 100000','memory.swap.max':'0','pids.max':'768'},
                'sockets':[True,True],'hidden_visible':[],'nonempty_hidden':[],
                'ipv4_default':False,'ipv6_default':False,'interfaces':{'lo'}}
    def test_wrong_namespace_path_route_and_fake_daemon_refused_before_docker(self):
        observe=a['observe_lab']
        for field,value in (('pid1','systemd'),('daemon_executable',False),('self_ns',{}),('argv',['dockerd','--host=unix:///run/docker.sock']),
                            ('cgroup','0::/'),('limits',{}),('sockets',[False,True]),
                            ('hidden_visible',['/run/docker.sock']),('nonempty_hidden',['/srv']),('ipv4_default',True),('ipv6_default',True)):
            bad=dict(self.boundary(),**{field:value})
            with patch.dict(observe.__globals__,{'boundary_state':lambda:bad,'cmd':lambda *args,**kw:self.fail('Docker called before isolation validated')}):
                with self.assertRaises(a['Block']):observe()
        self.assertIsNone(a['validate_boundary'](self.boundary()))
    def test_lab_daemon_with_existing_container_refused(self):
        observe=a['observe_lab']
        with patch.dict(observe.__globals__,{'boundary_state':self.boundary,'cmd':lambda *args,**kw:b'production-container\n'}):
            with self.assertRaisesRegex(a['Block'],'LAB_CONTAINER_ALREADY_EXISTS'):observe()
    def test_exact_private_socket_reaches_protocol3_helper(self):
        helper=runpy.run_path(str(Path(__file__).with_name('rehearse-schema-data-check.py')))
        capture=helper['docker_capture']
        with patch.object(capture.__globals__['subprocess'],'run') as command:
            command.return_value.stdout=b'[]'
            self.assertEqual(capture('inspect','fixture',command=a['DOCKER']),[])
            self.assertEqual(command.call_args.args[0],['/usr/bin/docker','--host','unix:///run/lab.sock','inspect','fixture'])
            self.assertNotIn('DOCKER_HOST',command.call_args.kwargs['env'])
            with self.assertRaises(ValueError):capture('inspect','fixture',command=('/usr/bin/docker','--host','unix:///run/docker.sock'))
            # Existing protocol-3 CLI remains unchanged.
            capture('inspect','fixture')
            self.assertEqual(command.call_args.args[0],['docker','inspect','fixture'])
    def test_archive_rehearsal_order_and_cleanup(self):
        rehearsal=a['rehearse'];events=[]
        class DB:
            def json(self,sql):return '180007'
        def command(*args,**kw):
            events.append(args)
            if args[0] in ('ps','network','volume') and ('ls' in args or args[0]=='ps'):
                return b''
            return None
        def capture(*args):events.append(('capture',));return {'original':'private-fingerprint'}
        def verify(*args):events.append(('verify',));return {'result':'fixture'}
        profile={'manifests_from_plan':lambda _:({},{}),
                 'CHECK':{'DisposableDatabase':lambda _,command:DB()},'capture_before':capture,'verify_after':verify,'logical_receipt':lambda *args:'f'*64}
        def api(image,*args):events.append(('api',image))
        def front(image,*args):events.append(('front',image))
        with patch.dict(rehearsal.__globals__,{'cmd':command,'wait_ready':lambda *a:None,'smoke_api':api,'smoke_frontend':front}):
            result=rehearsal(io.BytesIO(self.data),io.BytesIO(self.manifest),self.permit,self.plan,profile)
        migration=next(i for i,e in enumerate(events) if '/app/node_modules/.bin/prisma' in e)
        restored=next(i for i,e in enumerate(events) if 'pg_restore' in e)
        apis=[(i,e[1]) for i,e in enumerate(events) if e[0]=='api']
        self.assertEqual([x[1] for x in apis],[self.permit['images']['old_api'],self.permit['images']['new_api'],self.permit['images']['old_api']])
        self.assertLess(restored,apis[0][0]);self.assertLess(apis[0][0],migration);self.assertLess(migration,apis[1][0])
        self.assertTrue(any(e[:2]==('network','create') and '--internal' in e for e in events));self.assertTrue(any(e[:2]==('volume','rm') for e in events));self.assertTrue(any(e[:2]==('network','rm') for e in events))
        self.assertFalse(result['live_apply_allowed']);self.assertFalse(result['media_restore_verified']);self.assertFalse(result['media_bytes_verified'])
        self.assertIn('/app/prisma7.config.ts',events[migration])
        def refuse_api(*args):raise a['Block']('old app probe failed')
        events.clear()
        with patch.dict(rehearsal.__globals__,{'cmd':command,'wait_ready':lambda *a:None,'smoke_api':refuse_api}):
            with self.assertRaisesRegex(a['Block'],'OLD_API_BASELINE_SMOKE_CHECK_FAILED'):
                rehearsal(io.BytesIO(self.data),io.BytesIO(self.manifest),self.permit,self.plan,profile)
        self.assertFalse(any('/app/node_modules/.bin/prisma' in e for e in events));self.assertTrue(any(e[:2]==('volume','rm') for e in events))
    def test_v2_source_mismatch_fails_before_migration(self):
        rehearsal=a['rehearse'];events=[]
        class DB:
            def json(self,sql):return '180007'
        def command(*args,**kw):
            events.append(args)
            if args[0] in ('ps','network','volume') and ('ls' in args or args[0]=='ps'):return b''
        profile={'manifests_from_plan':lambda _:({},{}),'CHECK':{'DisposableDatabase':lambda _,command:DB()},
                 'capture_before':lambda *a:{},'logical_receipt':lambda *a:'f'*64}
        p=dict(self.permit,version=2,source_sha='e'*64)
        a['validate_scope'](p,self.plan,self.profile,self.lab,50)
        with patch.dict(rehearsal.__globals__,{'cmd':command,'wait_ready':lambda *a:None}):
            with self.assertRaisesRegex(a['Block'],'SOURCE_TO_RESTORED_LOGICAL_PROOF_MISMATCH'):
                rehearsal(io.BytesIO(self.data),io.BytesIO(self.manifest),p,self.plan,profile)
        self.assertFalse(any('/app/node_modules/.bin/prisma' in e for e in events))
        self.assertTrue(any(e[:2]==('volume','rm') for e in events))
    def test_smoke_exit_codes_identify_only_fixed_failure_not_response_body(self):
        # The real inline Node probe runs with mocked fetch; no Docker or data.
        setup="const routes=JSON.parse(process.argv[1]);const wrong=process.argv[3];global.fetch=async(url)=>{const path=new URL(url).pathname;if(wrong==='fetch:'+path)throw Error('private response body');return {status:wrong===path?500:(routes[path]??200),json:async()=>path==='/market/status'?{enabled:false,sandbox:false,storefrontOpen:wrong==='market'}:{revision:wrong==='release'?'wrong':process.argv[2]},body:{cancel:async()=>{}}}};"
        for wrong,code in (('',0),('/studios/public',41),('fetch:/market/orders/me',36),('market',60),('release',62)):
            result=subprocess.run(['node','-e',setup+a['SMOKE_JS'],json.dumps(a['SMOKE']),'a'*40,wrong],capture_output=True,timeout=10)
            self.assertEqual(result.returncode,code,(wrong,result.stderr));self.assertEqual(result.stdout+result.stderr,b'')
    def test_readiness_diagnostic_uses_only_fixed_exit_codes(self):
        wait=a['wait_ready']
        for code,expected in ((46,'MARKET_ORDERS_AUTH_HTTP_MISMATCH'),(99,'CONTAINER_EXEC_FAILED')):
            with patch.dict(wait.__globals__,{'cmd':lambda *args,**kw:(_ for _ in ()).throw(subprocess.CalledProcessError(code,['private']))}),patch.object(wait.__globals__['time'],'monotonic',side_effect=(0,0,121)),patch.object(wait.__globals__['time'],'sleep'):
                with self.assertRaisesRegex(a['Block'],'LAB_SERVICE_NOT_READY_'+expected):
                    wait('fixture',[],diagnostics=a['SMOKE_EXIT_CODES'])
    def test_old_production_origin_compatibility_without_external_dispatch(self):
        smoke=a['smoke_api'];events=[]
        def command(*args,**kw):
            events.append(args)
            return b'' if kw.get('capture') else None
        with patch.dict(smoke.__globals__,{'cmd':command,'wait_ready':lambda *args,**kw:None}):
            smoke('sha256:'+'1'*64,'usd-migration-rehearsal-1-2','postgresql://usd:dummy@private-db:5432/usd?schema=public','fixture-api','a'*40)
        run=next(e for e in events if e[0]=='run')
        env=dict(e.split('=',1) for i,arg in enumerate(run[:-1]) if arg=='-e' for e in [run[i+1]])
        self.assertEqual({k:env[k] for k in ('FRONTEND_URL','CORS_ORIGINS','CSRF_TRUSTED_ORIGINS')},dict.fromkeys(('FRONTEND_URL','CORS_ORIGINS','CSRF_TRUSTED_ORIGINS'),'https://usd-russia.ru'))
        self.assertEqual({k:env[k] for k in ('API_PUBLIC_URL','PUBLIC_API_URL')},dict.fromkeys(('API_PUBLIC_URL','PUBLIC_API_URL'),'https://api.usd-russia.ru'))
        self.assertEqual(env['S3_ENDPOINT'],'http://no-storage.invalid:9000')
        self.assertEqual(env['DATABASE_URL'],'postgresql://usd:dummy@private-db:5432/usd?schema=public')
        self.assertEqual({k:env[k] for k in ('SMTP_EGRESS_ALLOWED','PUSH_ENABLED','MAIL_CRITICAL_STAGE_NOTICES_ENABLED')},dict.fromkeys(('SMTP_EGRESS_ALLOWED','PUSH_ENABLED','MAIL_CRITICAL_STAGE_NOTICES_ENABLED'),'false'))
        self.assertEqual(env['MAIL_ACCOUNT_ONLY'],'true')
        self.assertTrue(all(v=='false' for k,v in env.items() if k.startswith('USD_MARKET_')))
        self.assertGreaterEqual(len(env['JWT_SECRET']),32)
        self.assertFalse(any(k.startswith(('GMAIL_','GOOGLE_','PUSH_VAPID_','SMTP_USER','SMTP_PASS')) for k in env))
        self.assertNotIn('USD_SYNTHETIC_CANDIDATE',env);self.assertNotIn('USD_VENUE_LAN_MODE',env)
        self.assertNotIn('--publish',run);self.assertNotIn('-p',run);self.assertNotIn('--mount',run);self.assertNotIn('-v',run);self.assertNotIn('--env-file',run)
        self.assertEqual(run[run.index('--network')+1],'usd-migration-rehearsal-1-2')
        self.assertIn('--cap-drop=ALL',run);self.assertIn('--security-opt=no-new-privileges',run)
    def test_root_boundary_refuses_local_execution(self):
        with self.assertRaisesRegex(a['Block'],'ROOT_REVIEWED_INSTALL_REQUIRED'):a['main'](['probe'])

if __name__=='__main__':unittest.main()
