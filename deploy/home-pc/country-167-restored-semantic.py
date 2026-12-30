#!/usr/bin/env python3
"""Read-only dormant country167 evidence in an explicitly isolated private restore. Never admission."""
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
PROFILE_SHA='e9a2422bfe8dc0d1da798d1e182e2cf07bd52d27e2dfd050c84b1470dcee60e4'
CHECK_SHA='b2c373d1b11f5948deedeae13e7486a9be081c5b1a8ee2fe3e9c1cf8859310f8'
BOUNDARY_SHA='982d7f5f5ecb9bfedd00f501eceb43df5566e0337880cef4c1c2e3a18dda4ad0'
LEDGERS=('SeasonEligibleCountry','UserSeriesRoleGrant','UserStageRoleGrant','CountryEntryFeeTariffVersion','StageEntryFeeTariffVersion','CountryEntryFeeTariffCurrent','StageEntryFeeTariffCurrent','EntryFeeTariffOperation','EntryFeeParticipationCycle','EntryFeeAssessment','EntryFeeCycleState','EntryFeeReceipt','RegionalStaffAssignmentDraft','RegionalStaffActivationHold','RegionalStaffReadAuthority','RegionalJudgeInspectionAuthority','PartnerEventDraftAuthority','PartnerEventDraftProposal','PartnerEventDraftOperation','PartnerEventDraftReview')
COUNTRIES=[{'code':'KZ','name':'Казахстан','currencyCode':'KZT','locales':['ru-KZ','kk-KZ'],'isEnabled':False,'currencyExponent':None},{'code':'RU','name':'Россия','currencyCode':'RUB','locales':['ru-RU'],'isEnabled':True,'currencyExponent':None}]
SERIES=[{'code':'INT','name':'USD Международный','kind':'INTERNATIONAL','countryCode':None,'isEnabled':False},{'code':'KZ','name':'USD Казахстан','kind':'NATIONAL','countryCode':'KZ','isEnabled':False},{'code':'RU','name':'USD Россия','kind':'NATIONAL','countryCode':'RU','isEnabled':True}]
NULLS={'Season':('seriesCode','qualificationRules'),'Stage':('hostCountryCode','eventTimeZone','startsAt'),'Record':('seriesCode',),'User':('regionalReadAuthorityRevision',)}
ROLE=re.compile(r'[A-Za-z_][A-Za-z0-9_]{0,62}')
HEX=re.compile(r'[0-9a-f]{64}')
class Refused(ValueError): pass

def require(value, reason):
    if not value: raise Refused(reason)

def sha(data): return hashlib.sha256(data).hexdigest()
def canonical(data): return json.dumps(data,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode('ascii')
def digest(data): return sha(canonical(data))
def read_pinned(path,expected,maximum=2*1024*1024):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,'rb') as f:
        m=os.fstat(f.fileno());require(stat.S_ISREG(m.st_mode) and m.st_size<=maximum,'UNTRUSTED_SOURCE_FILE')
        b=f.read(maximum+1)
    require(len(b)==m.st_size and sha(b)==expected,'UNTRUSTED_SOURCE_BYTES');return b

def module(name,expected):
    p=HERE/name;raw=read_pinned(p,expected);m=types.ModuleType(name);m.__file__=str(p);exec(compile(raw,str(p),'exec'),m.__dict__);return m

def load_modules(): return module('country-partner-central-review-bundle-preflight.py',PROFILE_SHA),module('rehearse-schema-data-check.py',CHECK_SHA)

