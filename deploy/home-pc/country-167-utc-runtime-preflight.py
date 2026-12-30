#!/usr/bin/env python3
"""Same-schema UTC runtime repin after exact167. Source-only HOLD, no SQL or admission."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import types

HERE=Path(__file__).parent
BASE_COMMIT='f9187bd1c71f392ea99d7b95298eead5e5261091'
RESEARCH_COMMIT='d5b792bd0899a593bc2553d4c2a23df00d2b61f0'
PROFILE_SHA='e9a2422bfe8dc0d1da798d1e182e2cf07bd52d27e2dfd050c84b1470dcee60e4'
PLANNER_SHA='38ad9e158f24f47eacea752e8f89e11c9305c67f13a7cd84c87e16ec2e43f7ec'
SCHEMA_SHA='1d9765172ad428d1366bdc57e9902310864305f6cd8c5aca3226f77d5f3e3c64'
MIGRATIONS_SHA='f82b8a51ee08399baf0bb17c3bf959f3160dee4656a96e85595e3641313e24c5'
CONFIG_SHA='0b1f514d44e776296ba4a1d1fdb02752656486ff335497652f40f49e66392f8f'
LOCK_SHA='99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900'
SEEDS_BEFORE={'seed.ts':'86f1f87ec73ea03caf0cd51e8c164f342d7540434ec29e414739d13930bbade5','test-seed.ts':'12f81cd8fdfcde4f87332bdb2d229c895031fc77cebcf9c6675032d3ea18fb51'}
SEEDS_AFTER={'seed.ts':'22b80485f6c07e20e01f10c6869643dfde7a26b6401f99203e9d2626759552ea','test-seed.ts':'eafffd0ef4c7a9fbb1df846120cd79e07035ef7647359bb86cd2cda61ef4452d'}
AUXILIARY=('country-167-utc-runtime-preflight.py','test-country-167-utc-runtime-preflight.py','COUNTRY_167_UTC_RUNTIME_HOLD.md')
PINNED_DELTA=[{'path': 'backend/src/prisma/prisma.service.ts', 'before': {'bytes': 2336, 'sha256': 'a52ec841d7408eacb6e0b92550d895f07a8deddb6eaee6ba16e0258f4dbd312d', 'git_blob': '6b54f37593c0c75c53330b8f619b889f2de7d22a', 'mode': '100644'}, 'after': {'bytes': 2710, 'sha256': 'a15a8d296efe5a4c227964dc5880906a6f94401c8ed693db2c71fa459b3199e0', 'git_blob': '1481520cc5d2ecacb155ee89650cbabcb8ab5216', 'mode': '100644'}}, {'path': 'backend/src/prisma/utc-prisma-adapter.ts', 'before': None, 'after': {'bytes': 1252, 'sha256': 'e8e9b6aa7d21e5a5a705707d938aeb37bcb97437f2a0c008e201d408d75a220e', 'git_blob': '4153a9d647c81deaa7a3e4d662b93d8175a84c79', 'mode': '100644'}}, {'path': 'backend/src/scripts/create-admin.ts', 'before': {'bytes': 2203, 'sha256': '62a51a7ed5421658f9301f4ea1f6392a595911aedb6950bd05799effc9774cd4', 'git_blob': 'a45feaec9cca0bea0c55d06d582922c289cb1e27', 'mode': '100644'}, 'after': {'bytes': 2208, 'sha256': '7c4122b4ba25cfc2712f7b19e57f851398da5b0e3f19c312b40ea1cf2c884f83', 'git_blob': '1cfc9b91b1fc3f3a41539ccd754adad424e3438e', 'mode': '100644'}}, {'path': 'backend/src/scripts/finalize-venue-return.ts', 'before': {'bytes': 7676, 'sha256': 'f5efdbdeed6bb29206961c566ff719e4ceb3abd1ae0ac5cc7db509d16ab3b919', 'git_blob': 'acc3dc3c6b79dbfa0eca99fce19bf5955c270f9e', 'mode': '100644'}, 'after': {'bytes': 7708, 'sha256': '2af7e6c2dd5171dd4262bc1e2fd1e6766c40844a2d1482884c8a767001d40824', 'git_blob': '1b496bbdcbfc5bc30d12dc934075b0f6f4771d04', 'mode': '100644'}}, {'path': 'backend/prisma/seed.ts', 'before': {'bytes': 4213, 'sha256': '86f1f87ec73ea03caf0cd51e8c164f342d7540434ec29e414739d13930bbade5', 'git_blob': '9b977aa919f5995a763a0fbf2be0bf6aa66b6716', 'mode': '100644'}, 'after': {'bytes': 4226, 'sha256': '22b80485f6c07e20e01f10c6869643dfde7a26b6401f99203e9d2626759552ea', 'git_blob': '9a18f179abb0139f2696f7b2c8527ed3c6a25418', 'mode': '100644'}}, {'path': 'backend/prisma/test-seed.ts', 'before': {'bytes': 38393, 'sha256': '12f81cd8fdfcde4f87332bdb2d229c895031fc77cebcf9c6675032d3ea18fb51', 'git_blob': '2923389f44b23c47ddfb9cf632293d0720936e54', 'mode': '100644'}, 'after': {'bytes': 38406, 'sha256': 'eafffd0ef4c7a9fbb1df846120cd79e07035ef7647359bb86cd2cda61ef4452d', 'git_blob': '0692152731bfa363f544b580d94c4eafa26abe99', 'mode': '100644'}}, {'path': 'deploy/venue-lan/import-stage.mjs', 'before': {'bytes': 61135, 'sha256': '78dc780214c920d3b4afa74842cb6106d4a628fd9648324b257abbc0bb7a8515', 'git_blob': '6664d5e92d83c562a5bdc6ba02adc752bd9c3755', 'mode': '100644'}, 'after': {'bytes': 63267, 'sha256': '8e2b813461d09cb9dc77dde57cbce960e8ba1d9971576c3088c88342eaee7c6c', 'git_blob': '63b2b6ad41a9bbebf27481daed292138c0b24ed1', 'mode': '100644'}}, {'path': 'deploy/venue-lan/provision-existing-staff.mjs', 'before': {'bytes': 13329, 'sha256': '6c94f32664baf9cb0d6b090e60aeab246077b670351061ecdc3b8c3e59c46aff', 'git_blob': 'e06b3a7e4802f5e9acd545d027ddbe2e01fbfa8f', 'mode': '100644'}, 'after': {'bytes': 13357, 'sha256': 'eb3b94f068cc2c61a77fbac61f7ad8421b0e32d500871d152ff5fd0f325e9062', 'git_blob': 'fc8506dc671460a77c289aabfb8fae7d511f9fdc', 'mode': '100644'}}, {'path': 'deploy/venue-lan/provision-staff.mjs', 'before': {'bytes': 7484, 'sha256': '57df0ae837dc941541f57a078fc248cd6d7a1d0bdfde2dd9ad615844f120924e', 'git_blob': 'd13f609ba25774a975c18f729c141dbb12f2405e', 'mode': '100644'}, 'after': {'bytes': 7512, 'sha256': '955f1dc96afc18e7289c966da6d527c537bf07e64594d069354e10a123988fe7', 'git_blob': 'f45e2925c873dbe080c8e04d0c8f7de37e510a21', 'mode': '100644'}}, {'path': 'deploy/venue-lan/export-venue-return.mjs', 'before': {'bytes': 5651, 'sha256': '5df6498168d8db5d2aa7d62c2b456c873d9dd55d397cc14602edd61d0d312383', 'git_blob': '7e89ec8991ef3bc9c744285e2faf15072df619da', 'mode': '100644'}, 'after': {'bytes': 5679, 'sha256': '81564ebe61aa205eb24fb351c6bd2ac40b939d24caa401f3681fdf1979518d03', 'git_blob': 'daaef0daf5dc2dc9a339b153b05bfc642085073c', 'mode': '100644'}}, {'path': 'deploy/venue-lan/test-import-stage.mjs', 'before': {'bytes': 60288, 'sha256': '66fa7a19fe4c89dcc6c24305127a2a4e7e61294f5d78c8a756744d1848aafaf5', 'git_blob': '27b290352efbc13875f40a0c161778c8a0cb1410', 'mode': '100644'}, 'after': {'bytes': 63160, 'sha256': 'ab51658318e50811b9762f1e3bfd2fbea2bd1649216166365effc4c47aa12516', 'git_blob': '7e5788f57239cca450d3c9fc4cb5e2c0af4036e8', 'mode': '100644'}}, {'path': 'backend/test/prisma-utc-standalone-native.mjs', 'before': None, 'after': {'bytes': 19728, 'sha256': '46848cac686d6caf4ad96347c153be04e16d35485a01fb733e54290464373c38', 'git_blob': 'd2ac8ceadf4c079233c3c952904ffcedcf81fa8e', 'mode': '100644'}}, {'path': 'backend/test/fixtures/run-prisma-utc-standalone-native.sh', 'before': None, 'after': {'bytes': 1794, 'sha256': '6777a08fbf7f5c59646e3b77def88dbee95c57625318e05e296e2d3f8b054a38', 'git_blob': '3bb6be9cde4eff0873d4c6938ef77cdc64158704', 'mode': '100755'}}, {'path': 'backend/docs/prisma-utc-standalone-next.md', 'before': None, 'after': {'bytes': 7853, 'sha256': 'ca95e4938cff5b5f67142cac3f9c7ab3c1398cc902a8b33b3a5979c5086c9106', 'git_blob': '2a490e9642bba58af6d0f8cd11868d15ea02b953', 'mode': '100644'}}, {'path': '.github/workflows/market-event-pickup-ci.yml', 'before': {'bytes': 5381, 'sha256': '6642c81e5a691fbdf83ac33621f6abc7c9346383a7052d5466dc94515951011d', 'git_blob': '6800dde29395fd64a6da4f680f0dc82b5b0cf74b', 'mode': '100644'}, 'after': {'bytes': 5449, 'sha256': '1373c56be2e54d3627401d3a2c44f1572dd032cb1c84fd88498380801b36dc16', 'git_blob': '5e8be8f957754c3a7d8da7a9de938c34035b9bf8', 'mode': '100644'}}, {'path': '.github/workflows/venue-db-acceptance.yml', 'before': {'bytes': 15174, 'sha256': '808be9b78590fdc60166febf4988ad336e7579f1b1be5b98aa571b0df14a4806', 'git_blob': 'ffa7dded30e0eb4f18686d3fbee1ab6ce8d918ae', 'mode': '100644'}, 'after': {'bytes': 15310, 'sha256': 'ed35650605cdbe8f15d9ce3349dd8a3713725b74400318f92ad64cea0caec32a', 'git_blob': 'ca9cba667c110c2e215cd710e8bf169344a7c02b', 'mode': '100644'}}, {'path': 'backend/docs/prisma-utc-pool-next.md', 'before': None, 'after': {'bytes': 14196, 'sha256': '0e5a39193d1ee158d19f87a4860bbed18d05d40946114f86d363d08fbc03e783', 'git_blob': '49e470b4f8906e9eed54314231f4e54d1987c29b', 'mode': '100644'}}, {'path': 'backend/test/car-merge.e2e-spec.ts', 'before': {'bytes': 20040, 'sha256': '72dd6f7e810dd080df2420783094581a6745fae2055935b7393d228b79120da4', 'git_blob': 'c5eff7e221fb2c93b64547db911264a93ef6d947', 'mode': '100644'}, 'after': {'bytes': 20255, 'sha256': '32d4daa052b10674bc8dc15c04909e6a77962d01ea60006e6618bd1df65bf6f2', 'git_blob': 'c52dd6cdf9d88a96cd59d07de6e43412164e24d5', 'mode': '100644'}}, {'path': 'backend/test/market-event-pickup.e2e-spec.ts', 'before': {'bytes': 45482, 'sha256': '6bfd7f1bc5695e65555e9625e664655e05c09d6999ef58464c69da2aac6cff23', 'git_blob': '825c15797174ac0ff5922564740e2380eb8cc880', 'mode': '100644'}, 'after': {'bytes': 46128, 'sha256': '30607575e74edc5dc2796f9fa7e1dbd8e47ed14535301dd880b4fd0ce15d81c8', 'git_blob': 'a9944f25f40c379acb77781e7e3af5e160d87318', 'mode': '100644'}}, {'path': 'backend/test/fixtures/prisma-service-before-utc.ts', 'before': None, 'after': {'bytes': 2343, 'sha256': 'c60b7487e0e87ebf6e0d1122b4b58389f0fa2fc83706e7ab3f5b2817b14cd4f5', 'git_blob': 'e17b34ba5f5e6b37f4133b1185d3317685a41018', 'mode': '100644'}}, {'path': 'backend/test/fixtures/run-prisma-utc-pool-native.sh', 'before': None, 'after': {'bytes': 2953, 'sha256': 'a3a050617c349c95899accf548c3861ffa60c90749940048f6519831a7666e8d', 'git_blob': '0a6ebfbd3e86c199a427578176440c84bbd84c3e', 'mode': '100755'}}, {'path': 'backend/test/prisma-utc-pool-native.ts', 'before': None, 'after': {'bytes': 13087, 'sha256': 'bfc60e11cfa437579e3f6fc706a05fbef53b2601f004d869e4ded8e6ef44db59', 'git_blob': 'd4f9298f00ac6042e68ae23d85ee3d1ffcd2abe5', 'mode': '100644'}}, {'path': 'backend/test/fixtures/assert-utc167-history.mjs', 'before': None, 'after': {'bytes': 2815, 'sha256': '3618aa6c4fe14d284d58831c64fc74433ebb305c2846986639111e966c7bb786', 'git_blob': '6e2993ef58d0dc3006563049cafea2cb61fb5c1c', 'mode': '100644'}}, {'path': 'backend/test/fixtures/assert-utc167-history.d.mts', 'before': None, 'after': {'bytes': 174, 'sha256': 'f9f1e6f3fed5e072ab30552e42f347ac206c4ac2a00680fe5fad8c07d8454243', 'git_blob': 'c033c5e49a8ba1b07952737d0ef42780e86af457', 'mode': '100644'}}, {'path': 'backend/test/prisma-utc-standalone-167-native.mjs', 'before': None, 'after': {'bytes': 19859, 'sha256': '1209664c836bd68f0978360fb2f19508cbec294edf18778a80ad85e68da33b0d', 'git_blob': '683786db2700f73561e201c71a3058255ae219c1', 'mode': '100644'}}, {'path': 'backend/test/prisma-utc-pool-167-native.ts', 'before': None, 'after': {'bytes': 13162, 'sha256': 'ac72b53591d9b7eacd4fdbae44fc400fa74b7c83fc5dbec2d89046d329a260e9', 'git_blob': '8604d54984086206ae6c0aa76327b0e7a5b62651', 'mode': '100644'}}, {'path': 'backend/test/fixtures/run-prisma-utc-standalone-167-native.sh', 'before': None, 'after': {'bytes': 1863, 'sha256': 'eb8b55b911e4863d87abdafa6111ac34582c3b081e2e34f6c3d8c9a49f1229bd', 'git_blob': 'a99b9bca3154ad0d1ff55e7d530e533c51b39ca2', 'mode': '100755'}}, {'path': 'backend/test/fixtures/run-prisma-utc-pool-167-native.sh', 'before': None, 'after': {'bytes': 3018, 'sha256': 'a677ae6e748686768ea62474ff8168aa1be671d4deb45dec35935845a4e62e64', 'git_blob': '405225dbc5a257928b84ca2109c432ccb3edc827', 'mode': '100755'}}, {'path': 'backend/test/regional-staff-activation-hold-utc167.e2e-spec.ts', 'before': None, 'after': {'bytes': 19343, 'sha256': 'dd0759996dfa783bbbde983a5c476ceebf473ad4dd04ed89f085ef2f7951758d', 'git_blob': '85ff5a964443fad00127ec817cefc03a3b8ce6d0', 'mode': '100644'}}, {'path': 'backend/test/fixtures/run-regional-hold-utc167-native.sh', 'before': None, 'after': {'bytes': 2058, 'sha256': 'ec0fb8590a2109a4084ce9499451c423c9cfdc706dadc225983c8df1db49c361', 'git_blob': 'df6091f9d2956c91c2865cf8ccc7ec4d149c106c', 'mode': '100755'}}]

class Refused(ValueError): pass
def require(value,reason):
    if not value: raise Refused(reason)
def sha(b):return hashlib.sha256(b).hexdigest()
def canonical(x):return json.dumps(x,sort_keys=True,separators=(',',':'),ensure_ascii=True).encode('ascii')
def identity(b,mode='100644'):
    return {'bytes':len(b),'sha256':sha(b),'git_blob':hashlib.sha1(f'blob {len(b)}\0'.encode('ascii')+b).hexdigest(),'mode':mode}
def read_regular(path):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,'rb') as f:
        m=os.fstat(f.fileno());require(stat.S_ISREG(m.st_mode) and m.st_size<=2*1024*1024,'UNTRUSTED_SOURCE_FILE');b=f.read(2*1024*1024+1)
    require(len(b)==m.st_size,'SOURCE_FILE_CHANGED');return b,'100755' if m.st_mode&0o111 else '100644'
def module(name,expected):
    path=HERE/name;raw,mode=read_regular(path);require(mode=='100644' and sha(raw)==expected,'UNTRUSTED_PROFILE_HELPER');m=types.ModuleType(name);m.__file__=str(path);exec(compile(raw,str(path),'exec'),m.__dict__);return m
def load_modules(): return module('country-partner-central-review-bundle-preflight.py',PROFILE_SHA),module('reviewed-complex-plan.py',PLANNER_SHA)
def local_identity(path):
    if not os.path.lexists(path):return None
    b,mode=read_regular(path);return identity(b,mode)
def migration_pin(profile,rows,lock):
    require(lock==LOCK_SHA and len(rows)==167 and profile.base.digest(profile.base.canonical(rows))==MIGRATIONS_SHA,'EXACT_167_MIGRATION_SOURCE_REQUIRED')
    profile.classify(rows[:154],rows,lock,lock)
def pinned_snapshot(profile,rows,lock,snapshot,seeds):
    migration_pin(profile,rows,lock);require(snapshot['schema_sha256']==SCHEMA_SHA and snapshot['config_sha256']==CONFIG_SHA and snapshot['lock_sha256']==LOCK_SHA and snapshot['seeds']==seeds and snapshot['migrations']==[{'name':r[0],'sha256':r[-1]} for r in rows],'EXACT_167_PRISMA_COMPANIONS_REQUIRED')
def report(source,**more):
    return {'profile':'country-167-utc-runtime-source-only-v1','outcome':'EXACT_RUNTIME_DELTA_SOURCE_ONLY_HOLD','source':source,'base_commit':BASE_COMMIT,'research_commit':RESEARCH_COMMIT,'migration_count':167,'migration_delta':0,'schema_sha256':SCHEMA_SHA,'migration_manifest_sha256':MIGRATIONS_SHA,'original_research_paths':22,'current_fixture_paths':8,'old_seed_sha256':SEEDS_BEFORE,'new_seed_sha256':SEEDS_AFTER,'prisma_tree_changes_seed_files_only':True,'existing_country_release_profile_changed':False,'same_schema_release_requires_independent_pin_promotion':True,'historical_timestamp_integrity_verified':False,'production_runtime_verified':False,'release_authorized':False,'admit_release':False,'live_apply':False,'feature_activation':False,**more}
def verify_local(profile,base,overlay):
    rows,lock=profile.filesystem_snapshot(base/'backend/prisma/migrations');migration_pin(profile,rows,lock)
    require(sha(read_regular(base/'backend/prisma/schema.prisma')[0])==SCHEMA_SHA and sha(read_regular(base/'backend/prisma7.config.ts')[0])==CONFIG_SHA,'EXACT_167_BASE_PRISMA_REQUIRED')
    for p in PINNED_DELTA:
        before=base/p['path'];before=before.resolve(strict=True) if os.path.lexists(before) else before
        require(local_identity(before)==p['before'] and local_identity(overlay/p['path'])==p['after'],'EXACT_RUNTIME_PREIMAGE_OR_DELTA_MISMATCH')
    # Overlay is not a full checkout; only named source paths are attested here.
    return report('LOCAL_OVERLAY_ONLY_NOT_IMMUTABLE_GIT_EVIDENCE')
def git_changed(objects,old,new,path='',depth=0):
    require(depth<64,'GIT_TREE_TOO_DEEP')
    if old==new:return {}
    a=objects.entries(old) if old else {};b=objects.entries(new) if new else {};out={}
    for n in sorted(set(a)|set(b)):
        x,y=a.get(n),b.get(n);p=path+n
        if x==y:continue
        if (x and x[0]=='40000') or (y and y[0]=='40000'):
            require(not x or x[0]=='40000','CHANGED_GIT_ENTRY_TYPE');require(not y or y[0]=='40000','CHANGED_GIT_ENTRY_TYPE')
            out.update(git_changed(objects,x[1] if x else None,y[1] if y else None,p+'/',depth+1))
        else:
            def entry(z):
                if z is None:return None
                require(z[0] in ('100644','100755'),'CHANGED_NONREGULAR_GIT_ENTRY');b=objects.object(z[1],'blob');r=identity(b,z[0]);require(r['git_blob']==z[1],'GIT_BLOB_MISMATCH');return r
            out[p]={'path':p,'before':entry(x),'after':entry(y)}
        require(len(out)<=64,'EXCESS_RUNTIME_DIFF_PATHS')
    return out
def trusted_package_files():
    # Called from a separately trusted review package; never execute candidate helper.
    result={f'deploy/home-pc/{n}':{'path':f'deploy/home-pc/{n}','before':None,'after':local_identity(HERE/n)} for n in AUXILIARY}
    require(all(r['after'] is not None and r['after']['mode']=='100644' for r in result.values()),'TRUSTED_PACKAGE_AUXILIARY_REQUIRED')
    return result
def verify_git(profile,objects,old_commit,old_tree,new_commit,new_tree):
    require(old_commit==BASE_COMMIT and old_commit!=new_commit and old_tree!=new_tree,'EXACT_167_RUNTIME_PARENT_REQUIRED')
    headers=objects.object(new_commit,'commit').split(b'\n\n',1)[0].split(b'\n')
    require([line for line in headers if line.startswith(b'parent ')]==[b'parent '+BASE_COMMIT.encode('ascii')],'EXACT_DIRECT_RUNTIME_PARENT_REQUIRED')
    old,old_lock=profile.git_snapshot(objects,old_commit,old_tree);new,new_lock=profile.git_snapshot(objects,new_commit,new_tree)
    a=objects.snapshot_commit(old_commit,old_tree);b=objects.snapshot_commit(new_commit,new_tree)
    pinned_snapshot(profile,old,old_lock,a,SEEDS_BEFORE);pinned_snapshot(profile,new,new_lock,b,SEEDS_AFTER)
    require(old==new and a['prisma_tree']!=b['prisma_tree'],'SAME_SCHEMA_RUNTIME_ONLY_REQUIRED')
    require(git_changed(objects,old_tree,new_tree)=={**{r['path']:r for r in PINNED_DELTA},**trusted_package_files()},'FULL_EXACT_RUNTIME_GIT_DIFF_REQUIRED')
    # Legacy country and season-contract profiles must refuse changed seed pins.
    return report('IMMUTABLE_LOCAL_GIT_SOURCE_ONLY',old_tree=old_tree,new_commit=new_commit,new_tree=new_tree,predecessor_prisma_tree=a['prisma_tree'],candidate_prisma_tree=b['prisma_tree'])
def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__);sub=p.add_subparsers(dest='mode',required=True);local=sub.add_parser('overlay');local.add_argument('base',type=Path);local.add_argument('overlay',type=Path);git=sub.add_parser('git');git.add_argument('--git-dir',type=Path,required=True);git.add_argument('--old-tree',required=True);git.add_argument('--new-commit',required=True);git.add_argument('--new-tree',required=True);a=p.parse_args(argv)
    try:
        profile,planner=load_modules();result=verify_local(profile,a.base,a.overlay) if a.mode=='overlay' else verify_git(profile,planner.GitObjects(a.git_dir),BASE_COMMIT,a.old_tree,a.new_commit,a.new_tree);print(json.dumps(result,sort_keys=True));return 0
    except (Exception,KeyboardInterrupt):print('COUNTRY_167_UTC_RUNTIME_SOURCE_REFUSED',file=sys.stderr);return 1
if __name__=='__main__':sys.exit(main())