# Parse only immutable pinned bytes, never accept an arbitrary SQL dialect as policy.
ID=r'"?[A-Za-z_][A-Za-z0-9_]*"?'
TRIGGER=re.compile(r'CREATE (CONSTRAINT )?TRIGGER ('+ID+r')\s+(BEFORE|AFTER)\s+(.*?)\s+ON ('+ID+r')\s+(DEFERRABLE INITIALLY DEFERRED\s+)?FOR EACH (ROW|STATEMENT)\s+EXECUTE FUNCTION ('+ID+r')\(\);',re.S)
FUNCTION=re.compile(r'CREATE FUNCTION ('+ID+r')\(([^)]*)\) RETURNS (trigger|boolean)\s+LANGUAGE (plpgsql|sql)(.*?) AS \$\$(.*?)\$\$;',re.S)
def source_catalog(profile,migrations):
    rows,lock=profile.filesystem_snapshot(migrations)
    profile.classify(rows[:154],rows,lock,lock)
    triggers={};functions={};tables=set();constraints={}
    for name,_,_,h in rows[154:]:
        sql=read_pinned(migrations/name/'migration.sql',h).decode('utf-8')
        tables.update(re.findall(r'CREATE TABLE "([A-Za-z_][A-Za-z0-9_]*)"',sql))
        cn_pattern=r'CONSTRAINT\s+"([^"\n]+)"\s+(PRIMARY KEY|FOREIGN KEY|CHECK|UNIQUE)'
        cn_count=0
        for table,clause in re.findall(r'(?:CREATE|ALTER) TABLE\s+"([^"\n]+)"([^;]*);',sql):
            for cname,kind in re.findall(cn_pattern,clause):
                require(cname not in constraints,'DUPLICATE_CONSTRAINT');constraints[cname]={'type':{'PRIMARY KEY':'p','FOREIGN KEY':'f','CHECK':'c','UNIQUE':'u'}[kind],'table':table};cn_count+=1
        require(cn_count==len(re.findall(cn_pattern,sql)),'UNRECOGNIZED_PINNED_CONSTRAINT')
        # PostgreSQL creates deterministic names for the exact inline PK/UNIQUE
        # declarations in these pinned sources. Keep them in the inventory too.
        for table,clause in re.findall(r'CREATE TABLE\s+"([^"\n]+)"([^;]*);',sql):
            for col in re.findall(r'(?:^|[(,])\s*"?([A-Za-z_][A-Za-z0-9_]*)"?\s+UUID(?:\s+NOT NULL)?\s+PRIMARY KEY\s*(?=,|\))',clause):
                cname=table+'_pkey';require(cname not in constraints,'DUPLICATE_CONSTRAINT');constraints[cname]={'type':'p','table':table}
            for col in re.findall(r'(?:^|[(,])\s*"?([A-Za-z_][A-Za-z0-9_]*)"?\s+(?:UUID|TEXT)(?:\s+NOT NULL)?\s+UNIQUE\s*(?=,|\))',clause):
                cname=table+'_'+col+'_key';require(cname not in constraints,'DUPLICATE_CONSTRAINT');constraints[cname]={'type':'u','table':table}
        ts=list(TRIGGER.finditer(sql));fs=list(FUNCTION.finditer(sql))
        require(len(ts)==len(re.findall(r'^CREATE (?:CONSTRAINT )?TRIGGER ',sql,re.M)) and len(fs)==len(re.findall(r'^CREATE FUNCTION ',sql,re.M)),'UNRECOGNIZED_PINNED_TRIGGER_OR_FUNCTION')
        for m in ts:
            constraint,tname,timing,events,table,deferred,level,fn=m.groups();cols=[];bits=(2 if timing=='BEFORE' else 0)|(1 if level=='ROW' else 0)
            for event in events.split(' OR '):
                k,_,rest=event.partition(' OF ');require(k in ('INSERT','DELETE','UPDATE','TRUNCATE'),'UNKNOWN_TRIGGER_EVENT');bits|={'INSERT':4,'DELETE':8,'UPDATE':16,'TRUNCATE':32}[k]
                if rest:cols=[c.strip().strip('"') for c in rest.split(',')];require(k=='UPDATE' and all(ROLE.fullmatch(c) for c in cols),'UNKNOWN_TRIGGER_COLUMN')
            key=table.strip('"')+'.'+tname.strip('"');require(key not in triggers,'DUPLICATE_TRIGGER');triggers[key]={'type':bits,'function':fn.strip('"'),'constraint':bool(constraint),'deferred':bool(deferred),'columns':sorted(cols),'enabled':'O','plain':True}
        for m in fs:
            name,args,returns,lang,opts,body=m.groups();name=name.strip('"');require(name not in functions,'DUPLICATE_FUNCTION')
            functions[name]={'body':sha(body.encode('utf-8')),'language':lang,'returns':returns,'arguments':0 if not args else 1,'volatility':'i' if 'IMMUTABLE' in opts else 'v','fixed_path':'SET search_path FROM CURRENT' in opts,'security_definer':False}
    require(tables==set(LEDGERS)|{'Country','CompetitionSeries'} and len(triggers)==48 and len(functions)==27 and len(constraints)==122,'CANDIDATE_CATALOG_INCOMPLETE')
    return rows,triggers,functions,constraints

# The existing fingerprint reader forces UTC at connection startup. A second
# independently loaded, pinned reader removes ONLY that startup option so a
# non-UTC database/default cannot be hidden by evidence collection itself.
def unforced_timezone_reader():
    check=module('rehearse-schema-data-check.py',CHECK_SHA)
    token='-c TimeZone=UTC '
    require(check.PG_OPTIONS.count(token)==1 and '-c default_transaction_read_only=on ' in check.PG_OPTIONS,'TIMEZONE_OBSERVATION_OPTIONS_CHANGED')
    check.PG_OPTIONS=check.PG_OPTIONS.replace(token,'')
    return check

IDENTITY_SQL="(SELECT encode(sha256(convert_to(system_identifier::text||':'||current_database()||':'||(SELECT oid::text FROM pg_database WHERE datname=current_database()),'UTF8')),'hex') FROM pg_control_system())"
def timezone_sql(app_role):
    require(type(app_role) is str and ROLE.fullmatch(app_role),'INVALID_EXPLICIT_APP_ROLE')
    return f'''SELECT jsonb_build_object('timezone',current_setting('TimeZone'),'readonly',current_setting('transaction_read_only'),
 'db_identity',{IDENTITY_SQL},'source',(SELECT source FROM pg_settings WHERE name='TimeZone'),
 'app_role_found',EXISTS(SELECT FROM pg_roles WHERE rolname='{app_role}'),
 'role_database_timezones',(SELECT coalesce(jsonb_agg(jsonb_build_object('database',CASE WHEN s.setdatabase=0 THEN 'ALL' ELSE 'CURRENT' END,'role',CASE WHEN s.setrole=0 THEN 'ALL' WHEN s.setrole=(SELECT oid FROM pg_roles WHERE rolname=current_user) THEN 'BOOTSTRAP' ELSE 'APP' END,'value',substring(cfg FROM position('=' in cfg)+1)) ORDER BY s.setdatabase,s.setrole,cfg),'[]'::jsonb) FROM pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) AS entries(cfg) WHERE s.setdatabase IN (0,(SELECT oid FROM pg_database WHERE datname=current_database())) AND (s.setrole=0 OR EXISTS(SELECT FROM pg_roles r WHERE r.oid=s.setrole AND r.rolname IN (current_user,'{app_role}'))) AND lower(split_part(cfg,'=',1))='timezone'),
 'file_timezones',(SELECT coalesce(jsonb_agg(setting ORDER BY seqno),'[]'::jsonb) FROM pg_file_settings WHERE lower(name)='timezone' AND applied),
 'file_errors',(SELECT count(*) FROM pg_file_settings WHERE error IS NOT NULL));'''

def validate_timezone(obs,unforced):
    require(type(unforced) is dict and set(unforced)=={'timezone','readonly','db_identity','source','app_role_found','role_database_timezones','file_timezones','file_errors'},'UNFORCED_TIMEZONE_EVIDENCE_MISSING')
    require(obs.get('timezone')=='UTC' and unforced['timezone']=='UTC' and unforced['readonly']=='on' and unforced['db_identity']==obs['db_identity'] and unforced['app_role_found'] is True,'DATABASE_TIMEZONE_NOT_EXACT_UTC')
    require(unforced['source'] in ('default','environment variable','configuration file','command line','global','database','user','database user','override'),'UNFORCED_TIMEZONE_SOURCE_UNVERIFIED')
    require(type(unforced['file_errors']) is int and unforced['file_errors']==0 and isinstance(unforced['file_timezones'],list) and all(v=='UTC' for v in unforced['file_timezones']),'DATABASE_TIMEZONE_CONFIG_UNVERIFIED')
    require(isinstance(unforced['role_database_timezones'],list) and all(type(r) is dict and set(r)=={'database','role','value'} and r['database'] in ('ALL','CURRENT') and r['role'] in ('ALL','BOOTSTRAP','APP') and r['value']=='UTC' for r in unforced['role_database_timezones']),'ROLE_DATABASE_TIMEZONE_OVERRIDE_UNVERIFIED')
    return digest(unforced)

# One SQL statement/one snapshot. No mutation, SET ROLE, temporary object, network or connection string.
def observation_sql(check,app_role):
    require(type(app_role) is str and ROLE.fullmatch(app_role),'INVALID_EXPLICIT_APP_ROLE')
    counts=', '.join("'%s',(SELECT count(*) FROM public.\"%s\")"%(t,t) for t in LEDGERS)
    nulls=', '.join("'%s',(SELECT count(*) FROM public.\"%s\" WHERE %s)"%(t,t,' OR '.join('"'+c+'" IS NOT NULL' for c in cols)) for t,cols in NULLS.items())
    hist=check.HISTORY_SQL.strip().rstrip(';')
    return f'''WITH app AS (SELECT * FROM pg_catalog.pg_roles WHERE rolname='{app_role}')
SELECT jsonb_build_object(
 'pg',current_setting('server_version_num'),'readonly',current_setting('transaction_read_only'),'timezone',current_setting('TimeZone'), 'db_identity',(SELECT encode(sha256(convert_to(system_identifier::text||':'||current_database()||':'||(SELECT oid::text FROM pg_database WHERE datname=current_database()),'UTF8')),'hex') FROM pg_control_system()),
 'history',({hist}),
 'countries',(SELECT jsonb_agg(to_jsonb(c) ORDER BY code COLLATE "C") FROM public."Country" c),
 'series',(SELECT jsonb_agg(to_jsonb(s) ORDER BY code COLLATE "C") FROM public."CompetitionSeries" s),
 'counts',jsonb_build_object({counts}), 'null_violations',jsonb_build_object({nulls}),
 'legacy_mode_violations',(SELECT count(*) FROM public."User" WHERE "sportAuthorityMode" IS DISTINCT FROM 'LEGACY_RU'),
 'legacy_mode_default',(SELECT jsonb_build_object('notnull',a.attnotnull,'expr',pg_get_expr(d.adbin,d.adrelid)) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid='public."User"'::regclass AND a.attname='sportAuthorityMode' AND NOT a.attisdropped),
 'indexes',(SELECT jsonb_agg(jsonb_build_object('name',i.relname,'method',am.amname,'definition',pg_get_indexdef(x.indexrelid),'unique',x.indisunique,'primary',x.indisprimary,'live',x.indislive,'valid',x.indisvalid,'ready',x.indisready,'keyCount',x.indnkeyatts,'attributeCount',x.indnatts,'key1',pg_get_indexdef(x.indexrelid,1,true),'key2',CASE WHEN x.indnkeyatts>1 THEN pg_get_indexdef(x.indexrelid,2,true) END,'expression',pg_get_expr(x.indexprs,x.indrelid,true),'predicate',pg_get_expr(x.indpred,x.indrelid,true),'firstKeyYear',x.indkey[0]=y.attnum,'secondKeyYear',coalesce(x.indkey[1]=y.attnum,false),'firstKeyExpression',x.indkey[0]=0) ORDER BY i.relname) FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_am am ON am.oid=i.relam JOIN pg_attribute y ON y.attrelid=x.indrelid AND y.attname='year' AND NOT y.attisdropped WHERE x.indrelid='public."Season"'::regclass),
 'audit_index',(SELECT jsonb_build_object('definition',pg_get_indexdef(i.indexrelid),'expression',pg_get_expr(i.indexprs,i.indrelid,true),'predicate',pg_get_expr(i.indpred,i.indrelid,true),'key_count',i.indnkeyatts,'attribute_count',i.indnatts,'method',(SELECT amname FROM pg_am WHERE oid=c.relam),'live',i.indislive,'unique',i.indisunique,'valid',i.indisvalid,'ready',i.indisready) FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE c.relname='AuditLog_regional_judge_vehicle_operation_key' AND i.indrelid='public."AuditLog"'::regclass),
 'triggers',(SELECT coalesce(jsonb_object_agg(c.relname||'.'||t.tgname,jsonb_build_object('type',t.tgtype,'function',p.proname,'constraint',t.tgconstraint<>0,'deferred',t.tgdeferrable AND t.tginitdeferred,'columns',(SELECT coalesce(jsonb_agg(a.attname ORDER BY a.attname COLLATE "C"),'[]'::jsonb) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum=ANY(t.tgattr::smallint[])),'enabled',t.tgenabled,'plain',pn.nspname='public' AND t.tgnargs=0 AND t.tgqual IS NULL AND t.tgoldtable IS NULL AND t.tgnewtable IS NULL)), '{{}}'::jsonb) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace WHERE n.nspname='public' AND NOT t.tgisinternal),
 'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'body',encode(sha256(convert_to(p.prosrc,'UTF8')),'hex'),'language',l.lanname,'returns',format_type(p.prorettype,NULL),'arguments',p.pronargs,'volatility',p.provolatile,'config',p.proconfig,'security_definer',p.prosecdef) ORDER BY p.proname,p.oid),'[]'::jsonb) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang WHERE n.nspname='public' AND p.prokind='f'),
 'constraints',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',q.conname,'type',q.contype,'table',c.relname,'definition',pg_get_constraintdef(q.oid),'validated',q.convalidated) ORDER BY q.conname,c.relname),'[]'::jsonb) FROM pg_constraint q JOIN pg_namespace n ON n.oid=q.connamespace JOIN pg_class c ON c.oid=q.conrelid WHERE n.nspname='public' AND q.contype IN ('p','f','c','u')),
 'unvalidated_constraints',(SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public' AND NOT c.convalidated),
 'role',(SELECT jsonb_build_object('login',a.rolcanlogin,'not_privileged',NOT EXISTS(SELECT FROM pg_roles r WHERE pg_has_role(a.oid,r.oid,'MEMBER') AND (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls OR r.rolname IN ('pg_execute_server_program','pg_write_server_files','pg_read_server_files','pg_database_owner','pg_read_all_data','pg_write_all_data','pg_signal_backend','pg_checkpoint','pg_maintain','pg_create_subscription','pg_monitor','pg_read_all_settings','pg_read_all_stats','pg_stat_scan_tables','pg_use_reserved_connections'))),'not_owner',NOT EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND pg_has_role(a.oid,c.relowner,'MEMBER')) AND NOT EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND pg_has_role(a.oid,p.proowner,'MEMBER')) AND NOT EXISTS(SELECT FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND pg_has_role(a.oid,t.typowner,'MEMBER')) AND NOT EXISTS(SELECT FROM pg_namespace n WHERE n.nspname='public' AND pg_has_role(a.oid,n.nspowner,'MEMBER')) AND NOT EXISTS(SELECT FROM pg_database d WHERE d.datname=current_database() AND pg_has_role(a.oid,d.datdba,'MEMBER')),'no_create',NOT EXISTS(SELECT FROM pg_roles r WHERE pg_has_role(a.oid,r.oid,'MEMBER') AND (has_schema_privilege(r.oid,'public','CREATE') OR has_database_privilege(r.oid,current_database(),'CREATE'))),'no_replication_override',NOT EXISTS(SELECT FROM pg_roles r WHERE pg_has_role(a.oid,r.oid,'MEMBER') AND has_parameter_privilege(r.oid,'session_replication_role','SET')),'connect',has_database_privilege(a.oid,current_database(),'CONNECT')) FROM app a));'''

COALESCE=re.compile(r'COALESCE\(\s*"seriesCode"\s*,\s*\'RU\'\s*::\s*character\s+varying\s*\)')
def indexes(rows):
    require(type(rows) is list and 0<len(rows)<=128,'SEASON_INDEX_MISSING');seen=set()
    expected={'Season_year_key':('year',False),'Season_pkey':('id',True),'Season_legacyId_key':('"legacyId"',False),'Season_effectiveSeries_year_key':(None,False)}
    for r in rows:
        name=r['name'];require(name not in seen,'SEASON_INDEX_DUPLICATE');seen.add(name)
        if name not in expected: require(r['unique'] is False,'UNEXPECTED_SEASON_UNIQUE_INDEX');continue
        key,primary=expected[name]
        require(r['method']=='btree' and all(r[k] is True for k in ('unique','live','valid','ready')) and r['primary'] is primary and r['predicate'] is None and r['keyCount']==r['attributeCount'],'SEASON_INDEX_INVALID')
        if key is not None:
            require(r['keyCount']==1 and r['key1']==key and r['key2'] is None and r['expression'] is None and r['firstKeyExpression'] is False and r['firstKeyYear'] is (key=='year') and r['secondKeyYear'] is False and r['definition'].endswith('USING btree ('+key+')'),'SEASON_INDEX_DEFINITION_INVALID')
        else:
            require(r['keyCount']==2 and r['key2']=='year' and r['firstKeyExpression'] is True and r['firstKeyYear'] is False and r['secondKeyYear'] is True and all(type(r[k]) is str and COALESCE.fullmatch(r[k]) for k in ('key1','expression')) and re.search(r'USING btree \('+COALESCE.pattern+r',\s*year\)$',r['definition']),'SEASON_NORMALIZED_INDEX_DEFINITION_INVALID')
    require(set(expected)<=seen,'SEASON_YEAR_CONTRACT_CHANGED')


def verify(profile,check,rows,triggers,functions,constraints,obs,unforced):
    require(type(obs) is dict and type(obs.get('pg')) is str and re.fullmatch(r'18[0-9]{4}',obs['pg']) and obs.get('readonly')=='on' and type(obs.get('db_identity')) is str and HEX.fullmatch(obs['db_identity']),'PG18_READ_ONLY_REQUIRED')
    timezone_receipt=validate_timezone(obs,unforced)
    h=check.history(obs['history']);oldnames={r[0] for r in rows[:154]}|{profile.base.AUDIT_KEY}
    require(oldnames<=set(h),'EXACT_HISTORICAL_AUDIT_RECORD_MISSING')
    profile.verify_normalized_history({k:h[k] for k in oldnames},h,rows[:154]);require(len(h)==168,'EXACT_HISTORY_COUNT_MISMATCH')
    require(canonical(obs['countries'])==canonical(COUNTRIES) and canonical(obs['series'])==canonical(SERIES),'FULL_REGISTRY_MISMATCH')
    require(obs['counts']==dict.fromkeys(LEDGERS,0) and all(type(v) is int for v in obs['counts'].values()),'DORMANT_LEDGER_NOT_EMPTY')
    require(obs['null_violations']==dict.fromkeys(NULLS,0) and all(type(v) is int for v in obs['null_violations'].values()) and type(obs['legacy_mode_violations']) is int and obs['legacy_mode_violations']==0,'LEGACY_PROVENANCE_OR_MODE_CHANGED')
    require(obs['legacy_mode_default']=={'notnull':True,'expr':"'LEGACY_RU'::public.\"SportAuthorityMode\""} or obs['legacy_mode_default']=={'notnull':True,'expr':"'LEGACY_RU'::\"SportAuthorityMode\""},'LEGACY_MODE_DEFAULT_CHANGED')
    indexes(obs['indexes']);audit=obs['audit_index']
    require(type(audit) is dict and all(audit[k] is True for k in ('live','unique','valid','ready')) and audit['method']=='btree' and audit['key_count']==audit['attribute_count']==1 and type(audit['definition']) is str and 'ON public."AuditLog" USING btree' in audit['definition'] and re.fullmatch(r"\(*metadata\s*->>\s*'operationId'::text\)*",audit['expression'] or '') and re.fullmatch(r"\(*action\s*=\s*'REGIONAL_JUDGE_VEHICLE_INSPECTION_CREATED'::text\)*",audit['predicate'] or ''),'AUDIT_OPERATION_INDEX_INVALID')
    actual=obs['triggers'];require(type(actual) is dict and all(actual.get(k)==v for k,v in triggers.items()) and not any(k.split('.')[0] in LEDGERS and k not in triggers for k in actual),'TRIGGER_CATALOG_MISMATCH')
    matched={};unfixed=[]
    for f in obs['functions']:
        name=f['name']
        if name not in functions:continue
        require(name not in matched,'FUNCTION_OVERLOAD_MISMATCH');expected=functions[name];rest={k:v for k,v in f.items() if k not in ('name','config')};require(rest=={k:v for k,v in expected.items() if k!='fixed_path'},'FUNCTION_BODY_OR_ATTRIBUTE_MISMATCH')
        config=f['config']
        if expected['fixed_path']:
            require(type(config) is list and len(config)==1 and config[0] in ('search_path=public','search_path=pg_catalog, public','search_path=public, pg_catalog'),'FUNCTION_SEARCH_PATH_UNVERIFIED')
        else:
            require(config is None,'UNEXPECTED_FUNCTION_CONFIG');unfixed.append(name)
        matched[name]=f
    require(set(matched)==set(functions),'FUNCTION_CATALOG_INCOMPLETE')
    matches={}
    for c in obs['constraints']:
        name=c['name']
        if name not in constraints:
            require(c['table'] not in set(LEDGERS)|{'Country','CompetitionSeries'},'UNREVIEWED_NEW_TABLE_CONSTRAINT');continue
        require(name not in matches and {k:c[k] for k in ('type','table')}==constraints[name] and c['validated'] is True and type(c['definition']) is str and bool(c['definition']),'NEW_CONSTRAINT_CATALOG_MISMATCH');matches[name]=c
    require(set(matches)==set(constraints),'NEW_CONSTRAINT_CATALOG_INCOMPLETE')
    require(type(obs['unvalidated_constraints']) is int and obs['unvalidated_constraints']==0,'UNVALIDATED_CONSTRAINT')
    role=obs['role'];require(type(role) is dict and set(role)=={'login','not_privileged','not_owner','no_create','no_replication_override','connect'} and all(v is True for v in role.values()),'APP_PRINCIPAL_NOT_LEAST_PRIVILEGED')
    return {'version':1,'profile':'country-167-restored-semantic-hold-v1','outcome':'RESTORED_CATALOG_OBSERVATION_HOLD','migration_count':167,'database_identity_sha':obs['db_identity'],'database_timezone_receipt_sha':timezone_receipt,'restore_unforced_timezone_utc':True,'actual_runtime_prisma_pool_utc_verified':False,'historical_timestamp_integrity_verified':False,'historical_audit_count':1,'history_sha':digest(h),'registry_sha':digest([obs['countries'],obs['series']]),'catalog_receipt_sha':digest({'triggers':triggers,'functions':matched,'indexes':obs['indexes'],'audit_index':audit,'constraints':matches}),'ledger_count':len(LEDGERS),'trigger_count':len(triggers),'function_count':len(functions),'new_constraint_count':len(matches),'unfixed_function_search_path_count':len(unfixed),'named_restore_role_passed_catalog_checks':True,'actual_runtime_principal_verified':False,'old_rows_preserved':False,'source_restore_verified':False,'historical_rows_frozen_prefix_verified':True,'all_historical_rows_preserved':False,'hold_reasons':['SOURCE_RESTORE_FINGERPRINT_AND_HISTORICAL_BASELINE_REQUIRED','AUTHENTICATED_OLD_NEW_OLD_WRITERS_REQUIRED','ACTUAL_HOST_APPLICATION_PRINCIPAL_AND_GRANTS_REQUIRED','REVIEW_UNFIXED_INVOKER_FUNCTION_SEARCH_PATH','ACTUAL_OLD_NEW_PRISMA_POOL_UTC_PROOF_REQUIRED','HISTORICAL_PHYSICAL_UTC_RECEIPT_REVIEW_REQUIRED'],'release_authorized':False,'admit_release':False,'live_apply':False,'feature_activation':False}

def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--container',required=True);p.add_argument('--migrations',type=Path,required=True);p.add_argument('--app-role',required=True);a=p.parse_args(argv)
    try:
        require(os.geteuid()==0 and sys.flags.isolated==1,'ROOT_PRIVATE_LAB_REQUIRED');require(ROLE.fullmatch(a.app_role),'INVALID_EXPLICIT_APP_ROLE');profile,check=load_modules();rows,triggers,functions,constraints=source_catalog(profile,a.migrations)
        boundary=module('reviewed-market-archive.py',BOUNDARY_SHA);boundary.validate_boundary(boundary.boundary_state())
        # Private lab namespace mandatory, never Docker production socket/default context.
        db=check.DisposableDatabase(a.container,command=check.PRIVATE_LAB_DOCKER)
        ident=check.docker_capture('inspect',a.container,command=check.PRIVATE_LAB_DOCKER)[0]['Id']
        tzcheck=unforced_timezone_reader();tzdb=tzcheck.DisposableDatabase(a.container,command=tzcheck.PRIVATE_LAB_DOCKER);unforced=tzdb.json(timezone_sql(a.app_role))
        obs=db.json(observation_sql(check,a.app_role));result=verify(profile,check,rows,triggers,functions,constraints,obs,unforced)
        # Recheck exact isolated container before reporting; real root trust remains external.
        boundary.validate_boundary(boundary.boundary_state());check.DisposableDatabase(a.container,command=check.PRIVATE_LAB_DOCKER)
        require(check.docker_capture('inspect',a.container,command=check.PRIVATE_LAB_DOCKER)[0]['Id']==ident,'RESTORE_CONTAINER_CHANGED')
        print(json.dumps(result,sort_keys=True));return 0
    except Refused as e:
        reason=str(e);print('COUNTRY_167_RESTORED_SEMANTIC_REFUSED: '+reason if re.fullmatch(r'[A-Z_]{3,100}',reason) else 'COUNTRY_167_RESTORED_SEMANTIC_REFUSED',file=sys.stderr);return 1
    except (Exception,KeyboardInterrupt):
        print('COUNTRY_167_RESTORED_SEMANTIC_REFUSED',file=sys.stderr);return 1
if __name__=='__main__':sys.exit(main())
